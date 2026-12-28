-- Les tests SQL de la migration 021 — SPEC-13 lot B (28/12/2026).
--
--     psql "<url>" -f supabase/tests/021_scans_acces.test.sql
--
-- TOUT EST ANNULÉ (`begin` … `rollback`). Les comptes d'essai sont inventés.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'test-oui@example.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'test-non@example.invalid');
insert into public.scans_autorises (compte) values ('00000000-0000-4000-8000-000000000001');

set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001"}', true);
  if not public.scans_autorise() then raise exception 'le compte autorisé est refusé'; end if;

  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002"}', true);
  if public.scans_autorise() then raise exception 'un compte hors liste est accepté'; end if;

  -- Mutation : une policy ou un `grant` de trop sur la liste.
  begin
    insert into public.scans_autorises (compte) values ('00000000-0000-4000-8000-000000000002');
    raise exception 'TROU : un compte s''est ajouté lui-même';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.scans_autorises;
    raise exception 'TROU : la liste est lisible par un client';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role anon;
do $$
begin
  perform public.scans_autorise();
  raise exception 'TROU : un visiteur sans compte peut poser la question';
exception when insufficient_privilege then null;
end $$;
reset role;

-- Le compte part, sa ligne aussi.
delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
do $$
begin
  if exists (select 1 from public.scans_autorises where compte = '00000000-0000-4000-8000-000000000001') then
    raise exception 'la ligne survit au compte';
  end if;
end $$;

rollback;
