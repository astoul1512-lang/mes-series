-- =============================================================================
-- 022 — Lecteur manga : les chapitres, le plafond, les limites du jour
--       (SPEC-13 lot B, 28/12/2026).
--
--   scans_chapitres  un chapitre, ses planches dans l'ordre, son état.
--   scans_lecture    où l'on en est. Rien ne l'écrit avant le lot C.
--   scans_garde      UNE ligne : le plafond, et le dernier contrôle quotidien.
--   scans_jour       ce qui a été lu aujourd'hui (jour UTC, celui de Backblaze).
--
-- ZÉRO FACTURE, ET VOICI SUR QUOI ÇA TIENT. La place se RÉSERVE avant qu'une
-- seule adresse d'envoi soit signée, et une adresse n'accepte que la taille
-- annoncée (prouvé sur le vrai Backblaze le 28/12 : 403 au-delà).
--
-- PAS DE COMPTEUR DE PLACE, UNE SOMME. Un compteur qu'on incrémente et qu'on
-- décrémente finit par dériver à la première panne au mauvais moment. La somme
-- des chapitres, elle, est toujours vraie : un envoi en cours y figure en
-- entier, un chapitre en cours de suppression aussi, tant que ses images sont là.
--
-- DEUX ENVOIS EN MÊME TEMPS. `scans_ouvrir` verrouille l'unique ligne de
-- `scans_garde` AVANT de faire la somme. Le second attend, puis voit la
-- réservation du premier. Sans ce verrou, les deux passeraient.
--
-- QUI ÉCRIT. Personne d'autre que la fonction Edge `scans` : toutes les fonctions
-- d'ici sont réservées à `service_role`. Un client autorisé LIT ses chapitres.
--
-- REJOUABLE. Dépend de 005 (`cron_secrets`, pg_cron, pg_net) et de 021.
-- =============================================================================

