-- ===========================================================================
-- 0038 · Le choix de chacun sur les messages commerciaux de Morada.
--
-- Les conseils et les offres par e-mail et par SMS ne partent qu'à qui les a
-- demandés, par une case non cochée à l'inscription ou depuis son compte. Ce
-- choix est distinct de l'acceptation des conditions et de la politique de
-- confidentialité, et il se retire aussi facilement qu'il se donne.
--
-- gestion.marketing_consents garde chaque décision, datée par la base, avec
-- le texte auquel la personne a répondu (wording), sa langue et l'endroit
-- d'où elle a répondu : une décision est une ligne de plus, jamais une ligne
-- réécrite, pour que la preuve reste. L'état d'une personne est sa dernière
-- ligne (gestion.marketing_choice). Sans ligne : aucun message commercial.
--
-- Chacun lit et écrit ses propres lignes, sous son propre jeton ; personne ne
-- les modifie ni ne les supprime (elles suivent le compte à sa suppression).
--
-- Réversible :
--   drop function gestion.marketing_choice(uuid);
--   drop table gestion.marketing_consents;
-- ===========================================================================

create table if not exists gestion.marketing_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  email boolean not null,
  sms boolean not null,
  wording text not null check (char_length(wording) between 1 and 64),
  locale text not null check (locale in ('fr', 'en', 'de', 'lu')),
  source text not null check (source in ('web_signup', 'web_account', 'ios_signup', 'ios_account')),
  decided_at timestamptz not null default now()
);
create index if not exists marketing_consents_user_idx on gestion.marketing_consents (user_id, decided_at desc);

-- La date est celle de la base, quoi qu'envoie le client.
create or replace function gestion.marketing_consent_clock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.decided_at := now();
  return new;
end
$$;
revoke all on function gestion.marketing_consent_clock() from public, anon, authenticated;
drop trigger if exists marketing_consent_clock on gestion.marketing_consents;
create trigger marketing_consent_clock before insert on gestion.marketing_consents
  for each row execute function gestion.marketing_consent_clock();

alter table gestion.marketing_consents enable row level security;
revoke all on gestion.marketing_consents from public, anon, authenticated;
grant select, insert on gestion.marketing_consents to authenticated;

drop policy if exists marketing_consents_read_own on gestion.marketing_consents;
create policy marketing_consents_read_own on gestion.marketing_consents
  for select to authenticated using (user_id = auth.uid());
drop policy if exists marketing_consents_write_own on gestion.marketing_consents;
create policy marketing_consents_write_own on gestion.marketing_consents
  for insert to authenticated with check (user_id = auth.uid());

-- L'état d'une personne : sa dernière décision. Appelée par les envois (rôle de service), jamais par un client.
create or replace function gestion.marketing_choice(p_user uuid)
returns table (email boolean, sms boolean, decided_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select c.email, c.sms, c.decided_at
    from gestion.marketing_consents c
   where c.user_id = p_user
   order by c.decided_at desc, c.id desc
   limit 1;
$$;
revoke all on function gestion.marketing_choice(uuid) from public, anon, authenticated;
