-- Phase 7: what each plan includes, enforced here so no client can get around it, plus subscriptions,
-- Slack deadline alerts and report branding.
--
-- Plans change only through apply_subscription (the payment provider's signed webhook) or by hand in SQL.
-- The web server has no service-role key: server-to-server functions check a shared secret whose SHA-256
-- is in private.service_secrets.

-- ---------------------------------------------------------------- limits (config, not code)
create table public.plan_limits (
  plan text primary key check (plan in ('free', 'pro', 'agency', 'enterprise')),
  label text not null,
  apps int check (apps > 0),       -- null = unlimited
  members int check (members > 0), -- null = unlimited
  store_comparison boolean not null,
  client_reports boolean not null,
  slack_alerts boolean not null
);
insert into public.plan_limits (plan, label, apps, members, store_comparison, client_reports, slack_alerts) values
  ('free', 'Free', 1, 1, false, false, false),
  ('pro', 'Pro', 5, 3, true, false, false),
  ('agency', 'Agency', 30, null, true, true, true),
  ('enterprise', 'Enterprise', null, null, true, true, true);
alter table public.plan_limits enable row level security;
revoke all on public.plan_limits from anon, authenticated;
grant select on public.plan_limits to anon, authenticated;
create policy "anyone reads plan limits" on public.plan_limits for select to anon, authenticated using (true);

-- Paid access ends here unless renewed. Null: no end (Free, or a plan granted by hand).
alter table public.organizations add column plan_expires_at timestamptz;

-- The plan that counts right now: a paid plan that ran out is Free, even if a webhook never arrived.
create function private.org_plan(p_org uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case when o.plan_expires_at is not null and o.plan_expires_at < now() then 'free' else o.plan end
  from public.organizations o where o.id = p_org;
$$;
revoke all on function private.org_plan(uuid) from public;

create function private.limits(p_org uuid) returns public.plan_limits
language sql stable security definer set search_path = ''
as $$ select l from public.plan_limits l where l.plan = private.org_plan(p_org); $$;
revoke all on function private.limits(uuid) from public;
grant execute on function private.org_plan(uuid), private.limits(uuid) to authenticated; -- used in policies

-- ---------------------------------------------------------------- enforcement (SQLSTATE OKLIM)
create function private.enforce_app_limit() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  l public.plan_limits := private.limits(new.org_id);
  n int;
begin
  if l.apps is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('apps:' || new.org_id::text, 0)); -- two uploads at once can't both take the last slot
  select count(*) into n from public.apps a where a.org_id = new.org_id;
  if n >= l.apps and not exists (
    select 1 from public.apps a where a.org_id = new.org_id and a.platform = new.platform and a.bundle_id = new.bundle_id
  ) then
    raise exception 'The % plan includes % app%. Upgrade to add more.', l.label, l.apps, case when l.apps = 1 then '' else 's' end using errcode = 'OKLIM';
  end if;
  return new;
end;
$$;
create trigger apps_plan_limit before insert on public.apps for each row execute function private.enforce_app_limit();

-- After a downgrade nothing is deleted, but only the oldest apps within the plan accept new scans.
create function private.enforce_scan_limit() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  l public.plan_limits := private.limits(new.org_id);
begin
  if l.apps is not null and new.app_id not in (
    select a.id from public.apps a where a.org_id = new.org_id order by a.created_at, a.id limit l.apps
  ) then
    raise exception 'The % plan includes % app%, and this app is over that limit. Upgrade, or remove an app you no longer need.', l.label, l.apps, case when l.apps = 1 then '' else 's' end using errcode = 'OKLIM';
  end if;
  return new;
end;
$$;
create trigger scans_plan_limit before insert on public.scans for each row execute function private.enforce_scan_limit();

create function private.enforce_member_limit() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  l public.plan_limits := private.limits(new.org_id);
  n int;
begin
  if l.members is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('members:' || new.org_id::text, 0));
  select count(*) into n from public.members m where m.org_id = new.org_id;
  if n >= l.members and not exists (select 1 from public.members m where m.org_id = new.org_id and m.user_id = new.user_id) then
    raise exception 'The % plan includes % team member%. Upgrade to add more.', l.label, l.members, case when l.members = 1 then '' else 's' end using errcode = 'OKLIM';
  end if;
  return new;
end;
$$;
create trigger members_plan_limit before insert on public.members for each row execute function private.enforce_member_limit();

create function private.enforce_store_comparison() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.limits(new.org_id)).store_comparison then
    raise exception 'Comparing builds with your store declarations is part of Pro and Agency.' using errcode = 'OKLIM';
  end if;
  return new;
