-- Les tests SQL de la migration 023 — SPEC-13 lot C1 (28/12/2026).
--
--     psql "<url>" -f supabase/tests/023_scans_lecture.test.sql
--
-- TOUT EST ANNULÉ (`begin` … `rollback`), comptes inventés.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'test-oui@example.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'test-non@example.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'test-oui2@example.invalid');
insert into public.scans_autorises (compte) values
  ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000003');
insert into public.scans_chapitres (id, compte, fiche_type, fiche_id, numero, nb, octets, planches, etat) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'tv', 1, 1, 9, 9, '[]', 'pret'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', 'tv', 1, 2, 9, 9, '[]', 'pret'),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000003', 'tv', 1, 1, 9, 9, '[]', 'pret');

set local role authenticated;
do $$
declare
  a1 constant text := '00000000-0000-4000-8000-0000000000a1';
  b1 constant text := '00000000-0000-4000-8000-0000000000b1';
  t  constant bigint := 1790000000000;
  r  jsonb; n int; ms bigint;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001"}', true);

  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'planche', 4, 'cle', 'k4', 'maj', t)))->0;
  if (r->>'planche')::int <> 4 or r->>'cle' <> 'k4' or (r->>'maj')::bigint <> t or (r->>'lu')::boolean or (r->>'lu_maj')::bigint <> 0
    then raise exception 'première lecture mal notée : %', r; end if;
  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'planche', 2, 'cle', 'k2', 'maj', t - 1)))->0;
  if (r->>'planche')::int <> 4 then raise exception 'une lecture plus ancienne a gagné : %', r; end if;
  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'planche', 7, 'cle', 'k7', 'maj', t + 1)))->0;
  if (r->>'planche')::int <> 7 or r->>'cle' <> 'k7' then raise exception 'la plus récente a perdu : %', r; end if;

  -- « Lu » et la planche se tranchent chacun à son heure.
  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'lu', true, 'lu_maj', t + 5)))->0;
  if not (r->>'lu')::boolean or (r->>'planche')::int <> 7 or (r->>'maj')::bigint <> t + 1 then raise exception '« lu » a touché la planche : %', r; end if;
  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'planche', 1, 'maj', t + 9)))->0;
  if not (r->>'lu')::boolean then raise exception 'relire a retiré « lu » : %', r; end if;
  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'lu', false, 'lu_maj', t + 4)))->0;
  if not (r->>'lu')::boolean then raise exception 'un vieux « non lu » a gagné : %', r; end if;
  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'lu', false, 'lu_maj', t + 6)))->0;
  if (r->>'lu')::boolean then raise exception '« non lu » posé à la main ignoré : %', r; end if;

  -- Une horloge en avance ne gagne pas pour toujours.
  ms := round(extract(epoch from now()) * 1000)::bigint;
  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'planche', 3, 'maj', ms + 999999999)))->0;
  if (r->>'maj')::bigint > ms + 1 then raise exception 'heure du futur retenue : %', r; end if;

  -- Le chapitre d'un autre et un chapitre disparu sont ignorés, pas les suivants.
  r := public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', b1, 'planche', 1, 'maj', t),
    jsonb_build_object('id', gen_random_uuid(), 'planche', 1, 'maj', t),
    jsonb_build_object('id', '00000000-0000-4000-8000-0000000000a2', 'planche', 5, 'maj', t)));
  if jsonb_array_length(r) <> 1 or (r->0->>'planche')::int <> 5 then raise exception 'lot mal trié : %', r; end if;

  begin perform public.scans_noter_lecture('{}'); raise exception 'un objet est accepté';
  exception when invalid_parameter_value then null; end;
  begin perform public.scans_etat('00000000-0000-4000-8000-000000000001'); raise exception 'TROU : un client lit l''état de n''importe qui';
  exception when insufficient_privilege then null; end;

  -- Un compte non inscrit : refus, et rien à lire.
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002"}', true);
  begin perform public.scans_noter_lecture(jsonb_build_array(jsonb_build_object('id', a1, 'planche', 1, 'maj', t))); raise exception 'TROU : compte non inscrit accepté';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.scans_lecture; if n <> 0 then raise exception 'TROU : il voit % lectures', n; end if;
  -- L'autre compte inscrit ne voit pas celles du premier.
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003"}', true);
  select count(*) into n from public.scans_lecture; if n <> 0 then raise exception 'TROU : l''autre inscrit voit % lectures', n; end if;
end $$;

set local role anon;
do $$ begin
  begin perform public.scans_noter_lecture('[]'); raise exception 'TROU : anon note une lecture';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
do $$
declare c jsonb; e jsonb;
begin
  e := public.scans_etat('00000000-0000-4000-8000-000000000001');
  c := e->'chapitres'->0;
  if not (e ?& array['pris','plafond','ecart','fichiers','verifie','jour','chapitres']) then raise exception 'un champ de la 022 manque : %', e; end if;
  if not (c ?& array['id','type','fiche','numero','nb','octets','etat','maj','lecture']) or (c->'lecture'->>'planche')::int <> 3 then raise exception 'état sans lecture : %', c; end if;
  if public.scans_etat('00000000-0000-4000-8000-000000000003')->'chapitres'->0->'lecture' <> 'null'::jsonb then raise exception 'lecture d''un autre'; end if;
  -- Le chapitre supprimé emporte sa lecture.
  delete from public.scans_chapitres where compte = '00000000-0000-4000-8000-000000000001';
  if exists (select 1 from public.scans_lecture where compte = '00000000-0000-4000-8000-000000000001') then raise exception 'lecture orpheline'; end if;
end $$;
rollback;