-- --- 1. Les tables -----------------------------------------------------------
--
-- `planches` : tableau JSON dans l'ordre de lecture. Une entrée :
--   c  clé de l'image (tirée au sort par le serveur, jamais par l'app)
--   w, h  dimensions · o  octets · t  'w' (WebP) ou 'j' (JPEG d'origine)
--   p, a, b  page du PDF, première et dernière ligne : de quoi refaire la même
--            planche depuis le même fichier quand un envoi a été coupé
--   g  vrai si cette image se lit collée sous la précédente (« Recoller »)
-- `signe` : la dernière fois que des adresses d'ENVOI ont été données. Elles
--   marchent un quart d'heure, même si le chapitre est supprimé entre-temps
--   (relecture du 28/12 : cinq fois « ouvrir, supprimer, envoyer » stockait cinq
--   chapitres pour zéro octet compté). La ligne, donc sa place, reste vingt
--   minutes après cette date.
-- `compte` à NULL : le compte est parti. La ligne reste, exprès : elle est la
--   seule façon de retrouver les images. Le contrôle les efface, puis elle part.
-- `rebut` : les images retirées, encore présentes chez Backblaze, donc comptées.
create table if not exists public.scans_chapitres (
  id          uuid primary key default gen_random_uuid(),
  compte      uuid references auth.users (id) on delete set null,
  fiche_type  text not null check (fiche_type in ('tv', 'movie')),
  fiche_id    int  not null check (fiche_id > 0),
  numero      numeric(7,2) not null check (numero >= 0),
  nb          int    not null check (nb > 0),
  octets      bigint not null check (octets > 0),
  planches    jsonb  not null check (jsonb_typeof(planches) = 'array'),
  rebut       jsonb  not null default '[]'::jsonb,
  etat        text   not null default 'envoi' check (etat in ('envoi', 'pret', 'suppression')),
  cree        timestamptz not null default now(),
  maj         timestamptz not null default now(),
  signe       timestamptz not null default now()
);
-- Un chapitre en cours de suppression ne garde pas son numéro : on peut le
-- renvoyer tout de suite.
create unique index if not exists scans_chapitres_un on public.scans_chapitres (compte, fiche_type, fiche_id, numero)
  where etat <> 'suppression';

create table if not exists public.scans_lecture (
  compte    uuid not null references auth.users (id) on delete cascade,
  chapitre  uuid not null references public.scans_chapitres (id) on delete cascade,
  planche   int  not null default 0 check (planche >= 0),
  lu        boolean not null default false,
  maj       timestamptz not null default now(),
  primary key (compte, chapitre)
);

-- 9,5 Go sur les 10 offerts. `ecart` > 0 bloque les ajouts : il y a chez
-- Backblaze des octets que la base ne connaît pas.
create table if not exists public.scans_garde (
  id        int primary key default 1 check (id = 1),
  plafond   bigint not null default 9500000000,
  ecart     bigint not null default 0,
  fichiers  int    not null default 0,
  present   bigint,
  verifie   timestamptz
);
insert into public.scans_garde (id) values (1) on conflict (id) do nothing;

-- Une ligne par jour, pour TOUS les comptes : la limite est celle du compte
-- Backblaze, pas celle d'une personne.
create table if not exists public.scans_jour (
  jour     date primary key,
  planches int    not null default 0,
  octets   bigint not null default 0
);

-- --- 2. Les droits sur les tables --------------------------------------------
--
-- Supabase donne tout à `anon` et `authenticated` sur une table neuve : on
-- retire d'abord, on rend ensuite le strict nécessaire.
alter table public.scans_chapitres enable row level security;
alter table public.scans_lecture   enable row level security;
alter table public.scans_garde     enable row level security;
alter table public.scans_jour      enable row level security;
revoke all on table public.scans_chapitres, public.scans_lecture, public.scans_garde, public.scans_jour
  from public, anon, authenticated;

-- `(select …)` : la question est posée une fois par requête, pas une fois par ligne.
drop policy if exists scans_chapitres_lire on public.scans_chapitres;
create policy scans_chapitres_lire on public.scans_chapitres for select to authenticated
  using (compte = (select auth.uid()) and (select public.scans_autorise()));
grant select on table public.scans_chapitres to authenticated;

drop policy if exists scans_lecture_sienne on public.scans_lecture;
create policy scans_lecture_sienne on public.scans_lecture for all to authenticated
  using (compte = (select auth.uid()) and (select public.scans_autorise()))
  with check (compte = (select auth.uid()) and (select public.scans_autorise())
    and exists (select 1 from public.scans_chapitres c
                 where c.id = chapitre and c.compte = (select auth.uid())));
grant select, insert, update, delete on table public.scans_lecture to authenticated;

grant select, insert, update, delete
  on table public.scans_chapitres, public.scans_lecture, public.scans_garde, public.scans_jour
  to service_role;

-- --- 3. Ouvrir un envoi : réserver la place ----------------------------------
create or replace function public.scans_ouvrir(
  p_compte uuid, p_type text, p_fiche int, p_numero numeric, p_planches jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_garde  public.scans_garde;
  v_deja   public.scans_chapitres;
  v_pris   bigint;
  v_octets bigint;
  v_id     uuid;
begin
  -- LE VERROU, avant toute lecture : la place prise, et le droit d'envoyer, que
  -- la suppression du compte retire sous ce même verrou.
  select * into strict v_garde from public.scans_garde where id = 1 for update;
  if not exists (select 1 from public.scans_autorises where compte = p_compte) then
    return jsonb_build_object('refus', 'compte');
  end if;

  select * into v_deja from public.scans_chapitres
   where compte = p_compte and fiche_type = p_type and fiche_id = p_fiche and numero = p_numero
     and etat <> 'suppression';
  if found then
    return jsonb_build_object('refus', 'doublon', 'id', v_deja.id, 'etat', v_deja.etat);
  end if;
  if v_garde.ecart > 0 then
    return jsonb_build_object('refus', 'bloque');
  end if;

  select sum((x->>'o')::bigint) into v_octets from jsonb_array_elements(p_planches) x;
  select coalesce(sum(octets), 0) into v_pris from public.scans_chapitres;
  if v_pris + v_octets > v_garde.plafond then
    return jsonb_build_object('refus', 'plein', 'pris', v_pris, 'demande', v_octets,
                              'plafond', v_garde.plafond);
  end if;

  insert into public.scans_chapitres (compte, fiche_type, fiche_id, numero, nb, octets, planches)
  values (p_compte, p_type, p_fiche, p_numero, jsonb_array_length(p_planches), v_octets, p_planches)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $function$;

-- --- 4. Lire un chapitre, le déclarer prêt -----------------------------------
create or replace function public.scans_chapitre(p_compte uuid, p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select to_jsonb(c) - 'compte' from public.scans_chapitres c
   where c.id = p_id and c.compte = p_compte;
$function$;

-- Un envoi repris repousse son abandon (sept jours sans nouvelle, voir §8).
create or replace function public.scans_toucher(p_compte uuid, p_id uuid)
returns boolean
language sql security definer set search_path = ''
as $function$
  with u as (update public.scans_chapitres set maj = now(), signe = now()
              where id = p_id and compte = p_compte and etat = 'envoi' returning 1)
  select exists (select 1 from u);
$function$;

-- `etat = 'envoi'` DANS la condition : un chapitre qu'on supprime au même
-- instant ne redevient pas prêt.
create or replace function public.scans_pret(p_compte uuid, p_id uuid)
returns boolean
language sql security definer set search_path = ''
as $function$
  with u as (update public.scans_chapitres set etat = 'pret', maj = now()
              where id = p_id and compte = p_compte and etat = 'envoi' returning 1)
  select exists (select 1 from u);
$function$;

-- --- 5. Compter avant de signer une lecture ----------------------------------
--
-- Le test et l'incrément en une instruction, comme en 014 : deux lectures
-- simultanées ne passent pas toutes les deux sous la limite. Les limites sont
-- des arguments : elles vivent à un seul endroit, dans la fonction Edge.
create or replace function public.scans_compter(
  p_planches int, p_octets bigint, p_max_planches int, p_max_octets bigint
)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare v_jour date := (now() at time zone 'utc')::date;
begin
  insert into public.scans_jour (jour) values (v_jour) on conflict (jour) do nothing;
  update public.scans_jour
     set planches = planches + p_planches, octets = octets + p_octets
   where jour = v_jour
     and planches + p_planches <= p_max_planches
     and octets + p_octets <= p_max_octets;
  return found;
end $function$;

-- --- 6. Corriger un chapitre déjà prêt ---------------------------------------
--
-- `p_ordre` : [["c1"], ["c2","c3"], …], une planche par groupe, plusieurs images
-- quand elles sont recollées. Rien ne peut y ENTRER : toute clé inconnue ou
-- répétée fait refuser l'ensemble. Ce qui manque part au rebut, et reste compté
-- jusqu'à son effacement réel. La dernière planche ne se retire pas.
create or replace function public.scans_corriger(p_compte uuid, p_id uuid, p_ordre jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_c     public.scans_chapitres;
  v_neuf  jsonb;
  v_ote   jsonb;
  v_dem   int;
begin
  select * into v_c from public.scans_chapitres
   where id = p_id and compte = p_compte and etat = 'pret' for update;
  if not found then return jsonb_build_object('refus', 'introuvable'); end if;

  select jsonb_agg((x.v - 'g') || case when e.rang > 1 then '{"g":true}'::jsonb else '{}'::jsonb end
                   order by g.rang, e.rang),
         count(*)
    into v_neuf, v_dem
    from jsonb_array_elements(p_ordre) with ordinality g(v, rang)
    cross join lateral jsonb_array_elements_text(g.v) with ordinality e(c, rang)
    left join lateral (select y.v from jsonb_array_elements(v_c.planches) y(v) where y.v->>'c' = e.c) x on true;

  if v_dem = 0
     or (select count(distinct y.v->>'c') from jsonb_array_elements(v_neuf) y(v)) <> v_dem then
    return jsonb_build_object('refus', 'ordre');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('c', y.v->>'c', 'o', y.v->'o')), '[]'::jsonb) into v_ote
    from jsonb_array_elements(v_c.planches) y(v)
   where not exists (select 1 from jsonb_array_elements(v_neuf) n(v) where n.v->>'c' = y.v->>'c');

  update public.scans_chapitres
     set planches = v_neuf, nb = jsonb_array_length(p_ordre), rebut = rebut || v_ote, maj = now()
   where id = p_id;
  return jsonb_build_object('ok', true, 'retirees', jsonb_array_length(v_ote));
end $function$;

-- --- 7. Supprimer : marquer, effacer chez Backblaze, puis la ligne -----------
--
-- `p_id` à NULL = tous les chapitres du compte (suppression du compte). Le droit
-- d'envoyer part dans la même transaction, sous le verrou de `scans_ouvrir` : un
-- second appareil ne peut plus rien ouvrir pendant qu'on efface.
create or replace function public.scans_a_supprimer(p_compte uuid, p_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v jsonb;
begin
  if p_id is null then
    perform 1 from public.scans_garde where id = 1 for update;
    delete from public.scans_autorises where compte = p_compte;
  end if;
  with u as (update public.scans_chapitres set etat = 'suppression', maj = now()
              where compte = p_compte and (p_id is null or id = p_id) returning id)
  select coalesce(jsonb_agg(id), '[]'::jsonb) into v from u;
  return v;
end $function$;

-- Les deux suivantes s'appellent APRÈS l'effacement réel. La première ne retire
-- que des lignes bien marquées, dont plus aucune adresse d'envoi ne marche. Elle
-- rend le nombre de celles qui attendent encore.
create or replace function public.scans_effaces(p_ids uuid[])
returns int
language plpgsql security definer set search_path = ''
as $function$
begin
  delete from public.scans_chapitres
   where id = any (p_ids) and etat = 'suppression' and signe < now() - interval '20 minutes';
  return (select count(*) from public.scans_chapitres where id = any (p_ids));
end $function$;

-- Les suppressions dont l'attente est finie. L'écran les termine en s'ouvrant,
-- sans attendre la nuit.
create or replace function public.scans_finissables()
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select coalesce(jsonb_agg(id), '[]'::jsonb) from (
    select id from public.scans_chapitres
     where etat = 'suppression' and signe < now() - interval '20 minutes' limit 20) x;
$function$;

-- Des images retirées quittent le rebut, et leur place est rendue.
create or replace function public.scans_effacee(p_id uuid, p_cles jsonb)
returns void
language sql security definer set search_path = ''
as $function$
  update public.scans_chapitres c
     set octets = c.octets - coalesce((select sum((r.v->>'o')::bigint)
                                         from jsonb_array_elements(c.rebut) r(v) where p_cles ? (r.v->>'c')), 0),
         rebut  = coalesce((select jsonb_agg(r.v)
                              from jsonb_array_elements(c.rebut) r(v) where not p_cles ? (r.v->>'c')), '[]'::jsonb)
   where c.id = p_id;
$function$;

-- --- 8. Le contrôle quotidien ------------------------------------------------
--
-- Ce qui reste à effacer. Un envoi sans nouvelle depuis sept jours est abandonné :
-- il est marqué ici, donc sa place revient. Un chapitre sans compte aussi.
create or replace function public.scans_restes()
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
begin
  update public.scans_chapitres set etat = 'suppression', maj = now()
   where (etat = 'envoi' and maj < now() - interval '7 days') or (compte is null and etat <> 'suppression');
  delete from public.scans_jour where jour < (now() at time zone 'utc')::date - 60;
  return jsonb_build_object(
    'chapitres', (select coalesce(jsonb_agg(id), '[]'::jsonb) from public.scans_chapitres where etat = 'suppression'),
    'rebuts', (select coalesce(jsonb_agg(jsonb_build_object('id', id,
                 'cles', (select jsonb_agg(r.v->>'c') from jsonb_array_elements(rebut) r(v)))), '[]'::jsonb)
                 from public.scans_chapitres where etat <> 'suppression' and jsonb_array_length(rebut) > 0));
end $function$;

-- UN SEUL document JSON, exprès : une liste de lignes serait coupée à 1 000 par
-- PostgREST, en silence, et tout le reste passerait pour « en trop ».
create or replace function public.scans_inventaire()
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'octets', octets,
           'cles', (select jsonb_agg(x.v->>'c') from jsonb_array_elements(planches || rebut) x(v)))), '[]'::jsonb)
    from public.scans_chapitres;
