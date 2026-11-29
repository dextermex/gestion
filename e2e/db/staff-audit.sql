-- ===========================================================================
-- Staff audit: the team CRM's doors (supabase/applied/0039_team_crm.sql),
-- checked on the assembled schema.
--
-- rls-audit.sql proves structure and isolation-audit.sql proves what a
-- workspace keeps to itself. This file proves who may read the list of
-- accounts and what each role of the Morada team may do with it:
--
--   * the four tables answer no client directly, with or without a grant;
--   * `anon` executes none of the seven functions, and an account outside
--     the team gets 42501 from each of them, except staff_role(), which
--     answers null and never raises;
--   * the team reads an account with the agreed keys and nothing else of
--     the account system; `support` writes notes and cannot set a stage;
--     `sales` sets stage and person in charge; only `owner` manages the
--     team, and the last owner stays;
--   * the codes the site reads: 42501, P0002 (unknown account), 22023 (a
--     stage, role, person in charge or note that is refused);
--   * a read of one account and every write leave a line in the log.
--
-- It creates its own accounts (an owner, a sales member, a support member,
-- an outsider, and the accounts they look at), runs its checks, and leaves
-- nothing behind: everything it wrote is undone at the end. It runs as the
-- role that applied the migrations, on a database whose team is empty (the
-- throwaway one); it refuses to start otherwise. Any check that fails raises
-- and stops the run. On success the last line reads "STAFF AUDIT PASSED".
-- ===========================================================================
\set ON_ERROR_STOP on

do $$
declare
  sfx text := left(replace(gen_random_uuid()::text, '-', ''), 12);
  owner_id uuid := gen_random_uuid();
  sales_id uuid := gen_random_uuid();
  support_id uuid := gen_random_uuid();
  outsider_id uuid := gen_random_uuid();
  lead_id uuid := gen_random_uuid();      -- signed up, holds a workspace, company address
  lead2_id uuid := gen_random_uuid();     -- signed up only, free mail, address not confirmed
  legacy_id uuid := gen_random_uuid();    -- from before the sign-up, holds a workspace
  stranger_id uuid := gen_random_uuid();  -- neither: not an account the team sees
  tenant_id uuid := gen_random_uuid();    -- signed up as a landlord's tenant, no workspace: not a prospect, not seen either
  agency_a uuid := gen_random_uuid();
  agency_b uuid := gen_random_uuid();
  secret text := 'staff-audit-secret-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  lead_phone text := '9990' || lpad((floor(random() * 1e10))::bigint::text, 10, '0');
  tables constant text[] := array['staff_members', 'lead_status', 'lead_notes', 'staff_access_log'];
  doors constant text[] := array[
    'gestion.staff_role()', 'gestion.staff_leads(text,text,integer,integer)', 'gestion.staff_lead(uuid)',
    'gestion.staff_set_lead(uuid,text,uuid)', 'gestion.staff_add_note(uuid,text)', 'gestion.staff_team()',
    'gestion.staff_set_member(text,text)'];
  lead_keys constant text[] := array[
    'user_id', 'name', 'email', 'phone', 'language', 'created_at', 'last_sign_in_at', 'signup_role', 'signup_stage',
    'lots', 'challenge', 'hours', 'company_domain', 'workspaces', 'subscription', 'stage', 'owner_id', 'owner_name',
    'notes', 'marketing_email', 'marketing_sms'];
  calls text[];
  consents boolean := to_regclass('gestion.marketing_consents') is not null;
  q text; t text; who uuid;
  o jsonb; note jsonb; list jsonb;
  keys text[];
  n int; m int;
  r record;
