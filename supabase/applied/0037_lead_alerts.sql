-- ===========================================================================
-- 0037 · Une alerte à l'équipe quand un bailleur termine son inscription.
--
-- Prérequis : gestion.notify_secret() et le secret `notify_secret` du coffre
-- (notifications de l'application mobile), l'extension pg_net.
--
-- 1. gestion.lead_alerts : une ligne par compte et par alerte envoyée, pour
--    qu'une alerte ne parte qu'une fois. Sa seule policy refuse tout : personne
--    ne la lit ni ne l'écrit depuis un navigateur ou un téléphone ; la
--    fonction Edge `leads` l'écrit avec le rôle de service.
-- 2. gestion.leads_post(jsonb) : l'appel à la fonction Edge `leads`, avec le
--    secret partagé. Ne lève jamais : sans secret, sans réseau, rien ne part.
-- 3. Le déclencheur sur auth.users : quand l'inscription d'un compte passe à
--    « complete » avec le rôle bailleur, l'alerte est demandée. Il ne lève
--    jamais et ne change rien au compte : une inscription ne peut pas échouer
--    à cause de lui.
--
-- Réversible :
--   drop trigger lead_signup_done on auth.users;
--   drop function gestion.lead_signup_done();
--   drop function gestion.leads_post(jsonb);
--   drop table gestion.lead_alerts;
-- ===========================================================================

create table if not exists gestion.lead_alerts (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('signup_complete')),
  sent_at timestamptz not null default now(),
  primary key (user_id, kind)
);
alter table gestion.lead_alerts enable row level security;
revoke all on gestion.lead_alerts from public, anon, authenticated;
-- Dite, plutôt que laissée à l'absence de policy : aucun client ne lit ni n'écrit cette table.
drop policy if exists lead_alerts_nobody on gestion.lead_alerts;
create policy lead_alerts_nobody on gestion.lead_alerts for all to authenticated using (false) with check (false);

create or replace function gestion.leads_post(p_body jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'notify_secret' limit 1;
  if v_secret is null then return; end if;
  perform net.http_post(
    url := 'https://lgmoocvumiuqjcqnrlej.supabase.co/functions/v1/leads',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret),
    body := p_body,
    timeout_milliseconds := 8000
  );
exception when others then
  null;
end
$$;
revoke all on function gestion.leads_post(jsonb) from public, anon, authenticated;

create or replace function gestion.lead_signup_done()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if coalesce(new.raw_user_meta_data->'morada_signup'->>'stage', '') = 'complete'
     and coalesce(old.raw_user_meta_data->'morada_signup'->>'stage', '') <> 'complete'
     and coalesce(new.raw_user_meta_data->'morada_signup'->>'role', '') = 'landlord' then
    perform gestion.leads_post(jsonb_build_object('user_id', new.id));
  end if;
  return new;
exception when others then
  return new;
end
$$;
revoke all on function gestion.lead_signup_done() from public, anon, authenticated;

drop trigger if exists lead_signup_done on auth.users;
create trigger lead_signup_done after update of raw_user_meta_data on auth.users
  for each row execute function gestion.lead_signup_done();
