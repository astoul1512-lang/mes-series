-- Les tests SQL de la migration 022 — SPEC-13 lot B (28/12/2026).
--
--     psql "<url>" -f supabase/tests/022_scans_chapitres.test.sql
--
-- TOUT EST ANNULÉ (`begin` … `rollback`), comptes inventés. La SIMULTANÉITÉ ne
-- se teste pas ici (il faut deux connexions) : voir `functions/scans`, dont la
-- suite se rejoue sur un vrai Postgres avec PG_PORT.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'test-oui@example.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'test-non@example.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'test-oui2@example.invalid');
insert into public.scans_autorises (compte) values
  ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000003');

do $$
declare
  oui constant uuid := '00000000-0000-4000-8000-000000000001';
  non constant uuid := '00000000-0000-4000-8000-000000000002';
  trois constant jsonb := '[{"c":"a","o":10},{"c":"b","o":20},{"c":"d","o":30}]';
  r jsonb; v_id uuid; pris bigint;
begin
  update public.scans_garde set ecart = 0 where id = 1;
  select coalesce(sum(octets), 0) into pris from public.scans_chapitres;
  update public.scans_garde set plafond = pris + 100 where id = 1;

  if public.scans_ouvrir(non, 'tv', 1, 1, trois)->>'refus' is distinct from 'compte' then raise exception 'compte hors liste accepté'; end if;
  r := public.scans_ouvrir(oui, 'tv', 1, 10.5, trois);
  v_id := (r->>'id')::uuid;
  if v_id is null then raise exception 'ouverture refusée : %', r; end if;
  if public.scans_ouvrir(oui, 'tv', 1, 10.5, trois)->>'refus' is distinct from 'doublon' then raise exception 'doublon accepté'; end if;
  if public.scans_ouvrir(oui, 'tv', 1, 2, trois)->>'refus' is distinct from 'plein' then raise exception 'plafond franchi'; end if;
  if not (public.scans_ouvrir(oui, 'tv', 1, 2, '[{"c":"z","o":40}]') ? 'ok') then raise exception 'le compte juste au plafond est refusé'; end if;

  if public.scans_chapitre(non, v_id) is not null then raise exception 'TROU : le chapitre d''un autre'; end if;
  if public.scans_pret(non, v_id) then raise exception 'TROU : un autre le déclare prêt'; end if;
  if public.scans_corriger(oui, v_id, '[["a"]]')->>'refus' is distinct from 'introuvable' then raise exception 'on corrige un envoi en cours'; end if;
  if not public.scans_pret(oui, v_id) then raise exception 'pas prêt'; end if;

  if public.scans_corriger(oui, v_id, '[["a"],["x"]]')->>'refus' is distinct from 'ordre' then raise exception 'clé inconnue acceptée'; end if;
  if public.scans_corriger(oui, v_id, '[["a"],["a"]]')->>'refus' is distinct from 'ordre' then raise exception 'clé répétée acceptée'; end if;
  if public.scans_corriger(oui, v_id, '[]')->>'refus' is distinct from 'ordre' then raise exception 'chapitre vidé'; end if;
  if (public.scans_corriger(oui, v_id, '[["d","a"]]')->>'retirees')::int is distinct from 1 then raise exception 'retrait raté'; end if;
  r := public.scans_chapitre(oui, v_id);
  if (r->>'nb')::int <> 1 or r->'planches'->0->>'c' <> 'd' or not (r->'planches'->1->>'g')::boolean
     or r->'rebut' <> '[{"c":"b","o":20}]'::jsonb or (r->>'octets')::int <> 60 then raise exception 'correction fausse : %', r; end if;
  perform public.scans_effacee(v_id, '["b"]');
  r := public.scans_chapitre(oui, v_id);
  if (r->>'octets')::int <> 40 or r->'rebut' <> '[]'::jsonb then raise exception 'rebut mal vidé : %', r; end if;
  perform public.scans_effaces(array[v_id]);
  if public.scans_chapitre(oui, v_id) is null then raise exception 'un chapitre prêt s''efface sans être marqué'; end if;

  -- Supprimé, il garde sa place vingt minutes après la dernière adresse d'envoi,
  -- mais plus son numéro.
  declare v_x uuid := (public.scans_ouvrir(oui, 'tv', 1, 4, '[{"c":"w","o":1}]')->>'id')::uuid; v_y uuid;
  begin
    perform public.scans_a_supprimer(oui, v_x);
    if public.scans_effaces(array[v_x]) <> 1 then raise exception 'place rendue pendant que les adresses marchent'; end if;
    v_y := (public.scans_ouvrir(oui, 'tv', 1, 4, '[{"c":"v","o":1}]')->>'id')::uuid;
    if v_y is null then raise exception 'numéro encore pris par un chapitre supprimé'; end if;
    perform public.scans_a_supprimer(oui, v_y);
    update public.scans_chapitres set signe = now() - interval '21 minutes' where id in (v_x, v_y);
    if jsonb_array_length(public.scans_finissables()) < 2 then raise exception 'attente finie non vue'; end if;
    if public.scans_effaces(array[v_x, v_y]) <> 0 then raise exception 'place jamais rendue'; end if;
  end;

  -- Un envoi oublié sept jours est abandonné ; un chapitre prêt, jamais.
  update public.scans_chapitres set maj = now() - interval '8 days' where compte = oui;
  if jsonb_array_length(public.scans_restes()->'chapitres') < 1 then raise exception 'abandon non vu'; end if;
  if public.scans_chapitre(oui, v_id)->>'etat' <> 'pret' then raise exception 'un chapitre prêt est abandonné'; end if;

  update public.scans_garde set ecart = 5 where id = 1;
  if public.scans_ouvrir(oui, 'tv', 1, 3, '[{"c":"y","o":1}]')->>'refus' is distinct from 'bloque' then raise exception 'écart ignoré'; end if;

  delete from public.scans_jour where jour = (now() at time zone 'utc')::date;
  if not public.scans_compter(10, 100, 10, 100) then raise exception 'juste à la limite : refusé'; end if;
  if public.scans_compter(1, 0, 10, 100) or public.scans_compter(0, 1, 10, 100) then raise exception 'limite du jour franchie'; end if;
