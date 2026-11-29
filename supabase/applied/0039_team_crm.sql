-- ===========================================================================
-- 0039 · Le CRM interne de l'équipe Morada : qui en fait partie, où en est
-- chaque compte, ce que l'équipe en a noté (décision du propriétaire,
-- 29 novembre 2026).
--
-- Prérequis : 0001 (schéma gestion et ses droits), 0036
-- (gestion.billing_status), public.profiles, public.agencies et
-- public.crm_members (Morada). 0038 (gestion.marketing_consents) est lue
-- quand elle existe ; rien ici n'en dépend.
--
-- Le site de l'équipe est à part (dextermex/morada-team) et ne porte aucune
-- clé de service : chacun s'y connecte avec son propre compte Morada, et tout
-- ce que le site lit ou écrit passe par les sept fonctions ci-dessous,
-- appelées sous le jeton de la personne. Ce sont elles qui décident.
--
--   * Les quatre tables (staff_members, lead_status, lead_notes,
--     staff_access_log) sont fermées à tous les clients : aucun droit pour
--     `anon` ni `authenticated`, RLS active, une policy qui refuse tout.
--     Seules les fonctions, qui s'exécutent avec les droits de leur
--     propriétaire, les lisent et les écrivent.
--   * Qui n'est pas dans gestion.staff_members n'obtient rien : chaque
--     fonction lève 42501, sauf staff_role() qui répond null.
--   * Trois rôles. `owner` : tout, et la composition de l'équipe. `sales` :
--     lit les comptes, pose l'étape et le responsable, écrit des notes.
--     `support` : lit les comptes et écrit des notes.
--   * Ce qui est montré d'un compte : son identité, ses réponses à
--     l'inscription, le nom de ses espaces et son rôle dans chacun, l'état de
--     l'abonnement, l'étape et les notes de l'équipe. Rien des données d'un
--     espace (biens, baux, locataires, paiements) n'est lu ici.
--   * Chaque lecture d'une fiche et chaque écriture laisse une ligne dans
--     gestion.staff_access_log.
--
-- Codes que le site lit : 42501 (pas de l'équipe, ou pas permis à ce rôle),
-- P0002 (compte inconnu), 22023 (étape, rôle, responsable ou note refusés).
--
-- À l'application : les quatre clés vers auth.users demandent chacune un
-- verrou bref sur cette table, que le projet hébergé n'a pas toujours accordé
-- à temps (voir supabase/shared/migrations/20261002120000_notifications_mobile.sql).
-- À poser à une heure calme ; le fichier se rejoue sans dommage s'il s'arrête.
--
-- Le premier `owner` s'inscrit à la main, une fois, depuis l'éditeur SQL
-- (aucune fonction ne peut créer le premier membre) :
--   insert into gestion.staff_members (user_id, role)
--   select id, 'owner' from auth.users where lower(email) = lower('<adresse>');
--
-- Réversible :
--   drop function gestion.staff_set_member(text, text);
--   drop function gestion.staff_team();
--   drop function gestion.staff_add_note(uuid, text);
--   drop function gestion.staff_set_lead(uuid, text, uuid);
--   drop function gestion.staff_lead(uuid);
--   drop function gestion.staff_leads(text, text, integer, integer);
--   drop function gestion.staff_lead_objects(uuid, text, text, integer, integer);
--   drop function gestion.staff_role();
--   drop table gestion.staff_access_log;
--   drop table gestion.lead_notes;
--   drop table gestion.lead_status;
--   drop table gestion.staff_members;
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. LES TABLES
-- ---------------------------------------------------------------------------

-- L'équipe. `created_by` garde qui a ajouté la personne, sans clé : la ligne
-- survit au compte de celui qui l'a créée.
create table if not exists gestion.staff_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'sales', 'support')),
  created_at timestamptz not null default now(),
  created_by uuid
);

