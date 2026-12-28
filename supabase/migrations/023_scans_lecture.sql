-- =============================================================================
-- 023 — Lecteur manga : où j'en suis (SPEC-13 lot C1, 28/12/2026).
--
-- La table `scans_lecture` existe depuis la 022, vide. Voici de quoi l'écrire.
--
-- DEUX FAITS, DEUX HEURES. « Où j'en suis » (planche, cle, maj) et « je l'ai lu »
-- (lu, lu_maj) se tranchent séparément. Avec une seule heure, feuilleter un
-- chapitre effacerait un « lu » posé à la main sur un autre appareil.
--
-- LA LECTURE LA PLUS RÉCENTE GAGNE, à l'heure où elle a eu lieu et non à celle où
-- elle arrive : un trajet sans réseau remonte des heures plus tard. Une heure dans
-- le futur (horloge déréglée) est ramenée à maintenant, sinon elle gagnerait
-- toujours.
--
-- `cle` : l'image affichée, pas seulement son rang. Retirer une planche décale les
-- rangs ; la clé, elle, retrouve la bonne.
--
-- NE FAIT QU'AJOUTER : l'app d'avant continue de marcher. REJOUABLE. Dépend de 022.
-- =============================================================================

alter table public.scans_lecture add column if not exists cle text;
alter table public.scans_lecture add column if not exists lu_maj timestamptz not null default 'epoch';

-- --- 1. Noter ----------------------------------------------------------------
--
-- `p_lectures` : [{id, planche, cle, maj, lu, lu_maj}], les heures en millisecondes.
-- Sans `maj`, la planche n'est pas touchée ; sans `lu_maj`, « lu » non plus.
--
-- SECURITY INVOKER, exprès : ce sont les règles de la 022 qui décident, pas cette
-- fonction. Un chapitre d'un autre, ou supprimé entre-temps, est ignoré : une
-- vieille lecture ne doit pas bloquer l'envoi des autres.
create or replace function public.scans_noter_lecture(p_lectures jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  x   jsonb;
  v   uuid;
  ids uuid[] := '{}';
  un_ms constant interval := interval '1 millisecond';
begin
  if not public.scans_autorise() then
    raise exception 'compte non autorisé' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_lectures) is distinct from 'array' or jsonb_array_length(p_lectures) > 1000 then
    raise exception 'demande' using errcode = 'invalid_parameter_value';
  end if;

  for x in select e.v from jsonb_array_elements(p_lectures) e(v) loop
    select c.id into v from public.scans_chapitres c where c.id = (x->>'id')::uuid;
    continue when not found;
    ids := ids || v;
    insert into public.scans_lecture as l (compte, chapitre, planche, cle, maj, lu, lu_maj)
    values (auth.uid(), v, coalesce((x->>'planche')::int, 0), left(x->>'cle', 64),
            least(now(), 'epoch'::timestamptz + coalesce((x->>'maj')::bigint, 0) * un_ms),
            coalesce((x->>'lu')::boolean, false),
            least(now(), 'epoch'::timestamptz + coalesce((x->>'lu_maj')::bigint, 0) * un_ms))
    on conflict (compte, chapitre) do update set
      planche = case when excluded.maj > l.maj then excluded.planche else l.planche end,
      cle     = case when excluded.maj > l.maj then excluded.cle     else l.cle     end,
      maj     = greatest(excluded.maj, l.maj),
      lu      = case when excluded.lu_maj > l.lu_maj then excluded.lu else l.lu end,
      lu_maj  = greatest(excluded.lu_maj, l.lu_maj);
  end loop;

  -- Ce que la base a retenu : l'app s'y aligne, qu'elle ait gagné ou perdu.
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.chapitre, 'planche', l.planche, 'cle', l.cle,
                   'maj', round(extract(epoch from l.maj) * 1000)::bigint, 'lu', l.lu,
                   'lu_maj', round(extract(epoch from l.lu_maj) * 1000)::bigint)), '[]'::jsonb)
            from public.scans_lecture l where l.compte = auth.uid() and l.chapitre = any (ids));
end $function$;

revoke all on function public.scans_noter_lecture(jsonb) from public, anon, authenticated;
grant execute on function public.scans_noter_lecture(jsonb) to authenticated;

-- --- 2. L'état rend aussi la lecture -----------------------------------------
--
-- Mêmes champs qu'en 022, plus deux par chapitre : `maj` (il a été corrigé : les
-- planches gardées sur un appareil ne sont peut-être plus dans le bon ordre) et
-- `lecture`. La fonction Edge recopie ce document tel quel : rien à redéployer.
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
                    'fiche', c.fiche_id, 'numero', c.numero, 'nb', c.nb, 'octets', c.octets, 'etat', c.etat,
                    'maj', round(extract(epoch from c.maj) * 1000)::bigint,
                    'lecture', case when l.chapitre is null then null else jsonb_build_object(
                      'planche', l.planche, 'cle', l.cle, 'maj', round(extract(epoch from l.maj) * 1000)::bigint,
                      'lu', l.lu, 'lu_maj', round(extract(epoch from l.lu_maj) * 1000)::bigint) end)
                    order by c.fiche_type, c.fiche_id, c.numero), '[]'::jsonb)
                    from public.scans_chapitres c
                    left join public.scans_lecture l on l.chapitre = c.id and l.compte = c.compte
                   where c.compte = p_compte))
    from public.scans_garde g where g.id = 1;
$function$;
revoke all on function public.scans_etat(uuid) from public, anon, authenticated;
grant execute on function public.scans_etat(uuid) to service_role;

-- --- 3. L'historique des migrations ------------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then return; end if;
  insert into supabase_migrations.schema_migrations (version, name)
  select '20261230120000', '023_scans_lecture'
   where not exists (select 1 from supabase_migrations.schema_migrations where name = '023_scans_lecture');
end $$;