$function$;

create or replace function public.scans_noter_controle(p_present bigint, p_ecart bigint, p_fichiers int)
returns void
language sql security definer set search_path = ''
as $function$
  update public.scans_garde
     set present = p_present, ecart = greatest(p_ecart, 0), fichiers = p_fichiers, verifie = now()
   where id = 1;
$function$;

-- --- 9. Ce que l'écran affiche -----------------------------------------------
create or replace function public.scans_etat(p_compte uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select jsonb_build_object(
    'pris',     (select coalesce(sum(octets), 0) from public.scans_chapitres),
    'plafond',  g.plafond, 'ecart', g.ecart, 'fichiers', g.fichiers, 'verifie', g.verifie,
    'jour',     (select jsonb_build_object('planches', j.planches, 'octets', j.octets)
                   from public.scans_jour j where j.jour = (now() at time zone 'utc')::date),
    'chapitres', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'type', c.fiche_type,
                    'fiche', c.fiche_id, 'numero', c.numero, 'nb', c.nb, 'octets', c.octets, 'etat', c.etat)
                    order by c.fiche_type, c.fiche_id, c.numero), '[]'::jsonb)
                    from public.scans_chapitres c where c.compte = p_compte))
    from public.scans_garde g where g.id = 1;
$function$;

-- --- 10. Le planificateur ----------------------------------------------------
--
-- Même montage que la sonde IA (020) : un secret tiré par la base, que personne
-- n'a besoin de connaître. L'adresse du projet est déjà publique dans app-01.
insert into public.cron_secrets (nom, valeur)
values ('scans', translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_'))
on conflict (nom) do nothing;

create or replace function public.declencher_scans()
returns void
language plpgsql security definer set search_path = ''
as $function$
declare v_secret text;
begin
  select valeur into v_secret from public.cron_secrets where nom = 'scans';
  perform net.http_post(
    url     := 'https://mqwryzopmtykjidabqfv.supabase.co/functions/v1/scans',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', coalesce(v_secret, '')),
    body    := '{"action":"controler"}'::jsonb,
    timeout_milliseconds := 120000
  );
end $function$;

-- 3 h 41 UTC : les compteurs de Backblaze viennent d'être remis à zéro.
select cron.unschedule('scans-controle') where exists (
  select 1 from cron.job where jobname = 'scans-controle');
select cron.schedule('scans-controle', '41 3 * * *', 'select public.declencher_scans()');

-- --- 11. Les droits sur les fonctions ----------------------------------------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.scans_ouvrir(uuid,text,int,numeric,jsonb)', 'public.scans_chapitre(uuid,uuid)',
    'public.scans_toucher(uuid,uuid)', 'public.scans_pret(uuid,uuid)',
    'public.scans_compter(int,bigint,int,bigint)', 'public.scans_corriger(uuid,uuid,jsonb)',
    'public.scans_a_supprimer(uuid,uuid)', 'public.scans_effaces(uuid[])', 'public.scans_effacee(uuid,jsonb)',
    'public.scans_restes()', 'public.scans_finissables()',
    'public.scans_inventaire()', 'public.scans_noter_controle(bigint,bigint,int)',
    'public.scans_etat(uuid)', 'public.declencher_scans()']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- --- 12. L'historique des migrations -----------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then return; end if;
  insert into supabase_migrations.schema_migrations (version, name)
  select '20261229120000', '022_scans_chapitres'
   where not exists (select 1 from supabase_migrations.schema_migrations where name = '022_scans_chapitres');
end $$;