end $$;

-- Ce que voient les clients.
set local role authenticated;
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001"}', true);
  select count(*) into n from public.scans_chapitres; if n <> 2 then raise exception 'le compte autorisé voit % chapitres', n; end if;
  insert into public.scans_lecture (compte, chapitre, planche)
    select '00000000-0000-4000-8000-000000000001', id, 3 from public.scans_chapitres limit 1;
  begin
    update public.scans_chapitres set etat = 'pret';
    raise exception 'TROU : un client écrit un chapitre';
  exception when insufficient_privilege then null; end;
  begin
    perform public.scans_etat('00000000-0000-4000-8000-000000000001');
    raise exception 'TROU : un client appelle une fonction du serveur';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.scans_garde;
    raise exception 'TROU : un client lit la garde';
  exception when insufficient_privilege then null; end;

  -- Hors liste, puis autorisé mais étranger : ni l'un ni l'autre ne voit rien.
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002"}', true);
  select (select count(*) from public.scans_chapitres) + (select count(*) from public.scans_lecture) into n;
  if n <> 0 then raise exception 'TROU : un compte hors liste voit % lignes', n; end if;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003"}', true);
  select (select count(*) from public.scans_chapitres) + (select count(*) from public.scans_lecture) into n;
  if n <> 0 then raise exception 'TROU : les chapitres d''un autre sont visibles'; end if;
end $$;
reset role;
set local role anon;
do $$
begin
  perform 1 from public.scans_chapitres;
  raise exception 'TROU : un visiteur lit les chapitres';
exception when insufficient_privilege then null;
end $$;
reset role;

-- Le compte part : ses chapitres RESTENT, sans nom, et le contrôle les prend.
-- En cascade, ils emporteraient la seule trace de leurs images.
delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
do $$
begin
  if not exists (select 1 from public.scans_chapitres where compte is null) then raise exception 'trace des images perdue'; end if;
  perform public.scans_restes();
  if exists (select 1 from public.scans_chapitres where compte is null and etat <> 'suppression') then raise exception 'chapitre sans compte oublié'; end if;
end $$;
rollback;
