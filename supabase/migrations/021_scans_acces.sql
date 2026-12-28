-- =============================================================================
-- 021 — Lecteur manga : QUI a le droit d'envoyer et de lire des planches
--       (SPEC-13 lot B, 28/12/2026).
--
-- POURQUOI UNE LISTE EN BASE, ET PAS UN IDENTIFIANT DANS LE CODE. Le dépôt est
-- public : une adresse ou un identifiant de compte écrit ici serait lisible par
-- n'importe qui. La liste vit donc en base, elle est VIDE à la création, et la
-- ligne qui la remplit se joue à la main dans l'éditeur SQL — jamais ici.
--
-- LISTE VIDE = PERSONNE. L'oubli de cette ligne ferme la porte, il ne l'ouvre pas.
--
-- DEUX LECTEURS, UNE SEULE LISTE. La fonction Edge `scans` lit la table avec
-- `service_role` ; les policies des tables de la 022 appellent
-- `scans_autorise()`. Les deux contrôles ne peuvent donc pas diverger.
--
-- REJOUABLE : `if not exists`, `create or replace`, inscriptions bornées.
-- =============================================================================

-- --- 1. La liste -------------------------------------------------------------
create table if not exists public.scans_autorises (
  compte    uuid primary key references auth.users (id) on delete cascade,
  ajoute_le timestamptz not null default now()
);

-- RLS SANS AUCUNE POLICY, ET C'EST VOULU : aucun client ne lit ni n'écrit cette
-- table, pas même le compte autorisé. Sinon, un compte pourrait s'y ajouter.
-- Le `revoke` double la protection : par défaut, Supabase donne tous les droits
-- à `anon` et `authenticated` sur une table neuve (relevé en base le 28/12).
alter table public.scans_autorises enable row level security;
revoke all on table public.scans_autorises from public, anon, authenticated;
grant select on table public.scans_autorises to service_role;

-- --- 2. La question, posée par les policies ----------------------------------
--
-- SANS ARGUMENT, EXPRÈS : elle ne répond que pour l'appelant. Avec un
-- identifiant en paramètre, n'importe quel compte pourrait sonder les autres.
create or replace function public.scans_autorise()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (select 1 from public.scans_autorises where compte = auth.uid());
$function$;

revoke all on function public.scans_autorise() from public, anon, authenticated;
grant execute on function public.scans_autorise() to authenticated, service_role;

-- --- 3. L'historique des migrations ------------------------------------------
--
-- La 020 a été jouée (ses objets sont en base) mais n'y figure pas, constaté le
-- 28/12. On l'inscrit sans la rejouer, avec celle-ci : l'éditeur SQL n'inscrit
-- rien tout seul.
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then return; end if;
  insert into supabase_migrations.schema_migrations (version, name)
  select v.version, v.name
    from (values ('20261225120000', '020_pannes_visibles'),
                 ('20261228120000', '021_scans_acces')) as v(version, name)
   where not exists (select 1 from supabase_migrations.schema_migrations s
                      where s.name = v.name or s.version = v.version);
end $$;
