-- ===========================================================================
-- 0042 · Le droit d'accès est décidé une fois par requête, plus une fois par
--        ligne.
--
-- Prérequis : 0001 à 0040 (0041, si elle est appliquée, passe avant ou après
-- sans différence : le bloc ci-dessous se rejoue, voir la fin de cet en-tête).
--
-- Constat du 7 décembre 2026, sur le projet hébergé : chaque policy du schéma
-- `gestion` appelle `gestion.can(org_id, '<droit>')`. La base évalue cet appel
-- pour chaque ligne lue, et chaque appel relit l'adhésion du compte à
-- l'espace. Avec trente lots cela ne se voit pas. Avec un portefeuille de
-- 350 biens, une lecture de l'état des loyers dépassait la limite de huit
-- secondes du rôle `authenticated`, sur le web comme sur l'application
-- mobile.
--
-- Ce que fait ce fichier :
--   1. `gestion.orgs_can(p_perm)` : les espaces où le compte courant détient
--      ce droit, en un tableau. Elle ne décide rien elle-même : pour chaque
--      espace dont le compte est membre actif, elle pose la question à
--      `gestion.can`, qui reste la seule règle.
--   2. Dans chaque policy de `gestion`, `gestion.can(<x>.org_id, '<droit>')`
--      devient `<x>.org_id = any ((select gestion.orgs_can('<droit>'))::uuid[])`. La
--      sous-requête ne dépend d'aucune ligne : la base la calcule une fois
--      par requête, puis compare chaque ligne à un tableau, et peut se servir
--      des index sur `org_id`.
--
-- La règle ne change pas : une ligne est visible ou modifiable exactement
-- quand `gestion.can` répondait vrai pour son espace. Aucune ligne n'est lue
-- ni écrite, aucune structure ne change, `gestion.can` et les fonctions
-- `public.crm_*` ne sont pas touchées, ni les policies du stockage.
--
-- Le bloc se rejoue sans effet : une policy déjà réécrite ne correspond plus
-- au motif. Après une migration qui ajoute des policies écrites avec
-- `gestion.can(org_id, ...)`, rejouer ce fichier les met à la même forme ;
-- l'audit de la suite (`e2e/db/rls-audit.sql`) refuse une policy restée à
-- l'ancienne.
--
-- Pour revenir en arrière : le bloc de la fin de ce fichier, en commentaire.
-- ===========================================================================

create or replace function gestion.orgs_can(p_perm text)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(a.agency_id), '{}'::uuid[])
    from (select public.crm_member_agencies() as agency_id) a
   where gestion.can(a.agency_id, p_perm);
$$;

revoke all on function gestion.orgs_can(text) from public, anon;
grant execute on function gestion.orgs_can(text) to authenticated;

do $$
declare
  r record;
  -- gestion.can(org_id, 'x'::text), gestion.can(d.org_id, 'x'::text) : la forme que la base rend d'une policy.
  c_old constant text := 'gestion\.can\(((?:[a-z_]+\.)?org_id), (''[a-z_.]+''::text)\)';
  c_new constant text := '(\1 = any ((select gestion.orgs_can(\2))::uuid[]))';
  n_left int;
begin
  for r in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'gestion'
       and (coalesce(qual, '') ~ c_old or coalesce(with_check, '') ~ c_old)
     order by tablename, policyname
  loop
    execute format('alter policy %I on gestion.%I', r.policyname, r.tablename)
      || case when r.qual is not null then format(' using (%s)', regexp_replace(r.qual, c_old, c_new, 'g')) else '' end
      || case when r.with_check is not null then format(' with check (%s)', regexp_replace(r.with_check, c_old, c_new, 'g')) else '' end;
  end loop;

  select count(*) into n_left
    from pg_policies
   where schemaname = 'gestion'
     and (coalesce(qual, '') || coalesce(with_check, '')) like '%gestion.can(%';
  if n_left > 0 then
    raise exception '% policies de gestion appellent encore gestion.can par ligne : leur forme est à ajouter au motif', n_left;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Les accès du portail (locataire, propriétaire), même principe.
--
-- Les policies de lecture du portail appelaient, pour chaque ligne,
-- `gestion.portal_tenant_lease(<bail>)`, `gestion.portal_owner_lease(<bail>)`,
-- `gestion.portal_owner_property(<bien>)` ou `gestion.portal_tenant_ticket(<demande>)`.
-- Elles s'ajoutent par « ou » à la policy du gestionnaire : un gestionnaire qui
-- lit ses 2 600 échéances payait donc aussi ces appels, pour apprendre 2 600
-- fois qu'il n'est pas le locataire.
--
-- Quatre fonctions donnent la même réponse en une fois : les baux dont le
-- compte courant est locataire, les biens dont il est propriétaire, les baux
-- de ces biens, les demandes qu'il a déposées comme locataire. Elles reprennent
-- mot pour mot les jointures et les conditions des quatre fonctions par
-- ligne, qui restent en place (les écritures du portail et le stockage s'en
-- servent toujours, une ligne à la fois).
-- ---------------------------------------------------------------------------

create or replace function gestion.portal_tenant_leases()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct l.id), '{}'::uuid[])
    from gestion.contacts c
    join gestion.lease_parties lp on lp.contact_id = c.id and lp.org_id = c.org_id
    join gestion.leases l on l.id = lp.lease_id and l.org_id = lp.org_id
   where c.user_id = auth.uid()
     and lp.role in ('tenant', 'colocataire');