-- Où en est un compte pour l'équipe. Sans ligne : étape 'new', personne en charge.
create table if not exists gestion.lead_status (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stage text not null default 'new' check (stage in ('new', 'contacted', 'qualified', 'customer', 'lost')),
  owner_id uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists lead_status_owner_idx on gestion.lead_status (owner_id);

-- Les notes de l'équipe sur un compte. Une note ne se réécrit pas.
create table if not exists gestion.lead_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  author_id uuid not null,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists lead_notes_user_idx on gestion.lead_notes (user_id, created_at desc);

-- Le journal : qui a ouvert ou modifié quoi. `lead_id` est le compte concerné
-- (pour 'team', le membre ajouté, changé ou retiré). Sans clé : le journal
-- survit aux comptes.
create table if not exists gestion.staff_access_log (
  id bigint generated always as identity primary key,
  staff_id uuid not null,
  lead_id uuid,
  action text not null,
  at timestamptz not null default now()
);
create index if not exists staff_access_log_lead_idx on gestion.staff_access_log (lead_id, at desc);
create index if not exists staff_access_log_staff_idx on gestion.staff_access_log (staff_id, at desc);

-- Les droits par défaut du schéma (0001) donneraient lecture et écriture à
-- `authenticated` : ils sont retirés. La policy refuse tout, pour que la
-- table reste fermée même si un droit revenait.
alter table gestion.staff_members enable row level security;
revoke all on gestion.staff_members from public, anon, authenticated;
drop policy if exists staff_members_no_direct_access on gestion.staff_members;
create policy staff_members_no_direct_access on gestion.staff_members
  for all to authenticated using (false) with check (false);

alter table gestion.lead_status enable row level security;
revoke all on gestion.lead_status from public, anon, authenticated;
drop policy if exists lead_status_no_direct_access on gestion.lead_status;
create policy lead_status_no_direct_access on gestion.lead_status
  for all to authenticated using (false) with check (false);

alter table gestion.lead_notes enable row level security;
revoke all on gestion.lead_notes from public, anon, authenticated;
drop policy if exists lead_notes_no_direct_access on gestion.lead_notes;
create policy lead_notes_no_direct_access on gestion.lead_notes
  for all to authenticated using (false) with check (false);

alter table gestion.staff_access_log enable row level security;
revoke all on gestion.staff_access_log from public, anon, authenticated;
revoke all on sequence gestion.staff_access_log_id_seq from public, anon, authenticated;
drop policy if exists staff_access_log_no_direct_access on gestion.staff_access_log;
create policy staff_access_log_no_direct_access on gestion.staff_access_log
  for all to authenticated using (false) with check (false);

-- ---------------------------------------------------------------------------
-- 2. LE ROLE DE LA PERSONNE CONNECTEE
--
-- Le rôle dans l'équipe, ou null. Ne lève jamais : un jeton sans identité ou
-- illisible répond null, comme un compte hors de l'équipe.
-- ---------------------------------------------------------------------------
create or replace function gestion.staff_role()
returns text
language plpgsql stable security definer
set search_path = ''
as $$
begin
  return (select s.role from gestion.staff_members s where s.user_id = auth.uid());
exception when others then
  return null;
end
$$;
revoke all on function gestion.staff_role() from public, anon;
grant execute on function gestion.staff_role() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. LA FICHE D'UN COMPTE, CONSTRUITE A UN SEUL ENDROIT
--
-- Fonction interne : aucun client ne peut l'exécuter (ni `anon`, ni
-- `authenticated`), et elle ne vérifie aucun rôle. Les fonctions ci-dessous
-- le font une fois, puis l'appellent. Elle s'exécute avec les droits de qui
-- l'appelle : seule, elle ne donnerait rien de plus à personne.
--
-- Un compte y figure s'il est passé par l'inscription du produit
-- (`morada_signup` dans ses métadonnées) autrement que comme locataire, ou
-- s'il tient un espace (une ligne dans public.crm_members). Le locataire
-- d'un bailleur n'est pas un prospect de Morada : il n'apparaît pas ici. `p_user` null : tous ces comptes, du plus récent
-- au plus ancien, filtrés et paginés ; sinon ce compte seul.
--
-- Une seule requête : le filtre et la page d'abord, puis les espaces,
-- l'abonnement, le décompte des notes et le choix marketing pour les seules
-- lignes de la page. La jointure sur gestion.marketing_consents n'est écrite
-- que si la table existe (0038) ; rien d'autre n'est assemblé à l'exécution,
-- et toute valeur reçue passe en paramètre.
--
-- Le domaine d'entreprise suit la liste des messageries grand public de
-- supabase/shared/functions/leads/logic.ts (FREE_MAIL) : à tenir à jour avec elle.
-- ---------------------------------------------------------------------------
create or replace function gestion.staff_lead_objects(
  p_user uuid, p_search text, p_stage text, p_limit integer, p_offset integer)
returns setof jsonb
language plpgsql stable
set search_path = ''
as $fn$
declare
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_digits text;
  v_consent text := 'left join lateral (select false as email, false as sms) mc on true';
