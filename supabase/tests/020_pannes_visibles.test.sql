-- Les tests SQL de la migration 020 — SPEC-12 (25/12/2026).
--
--     psql "<url>" -f supabase/tests/020_pannes_visibles.test.sql
--
-- TOUT EST ANNULÉ (`begin` … `rollback`), comme en 014 : rien ne reste, ni les
-- lignes de journal, ni les pannes ouvertes.
--
-- Chaque cas dit la mutation qu'il attrape. Les étages d'essai s'appellent
-- `test-*` : les vrais ne sont pas touchés.
\set ON_ERROR_STOP on
begin;

do $$
declare
  n int;
  noms text;
  poser text := 'insert into public.ia_journal (tache, fournisseur, ok, statut, duree_ms, demande)
                 select $1, $2, $3 = 200, $3, 10, gen_random_uuid() from generate_series(1, $4)';
begin
  insert into public.ia_fournisseurs (rang, nom, modele, cle_env, actif, maj)
  select 90 + i, 'test-' || x, 'm', 'X', x <> 'inactif', now() - interval '1 day'
    from unnest(array['cinq','quatre','retabli','deux404','un404','cle','sautes','inactif'])
         with ordinality as u(x, i);

  execute poser using 'test-t', 'test-cinq', 599, 5;
  execute poser using 'test-t', 'test-quatre', 599, 4;      -- mutation : seuil à 4
  execute poser using 'test-t', 'test-retabli', 404, 2;
  execute poser using 'test-t', 'test-retabli', 200, 1;     -- mutation : ordre inversé
  execute poser using 'test-t', 'test-deux404', 404, 2;     -- le cas OpenRouter
  execute poser using 'test-t', 'test-un404', 404, 1;
  execute poser using 'test-t', 'test-cle', 0, 2;
  execute poser using 'test-t', 'test-sautes', 2, 9;        -- jamais appelé n'est pas muet
  execute poser using 'test-t', 'test-inactif', 404, 5;

  select string_agg(fournisseur, ',' order by fournisseur) into noms
    from public.ia_etages_en_panne() where fournisseur like 'test-%';
  if noms is distinct from 'test-cinq,test-cle,test-deux404' then
    raise exception 'étages en panne : %', noms;
  end if;

  -- Changer de modèle remet le compte à zéro.
  update public.ia_fournisseurs set maj = now() + interval '1 minute' where nom = 'test-deux404';
  if exists (select 1 from public.ia_etages_en_panne() where fournisseur = 'test-deux404') then
    raise exception 'un étage réparé porte encore les échecs de l''ancien modèle';
  end if;
  update public.ia_fournisseurs set maj = now() - interval '1 day' where nom = 'test-deux404';

  -- LES TÂCHES : 4 sur 10 sonne, 5 sur 10 non, 9 demandes ne se jugent pas.
  execute poser using 'test-casse', 'test-quatre', 200, 4;
  execute poser using 'test-casse', 'test-quatre', 500, 6;
  execute poser using 'test-moitie', 'test-quatre', 200, 5;
  execute poser using 'test-moitie', 'test-quatre', 500, 5;
  execute poser using 'test-neuf', 'test-quatre', 500, 9;
  execute poser using 'test-budget', null::text, 3, 12;
  select string_agg(tache, ',' order by tache) into noms
    from public.ia_taches_en_echec() where tache like 'test-%' and tache <> 'test-t';
  if noms is distinct from 'test-casse' then raise exception 'tâches en échec : %', noms; end if;

  -- UNE ALERTE PAR PANNE. C'est aussi le seul cas qui EXÉCUTE la fonction, donc
  -- le seul qui verrait une ambiguïté de noms en plpgsql.
  select count(*) into n from public.ia_diagnostiquer() where nom in ('test-cinq', 'test-casse');
  if n <> 2 then raise exception 'premier diagnostic : % pannes au lieu de 2', n; end if;
  select count(*) into n from public.ia_diagnostiquer() where nom like 'test-%';
  if n <> 0 then raise exception 'une panne déjà signalée a sonné deux fois (%)', n; end if;

  -- Rétabli puis retombé : le droit de sonner revient.
  execute poser using 'test-t', 'test-cinq', 200, 1;
  perform public.ia_diagnostiquer();
  if (select en_panne from public.ia_pannes where genre = 'etage' and nom = 'test-cinq') then
    raise exception 'un étage qui répond est resté marqué en panne';
  end if;
  execute poser using 'test-t', 'test-cinq', 599, 5;
  select count(*) into n from public.ia_diagnostiquer() where nom = 'test-cinq';
  if n <> 1 then raise exception 'une rechute ne sonne pas'; end if;

  -- PERSONNE N'ENTRE (BL-1).
  if has_table_privilege('anon', 'public.ia_pannes', 'select')
     or has_table_privilege('authenticated', 'public.ia_pannes', 'select')
     or has_function_privilege('anon', 'public.declencher_sonde_ia()', 'execute')
     or has_function_privilege('authenticated', 'public.ia_diagnostiquer()', 'execute') then
    raise exception 'droits : la clé publiable atteint le diagnostic';
  end if;
  if (select count(*) from cron.job where jobname = 'ia-sonde') <> 1 then
    raise exception 'la sonde n''est pas planifiée, ou deux fois';
  end if;
  raise notice '020 : tout est vert';
end $$;

rollback;