begin
  if exists (select 1 from gestion.staff_members) then
    raise exception 'the staff audit runs on a database whose team is empty: this one has members';
  end if;

  -- ------------------------------------------------------------------------
  -- 0. Structure: closed tables, seven doors for signed-in accounts only.
  -- ------------------------------------------------------------------------
  foreach t in array tables loop
    if to_regclass('gestion.' || t) is null then raise exception 'gestion.% is missing', t; end if;
    select c.relrowsecurity, (select count(*) from pg_policy p where p.polrelid = c.oid) as policies into r
      from pg_class c where c.oid = to_regclass('gestion.' || t);
    if not r.relrowsecurity or r.policies <> 1 then
      raise exception 'gestion.%: row-level security % with % policies, expected on with the one that refuses', t, r.relrowsecurity, r.policies;
    end if;
    foreach q in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege('authenticated', 'gestion.' || t, q) or has_table_privilege('anon', 'gestion.' || t, q) then
        raise exception 'a client role holds % on gestion.%', q, t;
      end if;
    end loop;
  end loop;
  foreach q in array doors loop
    if to_regprocedure(q) is null then raise exception 'expected function % is missing', q; end if;
    select p.prosecdef, p.proconfig into r from pg_proc p where p.oid = to_regprocedure(q);
    if not r.prosecdef or r.proconfig is null or not ('search_path=""' = any (r.proconfig)) then
      raise exception '% is not a security definer with an empty search_path', q;
    end if;
    if not has_function_privilege('authenticated', q, 'EXECUTE') then raise exception 'authenticated may not execute %', q; end if;
    if has_function_privilege('anon', q, 'EXECUTE') or has_function_privilege('public', q, 'EXECUTE') then
      raise exception 'anon or public may execute %', q;
    end if;
  end loop;
  -- The one inner function builds the account object and checks no role: no client role may call it.
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'gestion' and (p.proname like 'staff\_%' or p.proname like 'lead\_%');
  if n <> 8 then raise exception '% functions named staff_ or lead_ in gestion, expected the seven doors and one inner function', n; end if;
  if has_function_privilege('authenticated', 'gestion.staff_lead_objects(uuid,text,text,integer,integer)', 'EXECUTE')
     or has_function_privilege('anon', 'gestion.staff_lead_objects(uuid,text,text,integer,integer)', 'EXECUTE')
     or has_function_privilege('public', 'gestion.staff_lead_objects(uuid,text,text,integer,integer)', 'EXECUTE') then
    raise exception 'a client role may execute gestion.staff_lead_objects';
  end if;
  raise notice 'structure: four closed tables, seven doors for authenticated only, the inner function for no client';

  begin
    -- ----------------------------------------------------------------------
    -- Fixtures, written by the role that runs the audit.
    -- ----------------------------------------------------------------------
    insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at) values
      (owner_id, 'authenticated', 'authenticated', 'owner-' || sfx || '@team-' || sfx || '.invalid', now(),
        '{"first_name":"Meta","last_name":"Owner"}', now(), now()),
      (sales_id, 'authenticated', 'authenticated', 'sales-' || sfx || '@team-' || sfx || '.invalid', now(),
        '{"first_name":"Sacha","last_name":"Sales"}', now(), now()),
      (support_id, 'authenticated', 'authenticated', 'support-' || sfx || '@team-' || sfx || '.invalid', now(),
        '{"first_name":"Sam","last_name":"Support"}', now(), now()),
      (outsider_id, 'authenticated', 'authenticated', 'outsider-' || sfx || '@team-' || sfx || '.invalid', now(),
        '{"first_name":"Olive","last_name":"Outside"}', now(), now()),
      (stranger_id, 'authenticated', 'authenticated', 'stranger-' || sfx || '@elsewhere-' || sfx || '.invalid', now(),
        '{"first_name":"Stan","last_name":"Stranger"}', now(), now());
    -- The accounts the team looks at, dated ahead so that they lead the list on any database.
    insert into auth.users (id, aud, role, email, email_confirmed_at, phone, encrypted_password, recovery_token,
                            raw_user_meta_data, created_at, updated_at, last_sign_in_at) values
      (lead_id, 'authenticated', 'authenticated', 'lea@cabinet-' || sfx || '.lu', now(), lead_phone, secret, secret,
        '{"first_name":"Lea","last_name":"Lead","preferred_language":"de","morada_signup":{"version":1,"stage":"complete","role":"landlord","preferences":{"properties":"2-5","challenge":"rent","involvement":"5"}},"morada_mobile":{"quiz":{"units":"6-10"}}}',
        now() + interval '2 days', now(), now());
    insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at) values
      (lead2_id, 'authenticated', 'authenticated', 'sam.' || sfx || '@gmail.com', null,
        '{"morada_signup":{"stage":"role","role":"landlord","preferences":{"properties":"1"}}}', now() + interval '3 days', now()),
      (legacy_id, 'authenticated', 'authenticated', 'legacy-' || sfx || '@regie-' || sfx || '.lu', now(), null, now() + interval '1 day', now()),
      -- Dated ahead of every lead: listed, it would come first and break the order checked below.
      (tenant_id, 'authenticated', 'authenticated', 'tenant-' || sfx || '@cabinet-' || sfx || '.lu', now(),
        '{"first_name":"Tess","last_name":"Tenant","morada_signup":{"version":1,"stage":"complete","role":"tenant"}}', now() + interval '5 days', now());
    -- The name a person keeps in their profile comes before the one typed at sign-up.
    insert into public.profiles (id, first_name, last_name) values (owner_id, 'Odile', 'Owner')
      on conflict (id) do update set first_name = excluded.first_name, last_name = excluded.last_name;

    insert into public.agencies (id, slug, name) values
      (agency_a, 'staff-audit-a-' || sfx, 'Cabinet Audit ' || sfx), (agency_b, 'staff-audit-b-' || sfx, 'Regie Audit ' || sfx);
    insert into public.crm_members (user_id, agency_id, role, status) values
      (lead_id, agency_a, 'owner', 'active'), (legacy_id, agency_b, 'admin', 'active');
    -- A running trial on one store beats a later cancellation on the other; a cancelled workspace says so.
    insert into gestion.billing_status (org_id, source, status, current_period_end, updated_at) values
      (agency_a, 'apple', 'trialing', now() + interval '20 days', now() - interval '2 days'),
      (agency_a, 'stripe', 'canceled', now() - interval '1 day', now()),
      (agency_b, 'stripe', 'canceled', now() - interval '1 day', now());
    if consents then
      execute 'insert into gestion.marketing_consents (user_id, email, sms, wording, locale, source) values ($1, true, false, ''staff-audit'', ''fr'', ''web_signup'')'
        using lead_id;
    end if;
    -- The first members are written by hand, as in production.
    insert into gestion.staff_members (user_id, role) values (owner_id, 'owner'), (sales_id, 'sales'), (support_id, 'support');

    calls := array[
      'select count(*) from gestion.staff_leads()',
      format('select gestion.staff_lead(%L)', lead_id),
      format('select gestion.staff_set_lead(%L, ''contacted'', null)', lead_id),
      format('select gestion.staff_add_note(%L, ''x'')', lead_id),
      'select count(*) from gestion.staff_team()',
      format('select gestion.staff_set_member(%L, ''owner'')', 'outsider-' || sfx || '@team-' || sfx || '.invalid')];

    -- ----------------------------------------------------------------------
    -- 1. Outside the team: null from staff_role(), 42501 from everything else.
    --    The refusal must be the function's own, not a missing grant.
    -- ----------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', outsider_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if gestion.staff_role() is not null then raise exception 'an account outside the team has a role: %', gestion.staff_role(); end if;
    foreach q in array calls loop
      begin
        execute q;
        raise exception 'ACCEPTED from an account outside the team: %', q;
      exception when insufficient_privilege then
        if sqlerrm not like 'gestion: reserved%' then raise; end if;
      end;
    end loop;
    -- A session without an identity, and one whose claims cannot be read.
    perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
    if gestion.staff_role() is not null then raise exception 'a session without an identity has a role'; end if;
    foreach q in array calls loop
      begin
        execute q;
        raise exception 'ACCEPTED from a session without an identity: %', q;
      exception when insufficient_privilege then
        if sqlerrm not like 'gestion: reserved%' then raise; end if;
      end;
    end loop;
    perform set_config('request.jwt.claims', 'not json', true);
    if gestion.staff_role() is not null then raise exception 'unreadable claims have a role'; end if;
    begin
      perform count(*) from gestion.staff_leads();
      raise exception 'ACCEPTED with unreadable claims: the list of accounts';
    exception when insufficient_privilege then
      if sqlerrm not like 'gestion: reserved%' then raise; end if;
    end;
    reset role;
    select count(*) into n from gestion.staff_access_log;
    if n <> 0 then raise exception 'refused calls left % lines in the log', n; end if;
    raise notice 'outsider: null role, six refusals with 42501, nothing written';

    -- ----------------------------------------------------------------------
    -- 2. anon executes nothing, whatever the claims say.
    -- ----------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'anon')::text, true);
    set local role anon;
    foreach q in array array['select gestion.staff_role()'] || calls loop
      begin
        execute q;
        raise exception 'ACCEPTED from anon: %', q;
      exception when insufficient_privilege then
        if sqlerrm not like 'permission denied%' then raise; end if;
      end;
    end loop;
    reset role;
    raise notice 'anon: seven refusals';

    -- ----------------------------------------------------------------------
    -- 3. The team reads the accounts: the agreed keys, the values the
    --    account holds, nothing else of the account system.
    -- ----------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', support_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if gestion.staff_role() is distinct from 'support' then raise exception 'support reads its role as %', gestion.staff_role(); end if;

    select jsonb_agg(x order by ord) into list from gestion.staff_leads(null, null, 3, 0) with ordinality as l(x, ord);
    if jsonb_array_length(list) <> 3
       or (list -> 0 ->> 'user_id')::uuid <> lead2_id or (list -> 1 ->> 'user_id')::uuid <> lead_id or (list -> 2 ->> 'user_id')::uuid <> legacy_id then
      raise exception 'the list does not open on the three newest accounts in order: %', list;
    end if;
    select x into o from gestion.staff_leads(null, null, 1, 2) x;
    if (o ->> 'user_id')::uuid <> legacy_id then raise exception 'limit and offset do not page the list: %', o; end if;
    select count(*) into n from gestion.staff_leads('stranger-' || sfx) x;
    select count(*) into m from gestion.staff_leads(sfx) x where (x ->> 'user_id')::uuid in (owner_id, sales_id, support_id, outsider_id, stranger_id, tenant_id);
    if n <> 0 or m <> 0 then raise exception 'an account that neither signed up nor holds a workspace is listed'; end if;

    o := list -> 1;
    select array_agg(k) into keys from jsonb_object_keys(o) k;
    if not (keys @> lead_keys and keys <@ lead_keys) then raise exception 'the account object carries the keys %, expected %', keys, lead_keys; end if;
    if o ->> 'name' <> 'Lea Lead' or o ->> 'email' <> 'lea@cabinet-' || sfx || '.lu' or o ->> 'phone' <> '+' || lead_phone
       or o ->> 'language' <> 'de' or o ->> 'signup_role' <> 'landlord' or o ->> 'signup_stage' <> 'complete'
       or o ->> 'lots' <> '6-10' or o ->> 'challenge' <> 'rent' or o ->> 'hours' <> '5'
       or o ->> 'company_domain' <> 'cabinet-' || sfx || '.lu'
       or o -> 'workspaces' <> jsonb_build_array(jsonb_build_object('name', 'Cabinet Audit ' || sfx, 'role', 'owner'))
       or o ->> 'subscription' <> 'trialing' or o ->> 'stage' <> 'new'
       or o -> 'owner_id' <> 'null'::jsonb or o -> 'owner_name' <> 'null'::jsonb or o -> 'notes' <> '0'::jsonb
       or o -> 'marketing_email' <> to_jsonb(consents) or o -> 'marketing_sms' <> 'false'::jsonb
       or o ->> 'created_at' is null or o ->> 'last_sign_in_at' is null then
      raise exception 'the account object does not say what the account holds: %', o;
    end if;
    if o is null or o::text like '%' || secret || '%' then raise exception 'the account object carries a column of the account system it should not'; end if;

    o := list -> 0;
    if o ->> 'name' <> '' or o ->> 'lots' <> '1' or o -> 'company_domain' <> 'null'::jsonb or o -> 'phone' <> 'null'::jsonb
       or o -> 'language' <> 'null'::jsonb or o -> 'workspaces' <> '[]'::jsonb or o -> 'subscription' <> 'null'::jsonb
       or o ->> 'signup_stage' <> 'role' or o -> 'challenge' <> 'null'::jsonb
       or o -> 'marketing_email' <> 'false'::jsonb or o -> 'marketing_sms' <> 'false'::jsonb then
      raise exception 'an account that only began the sign-up reads wrong: %', o;
    end if;
    o := list -> 2;
    if o -> 'signup_role' <> 'null'::jsonb or o -> 'signup_stage' <> 'null'::jsonb or o ->> 'subscription' <> 'canceled'
       or o ->> 'company_domain' <> 'regie-' || sfx || '.lu' or o -> 'workspaces' -> 0 ->> 'role' <> 'admin' then
      raise exception 'an account from before the sign-up reads wrong: %', o;
    end if;

    -- Search: name, address, number, company domain, workspace name, whatever the case.
    foreach q in array array['LEA lead', 'LEA@CABINET-' || sfx, '+' || left(lead_phone, 4) || ' ' || substr(lead_phone, 5, 4) || ' ' || substr(lead_phone, 9),
                             'Cabinet-' || upper(sfx) || '.LU', 'cabinet AUDIT ' || sfx] loop
      select count(*), count(*) filter (where (x ->> 'user_id')::uuid = lead_id) into n, m from gestion.staff_leads(q) x
       where (x ->> 'user_id')::uuid in (lead_id, lead2_id, legacy_id);
      if n <> 1 or m <> 1 then raise exception 'the search "%" finds % of the audit''s accounts, the expected one % times', q, n, m; end if;
    end loop;
    select count(*) into n from gestion.staff_leads('%') x;
    if n <> 0 then raise exception 'a percent sign in the search matched % accounts: it is read as a wildcard', n; end if;
    begin
      perform count(*) from gestion.staff_leads(null, 'won');
      raise exception 'ACCEPTED: a stage that does not exist as a filter';
    exception when invalid_parameter_value then null; end;
    raise notice 'list: order, paging, keys, values, search';

    -- ----------------------------------------------------------------------
    -- 4. One account: the same object and its notes; the read is logged.
    -- ----------------------------------------------------------------------
    o := gestion.staff_lead(lead_id);
    select array_agg(k) into keys from jsonb_object_keys(o) k;
    if not (keys @> (lead_keys || 'notes_list'::text) and keys <@ (lead_keys || 'notes_list'::text)) or o -> 'notes_list' <> '[]'::jsonb
       or o - 'notes_list' <> list -> 1 then
      raise exception 'one account does not read as the list''s object plus its notes: %', o;
    end if;
    foreach who in array array[gen_random_uuid(), stranger_id, tenant_id, null::uuid] loop
      begin
        perform gestion.staff_lead(who);
        raise exception 'ACCEPTED: reading an account the team does not see (%)', who;
      exception when no_data_found then null; end;
    end loop;

    -- ----------------------------------------------------------------------
    -- 5. support: notes, yes; stage and person in charge, no.
    -- ----------------------------------------------------------------------
    begin
      perform gestion.staff_set_lead(lead_id, 'contacted', null);
      raise exception 'ACCEPTED: support set a stage';
    exception when insufficient_privilege then
      if sqlerrm not like 'gestion: reserved%' then raise; end if;
    end;
    note := gestion.staff_add_note(lead_id, E' \n\t Called on Monday, calls back.  \n');
    select array_agg(k) into keys from jsonb_object_keys(note) k;
    if not (keys @> array['id', 'body', 'author_id', 'author_name', 'created_at']) or note ->> 'body' <> 'Called on Monday, calls back.'
       or (note ->> 'author_id')::uuid <> support_id or note ->> 'author_name' <> 'Sam Support' then
      raise exception 'the note comes back as %', note;
    end if;
    perform gestion.staff_add_note(lead_id, repeat('x', 4000));
    foreach q in array array['', E' \n ', repeat('x', 4001)] loop
      begin
        perform gestion.staff_add_note(lead_id, q);
        raise exception 'ACCEPTED: a note of % characters', char_length(q);
      exception when invalid_parameter_value then null; end;
    end loop;
    begin
      perform gestion.staff_add_note(lead_id, null);
      raise exception 'ACCEPTED: a note without a body';
    exception when invalid_parameter_value then null; end;
    foreach who in array array[gen_random_uuid(), stranger_id, tenant_id, null::uuid] loop
      begin
        perform gestion.staff_add_note(who, 'x');
        raise exception 'ACCEPTED: a note on an account the team does not see (%)', who;
      exception when no_data_found then null; end;
    end loop;
    o := gestion.staff_lead(lead_id);
    if o -> 'notes' <> '2'::jsonb or jsonb_array_length(o -> 'notes_list') <> 2
       or not (o -> 'notes_list') @> jsonb_build_array(note - 'user_id') then
      raise exception 'the notes do not read back: %', o -> 'notes_list';
    end if;
    raise notice 'support: reads, writes notes, sets nothing';

    -- ----------------------------------------------------------------------
    -- 6. sales: stage and person in charge.
    -- ----------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', sales_id, 'role', 'authenticated')::text, true);
    o := gestion.staff_set_lead(lead_id, 'contacted', sales_id);
    select array_agg(k) into keys from jsonb_object_keys(o) k;
    if not (keys @> lead_keys and keys <@ lead_keys) or o ->> 'stage' <> 'contacted' or (o ->> 'owner_id')::uuid <> sales_id
       or o ->> 'owner_name' <> 'Sacha Sales' or o -> 'notes' <> '2'::jsonb then
      raise exception 'sales set a stage and a person in charge, the account reads %', o;
    end if;
    select count(*), count(*) filter (where (x ->> 'user_id')::uuid = lead_id) into n, m from gestion.staff_leads(sfx, 'contacted') x;
    if n <> 1 or m <> 1 then raise exception 'the stage filter keeps % accounts of the audit', n; end if;
    select count(*) into n from gestion.staff_leads(sfx, 'new') x where (x ->> 'user_id')::uuid = lead_id;
    if n <> 0 then raise exception 'the stage filter still lists a contacted account as new'; end if;
    -- The person in charge is a member of the team, or nobody.
    foreach who in array array[outsider_id, lead_id, gen_random_uuid()] loop
      begin
        perform gestion.staff_set_lead(lead_id, 'qualified', who);
        raise exception 'ACCEPTED: a person in charge who is not of the team (%)', who;
      exception when invalid_parameter_value then null; end;
    end loop;
    foreach q in array array['won', '', 'NEW'] loop
      begin
        perform gestion.staff_set_lead(lead_id, q, sales_id);
        raise exception 'ACCEPTED: the stage "%"', q;
      exception when invalid_parameter_value then null; end;
    end loop;
    foreach who in array array[gen_random_uuid(), stranger_id, tenant_id, null::uuid] loop
      begin
        perform gestion.staff_set_lead(who, 'contacted', null);
        raise exception 'ACCEPTED: a stage on an account the team does not see (%)', who;
      exception when no_data_found then null; end;
    end loop;
    o := gestion.staff_lead(lead_id);
    if o ->> 'stage' <> 'contacted' or (o ->> 'owner_id')::uuid <> sales_id then raise exception 'a refused change was kept: %', o; end if;
    -- No stage given keeps the stage; nobody given leaves the account without a person in charge.
    o := gestion.staff_set_lead(lead_id, null, null);
    if o ->> 'stage' <> 'contacted' or o -> 'owner_id' <> 'null'::jsonb or o -> 'owner_name' <> 'null'::jsonb then
      raise exception 'clearing the person in charge reads %', o;
    end if;
    o := gestion.staff_set_lead(legacy_id, null, support_id);
    if o ->> 'stage' <> 'new' or (o ->> 'owner_id')::uuid <> support_id then raise exception 'a first change without a stage reads %', o; end if;
    raise notice 'sales: sets stage and person in charge, refused values keep their codes';

    -- ----------------------------------------------------------------------
    -- 7. The team: everyone reads it, the addresses are the owners' to see,
    --    only an owner changes it, and the last owner stays.
    -- ----------------------------------------------------------------------
    select jsonb_agg(x order by ord) into list from gestion.staff_team() with ordinality as l(x, ord);
    select array_agg(k) into keys from jsonb_object_keys(list -> 0) k;
    if jsonb_array_length(list) <> 3 or not (keys @> array['user_id', 'name', 'email', 'role', 'created_at'] and keys <@ array['user_id', 'name', 'email', 'role', 'created_at'])
       or list -> 0 ->> 'role' <> 'owner' or list -> 0 ->> 'name' <> 'Odile Owner' or list -> 1 ->> 'role' <> 'sales' or list -> 2 ->> 'role' <> 'support'
       or exists (select 1 from jsonb_array_elements(list) e where e -> 'email' <> 'null'::jsonb) then
      raise exception 'the team as sales reads it: %', list;
    end if;
    foreach who in array array[sales_id, support_id] loop
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      foreach q in array array['support', null] loop
        begin
          perform gestion.staff_set_member('outsider-' || sfx || '@team-' || sfx || '.invalid', q);
          raise exception 'ACCEPTED: % changed the team', gestion.staff_role();
        exception when insufficient_privilege then
          if sqlerrm not like 'gestion: reserved%' then raise; end if;
        end;
      end loop;
    end loop;

    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    select jsonb_agg(x) into list from gestion.staff_team() x;
    if (select count(*) from jsonb_array_elements(list) e where e ->> 'email' like '%-' || sfx || '@team-' || sfx || '.invalid') <> 3 then
      raise exception 'the team as an owner reads it: %', list;
    end if;
    if list::text like '%' || secret || '%' then raise exception 'the team carries a column of the account system it should not'; end if;
    -- An owner may do what sales does.
    o := gestion.staff_set_lead(lead_id, 'qualified', owner_id);
    if o ->> 'stage' <> 'qualified' or o ->> 'owner_name' <> 'Odile Owner' then raise exception 'an owner set a stage, the account reads %', o; end if;

    o := gestion.staff_set_member('  OUTSIDER-' || upper(sfx) || '@Team-' || sfx || '.invalid ', 'support');
    if (o ->> 'user_id')::uuid <> outsider_id or o ->> 'role' <> 'support' or o ->> 'name' <> 'Olive Outside' then raise exception 'adding a member answers %', o; end if;
    o := gestion.staff_set_member('outsider-' || sfx || '@team-' || sfx || '.invalid', 'sales');
    if o ->> 'role' <> 'sales' then raise exception 'changing a member answers %', o; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', outsider_id, 'role', 'authenticated')::text, true);
    if gestion.staff_role() is distinct from 'sales' then raise exception 'a new member reads its role as %', gestion.staff_role(); end if;
    perform gestion.staff_add_note(lead2_id, 'First note of a new member.');
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    o := gestion.staff_set_member('outsider-' || sfx || '@team-' || sfx || '.invalid', null);
    if o -> 'role' <> 'null'::jsonb then raise exception 'removing a member answers %', o; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', outsider_id, 'role', 'authenticated')::text, true);
    if gestion.staff_role() is not null then raise exception 'a removed member still has a role'; end if;
    begin
      perform count(*) from gestion.staff_leads();
      raise exception 'ACCEPTED: a removed member listed the accounts';
    exception when insufficient_privilege then
      if sqlerrm not like 'gestion: reserved%' then raise; end if;
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    -- Unknown, unconfirmed or empty addresses name no account; a role outside the three is refused.
    foreach q in array array['nobody-' || sfx || '@team-' || sfx || '.invalid', 'sam.' || sfx || '@gmail.com', '', null] loop
      begin
        perform gestion.staff_set_member(q, 'support');
        raise exception 'ACCEPTED: a member by the address "%"', q;
      exception when no_data_found then null; end;
    end loop;
    foreach q in array array['admin', '', 'OWNER'] loop
      begin
        perform gestion.staff_set_member('outsider-' || sfx || '@team-' || sfx || '.invalid', q);
        raise exception 'ACCEPTED: the role "%"', q;
      exception when invalid_parameter_value then null; end;
    end loop;
    -- The last owner is neither removed nor given another role.
    foreach q in array array[null, 'sales', 'support'] loop
      begin
        perform gestion.staff_set_member('owner-' || sfx || '@team-' || sfx || '.invalid', q);
        raise exception 'ACCEPTED: the last owner became %', coalesce(q, 'nobody');
      exception when insufficient_privilege then
        if sqlerrm not like 'gestion: the last owner%' then raise; end if;
      end;
    end loop;
    perform gestion.staff_set_member('owner-' || sfx || '@team-' || sfx || '.invalid', 'owner');
    -- With a second owner, the first may step down, and then manages nothing.
    perform gestion.staff_set_member('sales-' || sfx || '@team-' || sfx || '.invalid', 'owner');
    o := gestion.staff_set_member('owner-' || sfx || '@team-' || sfx || '.invalid', 'support');
    if o ->> 'role' <> 'support' or gestion.staff_role() is distinct from 'support' then raise exception 'an owner stepping down answers %', o; end if;
    begin
      perform gestion.staff_set_member('support-' || sfx || '@team-' || sfx || '.invalid', null);
      raise exception 'ACCEPTED: a former owner changed the team';
    exception when insufficient_privilege then
      if sqlerrm not like 'gestion: reserved%' then raise; end if;
    end;
    perform set_config('request.jwt.claims', json_build_object('sub', sales_id, 'role', 'authenticated')::text, true);
    begin
      perform gestion.staff_set_member('sales-' || sfx || '@team-' || sfx || '.invalid', null);
      raise exception 'ACCEPTED: the last owner left';
    exception when insufficient_privilege then
      if sqlerrm not like 'gestion: the last owner%' then raise; end if;
    end;
    raise notice 'team: read by all, addresses for owners, changed by owners only, the last owner stays';

    -- ----------------------------------------------------------------------
    -- 8. The tables answer no client: not the team, not an outsider. First
    --    as they stand (no grant), then with a grant handed back, where the
    --    policy alone must still refuse. Every table holds rows by now.
    -- ----------------------------------------------------------------------
    reset role;
    foreach t in array tables loop
      execute format('select count(*) from gestion.%I', t) into n;
      if n = 0 then raise exception 'gestion.% is empty: the checks above wrote nothing there', t; end if;
    end loop;
    for pass in 1..2 loop
      if pass = 2 then
        foreach t in array tables loop
          execute format('grant select, insert, update, delete on gestion.%I to authenticated', t);
        end loop;
      end if;
      foreach who in array array[sales_id, owner_id, support_id, outsider_id] loop
        perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
        set local role authenticated;
        foreach t in array tables loop
          begin
            execute format('select count(*) from gestion.%I', t) into n;
            if pass = 1 then raise exception 'gestion.% answered a direct read without a grant', t; end if;
            if n <> 0 then raise exception 'gestion.% showed % rows to a direct read', t, n; end if;
            execute format('delete from gestion.%I', t);
            get diagnostics n = row_count;
            if n <> 0 then raise exception 'gestion.% let a client delete % rows', t, n; end if;
          exception when insufficient_privilege then
            if pass = 2 then raise; end if;
          end;
        end loop;
        begin
          insert into gestion.staff_members (user_id, role) values (outsider_id, 'owner');
          raise exception 'ACCEPTED: a direct insert into the team';
        exception when insufficient_privilege then null; end;
        begin
          insert into gestion.lead_notes (user_id, author_id, body) values (lead_id, who, 'direct');
          raise exception 'ACCEPTED: a direct insert of a note';
        exception when insufficient_privilege then null; end;
        reset role;
      end loop;
    end loop;
    raise notice 'tables: closed to direct reads and writes, with or without a grant';

    -- ----------------------------------------------------------------------
    -- 9. The log: one line per read of an account and per write, none for
    --    the list, the team or a refused call.
    -- ----------------------------------------------------------------------
    for r in
      select * from (values
        (support_id, 'read', 2, lead_id), (support_id, 'note', 2, lead_id),
        (sales_id, 'set', 2, lead_id), (sales_id, 'read', 1, lead_id), (sales_id, 'set', 1, legacy_id),
        (owner_id, 'set', 1, lead_id), (outsider_id, 'note', 1, lead2_id),
        (owner_id, 'team', 3, outsider_id), (owner_id, 'team', 2, owner_id), (owner_id, 'team', 1, sales_id)
      ) as e(staff, action, expected, about)
    loop
      select count(*) into n from gestion.staff_access_log l where l.staff_id = r.staff and l.action = r.action and l.lead_id = r.about;
      if n <> r.expected then raise exception 'the log holds % lines "%" by % about %, expected %', n, r.action, r.staff, r.about, r.expected; end if;
    end loop;
    select count(*) into n from gestion.staff_access_log;
    if n <> 16 then raise exception 'the log holds % lines, expected 16', n; end if;
    if exists (select 1 from gestion.staff_access_log l where l.at is null) then raise exception 'a line of the log has no time'; end if;
    select updated_by into who from gestion.lead_status where user_id = lead_id;
    if who is distinct from owner_id then raise exception 'the stage does not keep who set it last'; end if;
    raise notice 'log: 16 lines for 16 reads and writes';

    -- ----------------------------------------------------------------------
    -- 10. The page size stays between 1 and 200, on a few hundred accounts.
    -- ----------------------------------------------------------------------
    insert into auth.users (id, aud, role, raw_user_meta_data, created_at, updated_at)
      select gen_random_uuid(), 'authenticated', 'authenticated', '{"morada_signup":{"stage":"role"}}', now() + interval '4 days', now()
        from generate_series(1, 230);
    perform set_config('request.jwt.claims', json_build_object('sub', sales_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from gestion.staff_leads();
    if n <> 100 then raise exception 'the default page holds % accounts, expected 100', n; end if;
    select count(*) into n from gestion.staff_leads(null, null, 100000, 0);
    if n <> 200 then raise exception 'a page of 100000 holds % accounts, expected 200', n; end if;
    select count(*) into n from gestion.staff_leads(null, null, 0, 0);
    select count(*) into m from gestion.staff_leads(null, null, null, -5);
    if n <> 1 or m <> 100 then raise exception 'a page of 0 holds % accounts and a page without a size %, expected 1 and 100', n, m; end if;
    reset role;
    raise notice 'paging: 100 by default, never under 1 nor over 200';

    raise exception 'staff_audit_undo';
  exception when others then
    if sqlerrm <> 'staff_audit_undo' then raise; end if;
  end;

  -- 11. Nothing was left behind, and the grant handed back for check 8 is gone.
  if current_user in ('authenticated', 'anon') then raise exception 'the audit ended as %', current_user; end if;
  if exists (select 1 from auth.users where id in (owner_id, sales_id, support_id, outsider_id, lead_id, lead2_id, legacy_id, stranger_id, tenant_id))
     or exists (select 1 from public.agencies where id in (agency_a, agency_b))
     or exists (select 1 from gestion.staff_members) or exists (select 1 from gestion.lead_notes where user_id in (lead_id, lead2_id))
     or exists (select 1 from gestion.staff_access_log where staff_id in (owner_id, sales_id, support_id, outsider_id)) then
    raise exception 'the audit left its fixtures behind';
  end if;
  foreach t in array tables loop
    if has_table_privilege('authenticated', 'gestion.' || t, 'SELECT') then raise exception 'the audit left a grant on gestion.%', t; end if;
  end loop;

  raise notice 'staff audit: outsiders and anon refused, roles kept to their part, codes as agreed, tables closed, every read and write logged%',
    case when consents then ', marketing choice read' else ' (gestion.marketing_consents absent: the marketing choice reads false)' end;
end $$;

\echo STAFF AUDIT PASSED