$$;

create or replace function gestion.portal_owner_properties()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct x.id), '{}'::uuid[])
    from (
      select p.id
        from gestion.properties p
        join gestion.property_ownership po on po.property_id = p.id and po.org_id = p.org_id
        join gestion.contacts c on c.id = po.contact_id and c.org_id = p.org_id
       where c.user_id = auth.uid()
         and (po.to_date is null or po.to_date >= current_date)
      union all
      select p.id
        from gestion.properties p
        join gestion.property_ownership po on po.property_id = p.id and po.org_id = p.org_id
        join gestion.vehicle_members vm on vm.vehicle_id = po.vehicle_id
        join gestion.contacts c on c.id = vm.contact_id and c.org_id = p.org_id
       where c.user_id = auth.uid()
         and (po.to_date is null or po.to_date >= current_date)
         and (vm.to_date is null or vm.to_date >= current_date)
    ) x;
$$;

create or replace function gestion.portal_owner_leases()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct l.id), '{}'::uuid[])
    from gestion.leases l
    join gestion.units u on u.id = l.unit_id
   where u.property_id = any (gestion.portal_owner_properties());
$$;

create or replace function gestion.portal_tenant_tickets()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct t.id), '{}'::uuid[])
    from gestion.tickets t
   where t.lease_id is not null
     and t.source = 'tenant'
     and t.lease_id = any (gestion.portal_tenant_leases());
$$;

revoke all on function gestion.portal_tenant_leases() from public, anon;
revoke all on function gestion.portal_owner_properties() from public, anon;
revoke all on function gestion.portal_owner_leases() from public, anon;
revoke all on function gestion.portal_tenant_tickets() from public, anon;
grant execute on function gestion.portal_tenant_leases() to authenticated;
grant execute on function gestion.portal_owner_properties() to authenticated;
grant execute on function gestion.portal_owner_leases() to authenticated;
grant execute on function gestion.portal_tenant_tickets() to authenticated;

do $$
declare
  r record;
  v_qual text;
  -- L'argument est une colonne, nue ou préfixée par l'alias de sa table.
  c_arg constant text := '\(((?:[a-z_]+\.)?[a-z_]+)\)';
  c_any constant text := '(\1 = any ((select gestion.%s())::uuid[]))';
  n_left int;
begin
  for r in
    select tablename, policyname, qual
      from pg_policies
     where schemaname = 'gestion'
       and cmd = 'SELECT'
       and qual ~ 'gestion\.portal_(tenant_lease|owner_lease|owner_property|tenant_ticket)\('
     order by tablename, policyname
  loop
    v_qual := r.qual;
    v_qual := regexp_replace(v_qual, 'gestion\.portal_tenant_lease' || c_arg, format(c_any, 'portal_tenant_leases'), 'g');
    v_qual := regexp_replace(v_qual, 'gestion\.portal_owner_lease' || c_arg, format(c_any, 'portal_owner_leases'), 'g');
    v_qual := regexp_replace(v_qual, 'gestion\.portal_owner_property' || c_arg, format(c_any, 'portal_owner_properties'), 'g');
    v_qual := regexp_replace(v_qual, 'gestion\.portal_tenant_ticket' || c_arg, format(c_any, 'portal_tenant_tickets'), 'g');
    execute format('alter policy %I on gestion.%I using (%s)', r.policyname, r.tablename, v_qual);
  end loop;

  select count(*) into n_left
    from pg_policies
   where schemaname = 'gestion'
     and cmd = 'SELECT'
     and qual ~ 'gestion\.portal_(tenant_lease|owner_lease|owner_property|tenant_ticket)\(';
  if n_left > 0 then
    raise exception '% policies de lecture du portail appellent encore une fonction par ligne', n_left;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Retour en arrière (à exécuter à la main ; remet chaque policy à l'appel par
-- ligne, puis retire la fonction) :
--
-- do $$
-- declare
--   r record;
--   c_new constant text := '\(((?:[a-z_]+\.)?org_id) = ANY \(\( SELECT gestion\.orgs_can\((''[a-z_.]+''::text)\) AS orgs_can\)::uuid\[\]\)\)';
--   c_old constant text := 'gestion.can(\1, \2)';
-- begin
--   for r in select tablename, policyname, qual, with_check from pg_policies
--             where schemaname = 'gestion' and (coalesce(qual, '') || coalesce(with_check, '')) like '%gestion.orgs_can(%' loop
--     execute format('alter policy %I on gestion.%I', r.policyname, r.tablename)
--       || case when r.qual is not null then format(' using (%s)', regexp_replace(r.qual, c_new, c_old, 'g')) else '' end
--       || case when r.with_check is not null then format(' with check (%s)', regexp_replace(r.with_check, c_new, c_old, 'g')) else '' end;
--   end loop;
-- end $$;
-- drop function gestion.orgs_can(text);
--
-- Pour le portail : les douze policies de lecture reprennent leur texte
-- d'origine, tel que 0006, 0010 et les fichiers suivants l'ont écrit (les
-- rejouer), puis :
--   drop function gestion.portal_tenant_tickets();
--   drop function gestion.portal_owner_leases();
--   drop function gestion.portal_owner_properties();
--   drop function gestion.portal_tenant_leases();
-- ---------------------------------------------------------------------------