begin
  -- Une recherche faite de chiffres se compare au numéro sans ses espaces ni son « + ».
  if v_search ~ '^[+0-9 ().-]+$' then
    v_digits := regexp_replace(v_search, '[^0-9]', '', 'g');
    if char_length(v_digits) < 3 then
      v_digits := null;
    end if;
  end if;
  if to_regclass('gestion.marketing_consents') is not null then
    v_consent := $c$left join lateral (
      select c.email, c.sms
        from gestion.marketing_consents c
       where c.user_id = a.id
       order by c.decided_at desc, c.id desc
       limit 1) mc on true$c$;
  end if;

  return query execute $q$
    with acc as (
      select u.id,
             nullif(btrim(u.email::text), '') as email,
             case when ph.digits = '' then null
                  when ph.digits like '+%' then ph.digits
                  else '+' || ph.digits end as phone,
             u.created_at,
             u.last_sign_in_at,
             coalesce(u.raw_user_meta_data, '{}'::jsonb) as meta,
             coalesce(
               nullif(btrim(concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), ''))), ''),
               nullif(btrim(concat_ws(' ', nullif(btrim(u.raw_user_meta_data ->> 'first_name'), ''),
                                           nullif(btrim(u.raw_user_meta_data ->> 'last_name'), ''))), ''),
               '') as name,
             case when dom.domain <> all (array[
               'gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com', 'hotmail.com', 'hotmail.fr', 'hotmail.de', 'hotmail.be',
               'outlook.com', 'outlook.fr', 'outlook.de', 'live.com', 'live.fr', 'live.be', 'msn.com', 'yahoo.com', 'yahoo.fr', 'yahoo.de',
               'aol.com', 'gmx.de', 'gmx.net', 'gmx.lu', 'gmx.fr', 'web.de', 't-online.de', 'proton.me', 'protonmail.com', 'pm.me',
               'pt.lu', 'vo.lu', 'internet.lu', 'tango.lu', 'orange.fr', 'free.fr', 'wanadoo.fr', 'laposte.net', 'sfr.fr', 'skynet.be', 'telenet.be'
             ]) then dom.domain end as company_domain,
             coalesce(ls.stage, 'new') as stage,
             ls.owner_id
        from auth.users u
        left join public.profiles p on p.id = u.id
        left join gestion.lead_status ls on ls.user_id = u.id
        cross join lateral (select regexp_replace(coalesce(u.phone, ''), '[^0-9+]', '', 'g') as digits) ph
        cross join lateral (
          select case when lower(btrim(u.email::text)) ~ '^[^@]*@[a-z0-9.-]+\.[a-z]{2,}$'
                      then split_part(lower(btrim(u.email::text)), '@', 2) end as domain) dom
       where ($1::uuid is null or u.id = $1)
         and ((u.raw_user_meta_data ? 'morada_signup'
               and coalesce(u.raw_user_meta_data #>> '{morada_signup,role}', '') <> 'tenant')
              or exists (select 1 from public.crm_members m where m.user_id = u.id))
    ),
    page as (
      select a.*
        from acc a
       where ($4::text is null or a.stage = $4)
         and ($2::text is null
              or strpos(lower(a.name), $2) > 0
              or strpos(lower(coalesce(a.email, '')), $2) > 0
              or strpos(coalesce(a.phone, ''), $2) > 0
              or ($3::text is not null and strpos(replace(coalesce(a.phone, ''), '+', ''), $3) > 0)
              or strpos(coalesce(a.company_domain, ''), $2) > 0
              or exists (select 1
                           from public.crm_members m
                           join public.agencies g on g.id = m.agency_id
                          where m.user_id = a.id and strpos(lower(g.name), $2) > 0))
       order by a.created_at desc nulls last, a.id
       limit $5 offset $6
    )
    select jsonb_build_object(
             'user_id', a.id,
             'name', a.name,
             'email', a.email,
             'phone', a.phone,
             'language', nullif(a.meta ->> 'preferred_language', ''),
             'created_at', a.created_at,
             'last_sign_in_at', a.last_sign_in_at,
             'signup_role', a.meta #>> '{morada_signup,role}',
             'signup_stage', a.meta #>> '{morada_signup,stage}',
             'lots', coalesce(nullif(a.meta #>> '{morada_mobile,quiz,units}', ''),
                              nullif(a.meta #>> '{morada_signup,preferences,properties}', '')),
             'challenge', nullif(a.meta #>> '{morada_signup,preferences,challenge}', ''),
             'hours', nullif(a.meta #>> '{morada_signup,preferences,involvement}', ''),
             'company_domain', a.company_domain,
             'workspaces', coalesce(w.list, '[]'::jsonb),
             'subscription', sub.status,
             'stage', a.stage,
             'owner_id', a.owner_id,
             'owner_name', own.name,
             'notes', coalesce(nt.n, 0),
             'marketing_email', coalesce(mc.email, false),
             'marketing_sms', coalesce(mc.sms, false))
      from page a
      left join lateral (
        select jsonb_agg(jsonb_build_object('name', g.name, 'role', m.role) order by g.name, m.role) as list
          from public.crm_members m
          join public.agencies g on g.id = m.agency_id
         where m.user_id = a.id) w on true
      left join lateral (
        select b.status
          from public.crm_members m
          join gestion.billing_status b on b.org_id = m.agency_id
         where m.user_id = a.id
         order by (b.status = 'active') desc, (b.status = 'trialing') desc, b.updated_at desc
         limit 1) sub on true
      left join lateral (
        select count(*)::integer as n from gestion.lead_notes n where n.user_id = a.id) nt on true
      left join lateral (
        select coalesce(
                 nullif(btrim(concat_ws(' ', nullif(btrim(op.first_name), ''), nullif(btrim(op.last_name), ''))), ''),
                 nullif(btrim(concat_ws(' ', nullif(btrim(ou.raw_user_meta_data ->> 'first_name'), ''),
                                             nullif(btrim(ou.raw_user_meta_data ->> 'last_name'), ''))), ''),
                 '') as name
          from auth.users ou
          left join public.profiles op on op.id = ou.id
         where ou.id = a.owner_id) own on true
      $q$ || v_consent || $q$
     order by a.created_at desc nulls last, a.id
  $q$
  using p_user, v_search, v_digits, nullif(btrim(coalesce(p_stage, '')), ''),
        least(greatest(coalesce(p_limit, 100), 1), 200), greatest(coalesce(p_offset, 0), 0);
end
$fn$;
revoke all on function gestion.staff_lead_objects(uuid, text, text, integer, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. LA LISTE DES COMPTES
--
-- Une fiche par compte, du plus récent au plus ancien. `p_search` cherche
-- dans le nom, l'adresse, le numéro, le domaine d'entreprise et le nom des
-- espaces, sans tenir compte de la casse ; `p_stage` ne garde qu'une étape ;
-- `p_limit` est ramené entre 1 et 200. Le rôle est vérifié une fois, pas par
-- ligne. N'écrit rien au journal.
-- ---------------------------------------------------------------------------
create or replace function gestion.staff_leads(
  p_search text default null, p_stage text default null, p_limit integer default 100, p_offset integer default 0)
returns setof jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if gestion.staff_role() is null then
    raise exception 'gestion: reserved to the Morada team' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_stage, '')), '') is not null
     and btrim(p_stage) not in ('new', 'contacted', 'qualified', 'customer', 'lost') then
    raise exception 'gestion: unknown stage' using errcode = '22023';
  end if;
  return query select o from gestion.staff_lead_objects(null, p_search, p_stage, p_limit, p_offset) o;
end
$$;
revoke all on function gestion.staff_leads(text, text, integer, integer) from public, anon;
grant execute on function gestion.staff_leads(text, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. LA FICHE D'UN COMPTE, AVEC SES NOTES
--
-- La même fiche, plus `notes_list`, de la plus récente à la plus ancienne.
-- Chaque lecture est inscrite au journal ('read').
-- ---------------------------------------------------------------------------
create or replace function gestion.staff_lead(p_user uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_lead jsonb;
begin
  if gestion.staff_role() is null then
    raise exception 'gestion: reserved to the Morada team' using errcode = '42501';
  end if;
  if p_user is not null then
    select o into v_lead from gestion.staff_lead_objects(p_user, null, null, 1, 0) o;
  end if;
  if v_lead is null then
    raise exception 'gestion: unknown account' using errcode = 'P0002';
  end if;

  insert into gestion.staff_access_log (staff_id, lead_id, action) values (auth.uid(), p_user, 'read');

  return v_lead || jsonb_build_object('notes_list', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', n.id,
             'body', n.body,
             'author_id', n.author_id,
             'author_name', coalesce(
               nullif(btrim(concat_ws(' ', nullif(btrim(ap.first_name), ''), nullif(btrim(ap.last_name), ''))), ''),
               nullif(btrim(concat_ws(' ', nullif(btrim(au.raw_user_meta_data ->> 'first_name'), ''),
                                           nullif(btrim(au.raw_user_meta_data ->> 'last_name'), ''))), ''),
               ''),
             'created_at', n.created_at)
           order by n.created_at desc, n.id desc)
      from gestion.lead_notes n
      left join auth.users au on au.id = n.author_id
      left join public.profiles ap on ap.id = n.author_id
     where n.user_id = p_user), '[]'::jsonb));
end
$$;
revoke all on function gestion.staff_lead(uuid) from public, anon;
grant execute on function gestion.staff_lead(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. L'ETAPE ET LE RESPONSABLE D'UN COMPTE
--
-- `owner` et `sales` seulement. `p_stage` null garde l'étape en place ;
-- `p_owner` null retire le responsable, sinon ce doit être un membre de
-- l'équipe. Inscrit 'set' au journal et rend la fiche.
-- ---------------------------------------------------------------------------
create or replace function gestion.staff_set_lead(p_user uuid, p_stage text, p_owner uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_role text := gestion.staff_role();
  v_me uuid;
  v_lead jsonb;
begin
  if v_role is null or v_role not in ('owner', 'sales') then
    raise exception 'gestion: reserved to the owners and sales of the Morada team' using errcode = '42501';
  end if;
  v_me := auth.uid();
  if p_stage is not null and p_stage not in ('new', 'contacted', 'qualified', 'customer', 'lost') then
    raise exception 'gestion: unknown stage' using errcode = '22023';
  end if;
  if p_owner is not null and not exists (select 1 from gestion.staff_members s where s.user_id = p_owner) then
    raise exception 'gestion: the person in charge must be a member of the team' using errcode = '22023';
  end if;
  if p_user is null or not exists (select 1 from gestion.staff_lead_objects(p_user, null, null, 1, 0)) then
    raise exception 'gestion: unknown account' using errcode = 'P0002';
  end if;

  insert into gestion.lead_status as ls (user_id, stage, owner_id, updated_at, updated_by)
  values (p_user, coalesce(p_stage, 'new'), p_owner, now(), v_me)
  on conflict (user_id) do update
    set stage = coalesce(p_stage, ls.stage),
        owner_id = excluded.owner_id,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;

  insert into gestion.staff_access_log (staff_id, lead_id, action) values (v_me, p_user, 'set');

  select o into v_lead from gestion.staff_lead_objects(p_user, null, null, 1, 0) o;
  return v_lead;
end
$$;
revoke all on function gestion.staff_set_lead(uuid, text, uuid) from public, anon;
grant execute on function gestion.staff_set_lead(uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. UNE NOTE SUR UN COMPTE
--
-- Toute l'équipe. Le texte est débarrassé de ses blancs de début et de fin ;
-- vide ou de plus de 4000 caractères, il est refusé. Inscrit 'note' au
-- journal et rend la note.
-- ---------------------------------------------------------------------------
create or replace function gestion.staff_add_note(p_user uuid, p_body text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_body text := regexp_replace(coalesce(p_body, ''), '^\s+|\s+$', '', 'g');
  v_id uuid;
  v_at timestamptz;
begin
  if gestion.staff_role() is null then
    raise exception 'gestion: reserved to the Morada team' using errcode = '42501';
  end if;
  v_me := auth.uid();
  if char_length(v_body) not between 1 and 4000 then
    raise exception 'gestion: a note holds between 1 and 4000 characters' using errcode = '22023';
  end if;
  if p_user is null or not exists (select 1 from gestion.staff_lead_objects(p_user, null, null, 1, 0)) then
    raise exception 'gestion: unknown account' using errcode = 'P0002';
  end if;

  insert into gestion.lead_notes (user_id, author_id, body)
  values (p_user, v_me, v_body)
  returning id, created_at into v_id, v_at;

  insert into gestion.staff_access_log (staff_id, lead_id, action) values (v_me, p_user, 'note');

  return (
    select jsonb_build_object(
             'id', v_id,
             'user_id', p_user,
             'body', v_body,
             'author_id', v_me,
             'author_name', coalesce(
               nullif(btrim(concat_ws(' ', nullif(btrim(ap.first_name), ''), nullif(btrim(ap.last_name), ''))), ''),
               nullif(btrim(concat_ws(' ', nullif(btrim(au.raw_user_meta_data ->> 'first_name'), ''),
                                           nullif(btrim(au.raw_user_meta_data ->> 'last_name'), ''))), ''),
               ''),
             'created_at', v_at)
      from auth.users au
      left join public.profiles ap on ap.id = au.id
     where au.id = v_me);
end
$$;
revoke all on function gestion.staff_add_note(uuid, text) from public, anon;
grant execute on function gestion.staff_add_note(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. L'EQUIPE
--
-- Toute l'équipe la lit (pour choisir un responsable) ; l'adresse de chacun
-- n'est rendue qu'au rôle `owner`, null pour les autres.
-- ---------------------------------------------------------------------------
create or replace function gestion.staff_team()
returns setof jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_role text := gestion.staff_role();
begin
  if v_role is null then
    raise exception 'gestion: reserved to the Morada team' using errcode = '42501';
  end if;
  return query
    select jsonb_build_object(
             'user_id', s.user_id,
             'name', coalesce(
               nullif(btrim(concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), ''))), ''),
               nullif(btrim(concat_ws(' ', nullif(btrim(u.raw_user_meta_data ->> 'first_name'), ''),
                                           nullif(btrim(u.raw_user_meta_data ->> 'last_name'), ''))), ''),
               ''),
             'email', case when v_role = 'owner' then u.email::text end,
             'role', s.role,
             'created_at', s.created_at)
      from gestion.staff_members s
      join auth.users u on u.id = s.user_id
      left join public.profiles p on p.id = s.user_id
     order by array_position(array['owner', 'sales', 'support'], s.role), s.created_at, s.user_id;
end
$$;
revoke all on function gestion.staff_team() from public, anon;
grant execute on function gestion.staff_team() to authenticated;

-- ---------------------------------------------------------------------------
-- 9. AJOUTER, CHANGER OU RETIRER UN MEMBRE
--
-- Rôle `owner` seulement. Le compte se trouve par son adresse confirmée,
-- sans tenir compte de la casse ; une adresse qui ne désigne pas un compte
-- et un seul est inconnue. `p_role` null retire la personne. Le dernier
-- `owner` ne se retire ni ne change de rôle : l'équipe garde toujours
-- quelqu'un pour la gérer. Inscrit 'team' au journal et rend le membre
-- (`role` null une fois retiré).
-- ---------------------------------------------------------------------------
create or replace function gestion.staff_set_member(p_email text, p_role text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ids uuid[];
  v_target uuid;
  v_old text;
begin
  if gestion.staff_role() is distinct from 'owner' then
    raise exception 'gestion: reserved to the owners of the Morada team' using errcode = '42501';
  end if;
  v_me := auth.uid();
  if p_role is not null and p_role not in ('owner', 'sales', 'support') then
    raise exception 'gestion: unknown role' using errcode = '22023';
  end if;

  if v_email <> '' then
    select array_agg(u.id) into v_ids
      from auth.users u
     where lower(u.email::text) = v_email and u.email_confirmed_at is not null;
  end if;
  if coalesce(array_length(v_ids, 1), 0) <> 1 then
    raise exception 'gestion: unknown account' using errcode = 'P0002';
  end if;
  v_target := v_ids[1];

  -- Les lignes des `owner` sont verrouillées le temps de décider : deux
  -- changements simultanés ne peuvent pas retirer les deux derniers.
  perform 1 from gestion.staff_members s where s.role = 'owner' for update;
  select s.role into v_old from gestion.staff_members s where s.user_id = v_target;
  if v_old = 'owner' and p_role is distinct from 'owner'
     and (select count(*) from gestion.staff_members s where s.role = 'owner') <= 1 then
    raise exception 'gestion: the last owner of the team stays an owner' using errcode = '42501';
  end if;

  if p_role is null then
    delete from gestion.staff_members s where s.user_id = v_target;
  else
    insert into gestion.staff_members as s (user_id, role, created_by)
    values (v_target, p_role, v_me)
    on conflict (user_id) do update set role = excluded.role;
  end if;

  insert into gestion.staff_access_log (staff_id, lead_id, action) values (v_me, v_target, 'team');

  return (
    select jsonb_build_object(
             'user_id', u.id,
             'name', coalesce(
               nullif(btrim(concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), ''))), ''),
               nullif(btrim(concat_ws(' ', nullif(btrim(u.raw_user_meta_data ->> 'first_name'), ''),
                                           nullif(btrim(u.raw_user_meta_data ->> 'last_name'), ''))), ''),
               ''),
             'email', u.email::text,
             'role', s.role,
             'created_at', s.created_at)
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join gestion.staff_members s on s.user_id = u.id
     where u.id = v_target);
end
$$;
revoke all on function gestion.staff_set_member(text, text) from public, anon;
grant execute on function gestion.staff_set_member(text, text) to authenticated;
