-- ShipCheck Phase 4: AI explanations, rejection parsing, reply drafts.
-- AI never decides pass/fail; these tables only hold explanations, parsed rejections and usage.

-- ---------------------------------------------------------------- per-plan monthly limits (config, not code)
create table public.ai_plan_limits (
  plan text primary key check (plan in ('free', 'pro', 'agency', 'enterprise')),
  -- null = unlimited
  monthly_limit int check (monthly_limit is null or monthly_limit >= 0)
);
insert into public.ai_plan_limits (plan, monthly_limit) values
  ('free', 10), ('pro', 200), ('agency', 1000), ('enterprise', null);
alter table public.ai_plan_limits enable row level security;
revoke all on public.ai_plan_limits from anon, authenticated;
grant select on public.ai_plan_limits to authenticated;
create policy "anyone signed in reads plan limits" on public.ai_plan_limits for select to authenticated using (true);

-- ---------------------------------------------------------------- usage log (one row per AI request, cached or not)
create table public.ai_usage (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('explain', 'parse', 'reply')),
  cached boolean not null,
  provider text,
  model text,
  input_tokens int not null default 0 check (input_tokens >= 0),
  output_tokens int not null default 0 check (output_tokens >= 0),
  created_at timestamptz not null default now()
);
create index ai_usage_org_month_idx on public.ai_usage (org_id, created_at desc);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;
create policy "members read their org's AI usage" on public.ai_usage
  for select to authenticated using (private.has_org_role(org_id));

-- ---------------------------------------------------------------- answer cache, scoped per organization
-- Keyed by a hash the server computes (org + kind + rule + finding content + prompt version + model),
-- so one org can never read or seed another org's cached answers.
create table public.ai_cache (
  org_id uuid not null references public.organizations (id) on delete cascade,
  cache_key text not null check (cache_key ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('explain', 'parse', 'reply')),
  content jsonb not null,
  provider text,
  model text,
  created_at timestamptz not null default now(),
  primary key (org_id, cache_key)
);
alter table public.ai_cache enable row level security;
revoke all on public.ai_cache from anon, authenticated;
-- No policies: only the functions below read or write it.

-- ---------------------------------------------------------------- parsed rejections
create table public.rejections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  app_id uuid,
  platform text not null check (platform in ('ios', 'macos', 'android', 'unknown')),
  guidelines text[] not null default '{}',
  store_codes text[] not null default '{}',
  -- Paraphrased, with personal and company details removed. The raw email is never stored.
  summary text not null check (char_length(summary) <= 4000),
  root_cause text check (char_length(root_cause) <= 4000),
  triggered_by text check (char_length(triggered_by) <= 4000),
  fix text check (char_length(fix) <= 4000),
  -- Matched by code against the rule list, never chosen by the AI.
  linked_rule_ids text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  reply_draft text check (char_length(reply_draft) <= 8000),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  -- The linked app must belong to the same organization.
  foreign key (app_id, org_id) references public.apps (id, org_id) on delete set null (app_id)
);
create index rejections_org_created_idx on public.rejections (org_id, created_at desc);
alter table public.rejections enable row level security;
revoke all on public.rejections from anon, authenticated;
grant select, delete on public.rejections to authenticated;
grant insert (org_id, app_id, platform, guidelines, store_codes, summary, root_cause, triggered_by, fix, linked_rule_ids, created_by)
  on public.rejections to authenticated;
grant update (reply_draft, app_id) on public.rejections to authenticated;
create policy "members read rejections" on public.rejections
  for select to authenticated using (private.has_org_role(org_id));
create policy "members add rejections" on public.rejections
  for insert to authenticated
  with check (private.has_org_role(org_id) and created_by = (select auth.uid()));
create policy "members save reply drafts" on public.rejections
  for update to authenticated
  using (private.has_org_role(org_id)) with check (private.has_org_role(org_id));
create policy "owners and admins delete rejections" on public.rejections
  for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

-- ---------------------------------------------------------------- functions

-- This month's billable AI requests (cache hits don't count) and the plan's limit.
create function public.ai_quota(p_org uuid)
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
  select o.plan into v_plan from public.organizations o where o.id = p_org;
  select l.monthly_limit into v_limit from public.ai_plan_limits l where l.plan = v_plan;
  select count(*) into v_used from public.ai_usage u
  where u.org_id = p_org and not u.cached and u.created_at >= date_trunc('month', now());
  return jsonb_build_object('plan', v_plan, 'limit', v_limit, 'used', v_used,
    'remaining', case when v_limit is null then null else greatest(v_limit - v_used, 0) end);
end;
$$;

-- Return a cached answer (and log a free, cached use), or null.
create function public.ai_cache_lookup(p_org uuid, p_kind text, p_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_content jsonb;
begin
  if not private.has_org_role(p_org) then
    raise exception 'You are not a member of this organization' using errcode = '42501';
  end if;
  select c.content into v_content from public.ai_cache c
  where c.org_id = p_org and c.cache_key = p_key and c.kind = p_kind;
  if v_content is not null then
    insert into public.ai_usage (org_id, user_id, kind, cached) values (p_org, auth.uid(), p_kind, true);
  end if;
  return v_content;
end;
$$;

-- Check the monthly limit before calling the model. Raises SCLIM when it's used up.
create function public.ai_reserve(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_quota jsonb := public.ai_quota(p_org);
begin
  if (v_quota ->> 'limit') is not null and (v_quota ->> 'used')::int >= (v_quota ->> 'limit')::int then
    raise exception 'Monthly AI limit reached for the % plan (%/%)', v_quota ->> 'plan', v_quota ->> 'used', v_quota ->> 'limit'
      using errcode = 'SCLIM';
  end if;
  return v_quota;
end;
$$;

-- Store a fresh answer in the org's cache and log one billable use.
create function public.ai_record(
  p_org uuid, p_kind text, p_key text, p_content jsonb,
  p_provider text, p_model text, p_input_tokens int, p_output_tokens int
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_org_role(p_org) then
    raise exception 'You are not a member of this organization' using errcode = '42501';
  end if;
  insert into public.ai_cache (org_id, cache_key, kind, content, provider, model)
  values (p_org, p_key, p_kind, p_content, left(p_provider, 40), left(p_model, 80))
  on conflict (org_id, cache_key) do update set content = excluded.content, provider = excluded.provider,
    model = excluded.model, created_at = now();
  insert into public.ai_usage (org_id, user_id, kind, cached, provider, model, input_tokens, output_tokens)
  values (p_org, auth.uid(), p_kind, false, left(p_provider, 40), left(p_model, 80),
          greatest(coalesce(p_input_tokens, 0), 0), greatest(coalesce(p_output_tokens, 0), 0));
end;
$$;

revoke all on function public.ai_quota(uuid) from public, anon, authenticated;
revoke all on function public.ai_cache_lookup(uuid, text, text) from public, anon, authenticated;
revoke all on function public.ai_reserve(uuid) from public, anon, authenticated;
revoke all on function public.ai_record(uuid, text, text, jsonb, text, text, int, int) from public, anon, authenticated;
grant execute on function public.ai_quota(uuid) to authenticated;
grant execute on function public.ai_cache_lookup(uuid, text, text) to authenticated;
grant execute on function public.ai_reserve(uuid) to authenticated;
grant execute on function public.ai_record(uuid, text, text, jsonb, text, text, int, int) to authenticated;