end;
$$;
create trigger store_declarations_plan before insert on public.store_declarations for each row execute function private.enforce_store_comparison();
-- Declarations stay stored after a downgrade, but the comparison is hidden until the plan includes it again.
drop policy "members read declarations" on public.store_declarations;
create policy "members read declarations" on public.store_declarations
  for select to authenticated using (private.has_org_role(org_id) and (private.limits(org_id)).store_comparison);
create trigger store_connections_plan before insert or update of updated_at on public.store_connections for each row
  when (new.status = 'connected') execute function private.enforce_store_comparison();

-- Free organizations per person, so limits can't be multiplied by creating more of them.
create function private.enforce_free_orgs() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.created_by is not null and (
    select count(*) from public.organizations o where o.created_by = new.created_by and private.org_plan(o.id) = 'free'
  ) >= 2 then
    raise exception 'You already have 2 organizations on the Free plan. Upgrade one to create another.' using errcode = 'OKLIM';
  end if;
  return new;
end;
$$;
create trigger organizations_free_limit before insert on public.organizations for each row execute function private.enforce_free_orgs();

-- AI limits follow the effective plan (an expired plan gets the Free limit).
create or replace function public.ai_quota(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_plan text;
  v_limit int;
  v_used int;
begin
  if not private.has_org_role(p_org) then
    raise exception 'You are not a member of this organization' using errcode = '42501';
  end if;
  v_plan := private.org_plan(p_org);
  select l.monthly_limit into v_limit from public.ai_plan_limits l where l.plan = v_plan;
  select count(*) into v_used from public.ai_usage u
  where u.org_id = p_org and not u.cached and u.created_at >= date_trunc('month', now());
  return jsonb_build_object('plan', v_plan, 'limit', v_limit, 'used', v_used,
    'remaining', case when v_limit is null then null else greatest(v_limit - v_used, 0) end);
end;
$$;

-- ---------------------------------------------------------------- server-to-server secret
create table private.service_secrets (
  name text primary key,
  secret_sha256 text not null check (secret_sha256 ~ '^[0-9a-f]{64}$')
);
revoke all on private.service_secrets from public, anon, authenticated;

create function private.check_service(p_secret text) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if char_length(coalesce(p_secret, '')) < 32 or not exists (
    select 1 from private.service_secrets s
    where s.name = 'server' and s.secret_sha256 = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex')
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.check_service(text) from public;

-- ---------------------------------------------------------------- subscriptions
create table public.subscriptions (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  provider text not null default 'polar',
  -- The owner who pays. Their payment-provider customer is tied to their account, and they manage the card.
  payer uuid references auth.users (id) on delete set null,
  subscription_id text not null unique check (char_length(subscription_id) between 1 and 100),
  plan text not null check (plan in ('pro', 'agency')),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  status text not null check (char_length(status) between 1 and 40),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  event_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
create policy "owners and admins read the subscription" on public.subscriptions
  for select to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

create table private.billing_events (event_id text primary key, received_at timestamptz not null default now());
revoke all on private.billing_events from public, anon, authenticated;

-- One subscription event from the payment provider (signature already checked by the web server).
-- Safe to repeat, and an older event never overwrites a newer one.
create function public.apply_subscription(
  p_secret text, p_event_id text, p_event_at timestamptz, p_org uuid, p_subscription text, p_payer uuid, p_plan text,
  p_interval text, p_status text, p_period_end timestamptz, p_cancel_at_period_end boolean
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  cur public.subscriptions%rowtype;
  v_access boolean := p_status in ('active', 'trialing', 'past_due');
  v_until timestamptz;
begin
  perform private.check_service(p_secret);
  perform 1 from public.organizations o where o.id = p_org for update;
  if not found then return 'unknown organization'; end if;
  insert into private.billing_events (event_id) values (p_event_id) on conflict do nothing;
  if not found then return 'duplicate'; end if;

  select * into cur from public.subscriptions s where s.org_id = p_org;
  if cur.org_id is not null then
    if cur.subscription_id = p_subscription and p_event_at < cur.event_at then return 'stale'; end if;
    -- An old, ended subscription must not switch off a newer one that is paid.
    if cur.subscription_id <> p_subscription and not v_access and cur.status in ('active', 'trialing', 'past_due') then return 'other subscription'; end if;
  end if;

  insert into public.subscriptions as s (org_id, subscription_id, payer, plan, billing_interval, status, current_period_end, cancel_at_period_end, event_at)
  values (p_org, p_subscription, (select u.id from auth.users u where u.id = p_payer), p_plan, p_interval, p_status, p_period_end, coalesce(p_cancel_at_period_end, false), p_event_at)
  on conflict (org_id) do update set subscription_id = excluded.subscription_id, payer = excluded.payer, plan = excluded.plan,
    billing_interval = excluded.billing_interval, status = excluded.status, current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end, event_at = excluded.event_at, updated_at = now();

  if v_access then
    -- A late renewal notice doesn't lock anyone out: 3 days past the period. A failed payment keeps access 7 days
    -- (a period renews before it is charged, so it can't be trusted while past_due).
    v_until := case
      when p_status = 'past_due' then case when cur.status = 'past_due' and cur.subscription_id = p_subscription
        then (select o.plan_expires_at from public.organizations o where o.id = p_org) else now() + interval '7 days' end
      when p_cancel_at_period_end then coalesce(p_period_end, now())
      else coalesce(p_period_end, now()) + interval '3 days' end;
    update public.organizations set plan = p_plan, plan_expires_at = v_until where id = p_org;
  else
    update public.organizations set plan = 'free', plan_expires_at = null where id = p_org;
  end if;
  return 'applied';
end;
$$;

-- Subscriptions whose period ended without a renewal notice, for the daily job to re-check with the provider.
create function public.subscriptions_to_check(p_secret text) returns table (org_id uuid, payer uuid)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.check_service(p_secret);
  return query select s.org_id, s.payer from public.subscriptions s
    where s.payer is not null and s.status in ('active', 'trialing', 'past_due') and s.current_period_end < now() limit 500;
end;
$$;

-- Deleting an organization must not leave a subscription charging in the background.
create function private.block_paid_delete() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.subscriptions s where s.org_id = old.id and not s.cancel_at_period_end and s.status in ('active', 'trialing', 'past_due')) then
    raise exception 'Cancel the subscription before deleting this organization.' using errcode = 'OKLIM';
  end if;
  return old;
end;
$$;
create trigger organizations_paid_delete before delete on public.organizations for each row execute function private.block_paid_delete();

-- Plan, limits and usage in one call, for the dashboard.
create function public.org_entitlements(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_plan text;
  v_l public.plan_limits;
  v_sub public.subscriptions%rowtype;
begin
  if not private.has_org_role(p_org) then
    raise exception 'You are not a member of this organization' using errcode = '42501';
  end if;
  v_plan := private.org_plan(p_org);
  select * into v_l from public.plan_limits where plan = v_plan;
  select * into v_sub from public.subscriptions where org_id = p_org;
  return jsonb_build_object(
    'plan', v_plan, 'label', v_l.label,
    'apps', jsonb_build_object('limit', v_l.apps, 'used', (select count(*) from public.apps a where a.org_id = p_org)),
    'members', jsonb_build_object('limit', v_l.members, 'used', (select count(*) from public.members m where m.org_id = p_org)),
    'storeComparison', v_l.store_comparison, 'clientReports', v_l.client_reports, 'slackAlerts', v_l.slack_alerts,
    'expiresAt', (select o.plan_expires_at from public.organizations o where o.id = p_org),
    'subscription', case when v_sub.org_id is null then null else jsonb_build_object(
      'id', v_sub.subscription_id, 'mine', v_sub.payer is not distinct from auth.uid(), 'plan', v_sub.plan, 'interval', v_sub.billing_interval, 'status', v_sub.status,
      'periodEnd', v_sub.current_period_end, 'cancelAtPeriodEnd', v_sub.cancel_at_period_end) end
  );
end;
$$;

-- ---------------------------------------------------------------- Slack deadline alerts
create table public.org_alerts (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  hint text not null check (char_length(hint) <= 60),
  last_sent_at timestamptz,
  last_error text check (char_length(last_error) <= 300),
  updated_at timestamptz not null default now()
);
create table private.org_alert_secrets (
  org_id uuid primary key references public.org_alerts (org_id) on delete cascade,
  ciphertext text not null check (ciphertext ~ '^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$' and char_length(ciphertext) <= 2000)
);
create table private.alert_log (
  org_id uuid not null references public.organizations (id) on delete cascade,
  key text not null check (char_length(key) <= 200),
  sent_at timestamptz not null default now(),
  primary key (org_id, key)
);
revoke all on private.org_alert_secrets, private.alert_log from public, anon, authenticated;
alter table public.org_alerts enable row level security;
revoke all on public.org_alerts from anon, authenticated;
grant select, delete on public.org_alerts to authenticated;
create policy "members see alerts" on public.org_alerts for select to authenticated using (private.has_org_role(org_id));
create policy "owners and admins remove alerts" on public.org_alerts for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

create function public.save_slack_alerts(p_org uuid, p_hint text, p_ciphertext text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.has_org_role(p_org, '{owner,admin}') then
    raise exception 'Only owners and admins can set up alerts' using errcode = '42501';
  end if;
  if not (private.limits(p_org)).slack_alerts then
    raise exception 'Slack deadline alerts are part of the Agency plan.' using errcode = 'OKLIM';
  end if;
  insert into public.org_alerts (org_id, hint) values (p_org, p_hint)
  on conflict (org_id) do update set hint = excluded.hint, last_error = null, updated_at = now();
  insert into private.org_alert_secrets (org_id, ciphertext) values (p_org, p_ciphertext)
  on conflict (org_id) do update set ciphertext = excluded.ciphertext;
end;
$$;

-- The daily job: Agency organizations with alerts on, and the deadlines in each app's latest scan.
create function public.alert_targets(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.check_service(p_secret);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'orgId', o.id, 'org', o.name, 'slug', o.slug, 'ciphertext', s.ciphertext,
      'sent', (select coalesce(jsonb_agg(l.key), '[]') from private.alert_log l where l.org_id = o.id),
      'apps', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'platform', a.platform, 'deadlines', x.deadlines)), '[]')
        from public.apps a
        join lateral (
          select sc.report -> 'deadlines' as deadlines from public.scans sc where sc.app_id = a.id order by sc.created_at desc limit 1
        ) x on jsonb_typeof(x.deadlines) = 'array'
        where a.org_id = o.id)
    ))
    from public.org_alerts al
    join private.org_alert_secrets s on s.org_id = al.org_id
    join public.organizations o on o.id = al.org_id
    where (private.limits(o.id)).slack_alerts
  ), '[]');
