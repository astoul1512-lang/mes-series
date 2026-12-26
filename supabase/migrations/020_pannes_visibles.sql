-- =============================================================================
-- 020 — Une panne d'étage ou de tâche se voit, et la base rejoint le dépôt
--       (SPEC-12, 25/12/2026).
--
-- LE CONSTAT, RELEVÉ DANS `ia_journal` DU 26/10 AU 25/12. Trois étages sur cinq
-- n'avaient jamais abouti, `suggestions_famille` échouait douze fois sur treize,
-- et `ia_etages_muets()` (019) rendait ZÉRO LIGNE. Sa règle — trois essais en
-- trois jours — demande un trafic que l'app n'a pas : une centaine d'appels par
-- mois. Un garde-fou que l'usage réel ne peut pas atteindre n'en est pas un.
--
-- LES DEUX RÈGLES NEUVES COMPTENT DES APPELS, PLUS DES JOURS :
--   · un étage est muet quand ses 5 derniers appels réels ont tous échoué, ou
--     les 2 derniers si l'erreur est DÉFINITIVE (voir §3) ;
--   · une tâche est en échec quand moins de 5 de ses 10 dernières demandes ont
--     abouti.
--
-- REJOUABLE, comme les autres. À JOUER AVANT de déployer la fonction `ia`.
-- (L'inverse ne casse rien : le relais réécrit sa ligne sans `demande`.)
--
-- Dépend de 005 (`cron_secrets`, pg_cron, pg_net), 014, 018 et 019.
-- =============================================================================

-- --- 1. Relier les lignes d'une même demande --------------------------------
--
-- Une demande écrit une ligne PAR ÉTAGE. Sans numéro commun, « une demande sur
-- deux » ne se calcule pas : on ne pouvait que le deviner aux horodatages.
-- C'est un tirage au sort refait à chaque requête. Il ne désigne personne.
alter table public.ia_journal add column if not exists demande uuid;

create index if not exists ia_journal_etage_idx on public.ia_journal (fournisseur, id desc);

-- --- 2. Le cinquième étage, encore ------------------------------------------
--
-- Le modèle en base (`nemotron-3-super-120b-a12b:free`) a quitté le catalogue :
-- 404, deux fois. Celui que la 019 posait (`nex-n2.5-mini:free`) aussi. Relevé
-- du 25/12 : `z-ai/glm-5.3:free` existe, déclare `structured_outputs`, 100 % de
-- disponibilité sur la journée. PAS ENCORE PROUVÉ par un appel : la sonde du §6
-- est là pour ça. Même forme qu'en 014 et 019 — l'`update` ne mord que sur les
-- modèles morts, un choix fait à la main depuis est laissé tranquille.
update public.ia_fournisseurs
   set modele = 'z-ai/glm-5.3:free', maj = now()
 where nom = 'openrouter'
   and modele in ('nvidia/nemotron-3-super-120b-a12b:free',
                  'nex-agi/nex-n2.5-mini:free',
                  'nvidia/nemotron-nano-9b-v2:free');

-- --- 3. Les étages en panne -------------------------------------------------
--
-- `ia_etages_muets(int, int)` est RETIRÉE au profit d'un nom neuf : ses deux
-- paramètres étaient des jours et un minimum, ils ne veulent plus rien dire, et
-- garder une fonction qui répond « tout va bien » à tort est pire que rien.
drop function if exists public.ia_etages_muets(int, int);

-- CE QUI COMPTE COMME UN APPEL RÉEL : un code du fournisseur (4xx, 5xx, 200), un
-- délai (599), une réponse invalide (1) ou tronquée (4). Les étages SAUTÉS (2,
-- 3, 5, 6, 7) n'ont parlé à personne : ils ne disent rien de l'étage. Ni ceux que
-- NOTRE montre a coupés avant leur délai normal (8) : ce n'est pas eux la panne.
-- LA CLÉ ABSENTE (0) COMPTE AUSSI, bien qu'aucun appel ne parte : un étage
-- `actif` sans clé ne répondra jamais, c'est la panne la plus définitive.
--
-- DEUX SUFFISENT QUAND L'ERREUR EST DÉFINITIVE (0, 400, 401, 403, 404). Un
-- modèle retiré ne revient pas au troisième essai. Et avec 5 seulement,
-- OpenRouter n'aurait jamais sonné : deux appels en deux mois.
--
-- `demande is not null` : seules comptent les lignes écrites DEPUIS SPEC-12. Les
-- douze délais d'avant ont été mesurés sous un plafond de huit secondes qui
-- n'existe plus ; les garder ferait sonner une panne réparée le premier jour.
-- `cree >= f.maj` pour la même raison : changer de modèle remet le compte à zéro.
create or replace function public.ia_etages_en_panne(
  p_n int default 5, p_definitives int default 2
)
returns table (fournisseur text, rang int, modele text, essais bigint,
               dernier_statut int, depuis timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with reels as (
    select j.fournisseur, j.statut, j.ok, j.cree, f.rang, f.modele,
           row_number() over (partition by j.fournisseur order by j.id desc) as k
      from public.ia_journal j
      join public.ia_fournisseurs f on f.nom = j.fournisseur and f.actif
     where j.demande is not null
       and j.cree >= f.maj
       and (j.statut in (0, 1, 4) or j.statut between 100 and 599)
  )
  select r.fournisseur, r.rang::int, r.modele,
         count(*) filter (where r.k <= p_n),
         max(r.statut) filter (where r.k = 1),
         min(r.cree) filter (where r.k <= p_n)
    from reels r
   group by r.fournisseur, r.rang, r.modele
  having (count(*) filter (where r.k <= p_n) = p_n
          and count(*) filter (where r.k <= p_n and r.ok) = 0)
      or (count(*) filter (where r.k <= p_definitives) = p_definitives
          and count(*) filter (where r.k <= p_definitives
                and r.statut in (0, 400, 401, 403, 404)) = p_definitives)
   order by r.rang;
$function$;

-- --- 4. Les tâches qui n'aboutissent plus -----------------------------------
--
-- C'est ce qui aurait signalé `suggestions_famille` dès novembre : tous les
-- étages « allaient bien », et la fonction ne marchait pas.
-- Une demande refusée par le budget (3 pour seul statut) ne compte pas : elle
-- n'a pas échoué, elle n'a pas eu lieu, et l'alerte de quota la dit déjà.
-- Moins de dix demandes : on ne juge pas.
create or replace function public.ia_taches_en_echec(p_demandes int default 10)
returns table (tache text, demandes bigint, abouties bigint, dernier_statut int)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with d as (
    select j.tache, j.demande, bool_or(j.ok) as ok, max(j.id) as fin,
           /* Le dernier APPEL RÉEL, s'il y en a un : « étage sauté » n'aide pas
              à comprendre, « 599 » si. */
           coalesce(
             (array_agg(j.statut order by j.id desc)
                filter (where j.statut in (1, 4, 8) or j.statut >= 100))[1],
             (array_agg(j.statut order by j.id desc))[1]) as statut
      from public.ia_journal j
     where j.demande is not null and j.tache <> 'sonde'
     group by j.tache, j.demande
    having bool_or(j.statut is distinct from 3)
  ), n as (
    select d.*, row_number() over (partition by d.tache order by d.fin desc) as k from d
  )
  select n.tache, count(*), count(*) filter (where n.ok),
         max(n.statut) filter (where n.k = 1)
    from n
   where n.k <= p_demandes
   group by n.tache
  having count(*) = p_demandes
     and count(*) filter (where n.ok) * 2 < p_demandes;
$function$;

-- --- 5. Une alerte par panne, décidée ici -----------------------------------
--
-- Même principe que 018 : c'est la BASE qui dit ce qui VIENT de tomber, par un
-- `on conflict … where not en_panne` atomique. Deux requêtes simultanées ne
-- peuvent pas envoyer deux notifications pour une seule panne. Ce qui s'est
-- rétabli est refermé d'abord, et aura donc le droit de sonner de nouveau.
create table if not exists public.ia_pannes (
  genre    text        not null check (genre in ('etage', 'tache')),
  nom      text        not null,
  en_panne boolean     not null default true,
  statut   int,
  depuis   timestamptz not null default now(),
  alertes  int         not null default 1,
  maj      timestamptz not null default now(),
  primary key (genre, nom)
);
alter table public.ia_pannes enable row level security;
revoke all on public.ia_pannes from public, anon, authenticated;

create or replace function public.ia_diagnostiquer()
returns table (genre text, nom text, statut int)
language plpgsql
security definer
set search_path to 'public'
as $function$
/* Les colonnes rendues portent le nom des colonnes de la table : sans cette
   ligne, plpgsql refuse l'ambiguïté à l'EXÉCUTION, donc un jour de panne. */
#variable_conflict use_column
begin
  update public.ia_pannes p
     set en_panne = false, maj = now()
   where p.en_panne
     and not exists (select 1 from public.ia_etages_en_panne() e
                      where p.genre = 'etage' and e.fournisseur = p.nom)
     and not exists (select 1 from public.ia_taches_en_echec() t
                      where p.genre = 'tache' and t.tache = p.nom);

  return query
  insert into public.ia_pannes as p (genre, nom, statut)
  select 'etage', e.fournisseur, e.dernier_statut from public.ia_etages_en_panne() e
  union all
  select 'tache', t.tache, t.dernier_statut from public.ia_taches_en_echec() t
  on conflict (genre, nom) do update
     set en_panne = true, statut = excluded.statut, depuis = now(),
         alertes = p.alertes + 1, maj = now()
   where not p.en_panne
  returning p.genre, p.nom, p.statut;
end;
$function$;

-- --- 6. La sonde : un appel réel par étage, chaque semaine -------------------
--
-- Les étages de secours ne servent que les jours de panne. En deux mois, les
-- secondes clés n'ont pas été appelées UNE fois. On les essaie donc soi-même,
-- plutôt que d'apprendre leur mort le jour où l'on a besoin d'eux.
--
-- Un secret À ELLE, tiré par la base, lu au même endroit par la fonction Edge :
-- celui de `notifier` ouvre l'envoi de notifications, il n'a rien à faire ici.
insert into public.cron_secrets (nom, valeur)
values ('ia-sonde', translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_'))
on conflict (nom) do nothing;

-- L'adresse est écrite en clair : elle est déjà publique dans `app-01-noyau.js`,
-- et un `<PROJET>` à remplacer à la main est une étape qu'on oublie. Aucune clé
-- à joindre : `ia` est déployée avec `--no-verify-jwt`.
-- 60 s et non les 5 par défaut de pg_net : la sonde attend cinq fournisseurs.
create or replace function public.declencher_sonde_ia()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_secret text;
begin
  select valeur into v_secret from public.cron_secrets where nom = 'ia-sonde';
  perform net.http_post(
    url     := 'https://mqwryzopmtykjidabqfv.supabase.co/functions/v1/ia',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', coalesce(v_secret, '')),
    body    := '{"sonde":true}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$function$;

-- Le lundi à 5 h 17 UTC : loin du ménage (4 h) et des heures paires de `notifier`.
select cron.unschedule('ia-sonde') where exists (
  select 1 from cron.job where jobname = 'ia-sonde');
select cron.schedule('ia-sonde', '17 5 * * 1', 'select public.declencher_sonde_ia()');

-- --- 7. Assez d'historique pour juger ---------------------------------------
--
-- Les deux règles comptent des appels, donc l'historique doit les contenir. À
-- raison d'une sonde par semaine, soixante jours en gardent huit, mais une tâche
-- à une demande par semaine n'en aurait jamais dix. Cent quatre-vingts, pour une
-- table d'environ deux mille lignes par an. Les budgets, eux, restent à soixante.
create or replace function public.ia_menage()
returns void
language sql
security definer
set search_path to 'public'
as $function$
  delete from public.ia_journal     where jour < ((now() at time zone 'utc')::date - 180);
  delete from public.ia_budget_jour where jour < ((now() at time zone 'utc')::date - 60);
$function$;

-- --- 8. Les droits — la posture de 014, 018 et 019 --------------------------
revoke all on function public.ia_etages_en_panne(int, int) from public, anon, authenticated;
revoke all on function public.ia_taches_en_echec(int)      from public, anon, authenticated;
revoke all on function public.ia_diagnostiquer()           from public, anon, authenticated;
revoke all on function public.declencher_sonde_ia()        from public, anon, authenticated;
revoke all on function public.ia_menage()                  from public, anon, authenticated;
grant execute on function public.ia_etages_en_panne(int, int) to service_role;
grant execute on function public.ia_taches_en_echec(int)      to service_role;
grant execute on function public.ia_diagnostiquer()           to service_role;
grant execute on function public.ia_menage()                  to service_role;
grant select, insert, update, delete on public.ia_pannes      to service_role;

-- --- 9. L'historique des migrations -----------------------------------------
--
-- Il s'arrête à 016 alors que 017, 018 et 019 ont été jouées (leurs objets sont
-- en base, constaté le 25/12). On les inscrit, sans les rejouer. CELLE-CI n'y est
-- pas : `apply_migration` l'inscrit lui-même. Ailleurs que chez Supabase, la
-- table n'existe pas et le bloc ne fait rien.
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then return; end if;
  insert into supabase_migrations.schema_migrations (version, name)
  select v.version, v.name
    from (values ('20260901120000', '017_deux_cles_gemini'),
                 ('20260901120100', '018_alerte_ia'),
                 ('20260914120000', '019_etage_muet')) as v(version, name)
   where not exists (select 1 from supabase_migrations.schema_migrations s
                      where s.name = v.name or s.version = v.version);
end $$;

-- --- 10. Ce qu'on regarde après coup ----------------------------------------
--
--   select public.declencher_sonde_ia();          -- puis, une minute après :
--   select fournisseur, statut, duree_ms from public.ia_journal
--    where tache = 'sonde' order by id desc limit 5;
--   select * from public.ia_etages_en_panne();    -- aucune ligne = tout va bien
--   select * from public.ia_taches_en_echec();
--   select * from public.ia_pannes;               -- ce qui a déjà sonné