end;
$$;

create function public.record_alert(p_secret text, p_org uuid, p_keys text[], p_error text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.check_service(p_secret);
  if p_error is null then
    insert into private.alert_log (org_id, key) select p_org, left(k, 200) from unnest(p_keys) k on conflict do nothing;
    update public.org_alerts set last_sent_at = now(), last_error = null where org_id = p_org;
  else
    update public.org_alerts set last_error = left(p_error, 300) where org_id = p_org;
  end if;
end;
$$;

-- ---------------------------------------------------------------- white-label client reports
create table public.org_branding (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  accent text not null default '#15171a' check (accent ~ '^#[0-9a-f]{6}$'),
  contact text check (char_length(contact) <= 120),
  -- PNG, JPEG or WebP only (an SVG can carry scripts), about 200 KB at most.
  logo text check (logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$' and char_length(logo) <= 280000),
  updated_at timestamptz not null default now()
);
alter table public.org_branding enable row level security;
revoke all on public.org_branding from anon, authenticated;
grant select, delete on public.org_branding to authenticated;
create policy "members read branding" on public.org_branding for select to authenticated using (private.has_org_role(org_id));
create policy "owners and admins remove branding" on public.org_branding for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

create function public.save_branding(p_org uuid, p_name text, p_accent text, p_contact text, p_logo text, p_keep_logo boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.has_org_role(p_org, '{owner,admin}') then
    raise exception 'Only owners and admins can change report branding' using errcode = '42501';
  end if;
  if not (private.limits(p_org)).client_reports then
    raise exception 'Client reports are part of the Agency plan.' using errcode = 'OKLIM';
  end if;
  insert into public.org_branding as b (org_id, display_name, accent, contact, logo)
  values (p_org, btrim(p_name), lower(p_accent), nullif(btrim(p_contact), ''), p_logo)
  on conflict (org_id) do update set display_name = excluded.display_name, accent = excluded.accent, contact = excluded.contact,
    logo = case when p_keep_logo then b.logo else excluded.logo end, updated_at = now();
end;
$$;

-- ---------------------------------------------------------------- grants
revoke all on function public.apply_subscription(text, text, timestamptz, uuid, text, uuid, text, text, text, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.subscriptions_to_check(text) from public, anon, authenticated;
grant execute on function public.subscriptions_to_check(text) to anon;
revoke all on function public.org_entitlements(uuid) from public, anon, authenticated;
revoke all on function public.save_slack_alerts(uuid, text, text) from public, anon, authenticated;
revoke all on function public.alert_targets(text) from public, anon, authenticated;
revoke all on function public.record_alert(text, uuid, text[], text) from public, anon, authenticated;
revoke all on function public.save_branding(uuid, text, text, text, text, boolean) from public, anon, authenticated;
-- The web server calls these without a user session; the shared secret is the credential.
grant execute on function public.apply_subscription(text, text, timestamptz, uuid, text, uuid, text, text, text, timestamptz, boolean) to anon;
grant execute on function public.alert_targets(text) to anon;
grant execute on function public.record_alert(text, uuid, text[], text) to anon;
grant execute on function public.org_entitlements(uuid) to authenticated;
grant execute on function public.save_slack_alerts(uuid, text, text) to authenticated;
grant execute on function public.save_branding(uuid, text, text, text, text, boolean) to authenticated;
revoke all on function private.enforce_app_limit(), private.enforce_scan_limit(), private.enforce_member_limit(),
  private.enforce_store_comparison(), private.enforce_free_orgs(), private.block_paid_delete() from public;
