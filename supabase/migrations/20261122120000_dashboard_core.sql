-- ShipCheck Phase 3: organizations, members, apps, scans, findings, api_tokens.
-- Every table has Row Level Security: a user only sees rows of organizations they belong to.
-- Scans and findings are only written through the ingest functions below, never directly.

create schema if not exists private;
grant usage on schema private to anon, authenticated;

-- ---------------------------------------------------------------- types
create type public.member_role as enum ('owner', 'admin', 'member');
create type public.app_platform as enum ('ios', 'macos', 'android');
create type public.scan_source as enum ('cli', 'action', 'web');
create type public.finding_severity as enum ('blocker', 'warning', 'info');
create type public.finding_confidence as enum ('certain', 'likely');
create type public.scan_verdict as enum ('GREEN', 'YELLOW', 'RED');

-- ---------------------------------------------------------------- tables
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  plan text not null default 'free' check (plan in ('free', 'pro', 'agency', 'enterprise')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index members_user_id_idx on public.members (user_id);

create table public.apps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  platform public.app_platform not null,
  -- iOS bundle id or Android application id. Uploads are matched to an app by (platform, bundle_id).
  bundle_id text not null check (char_length(bundle_id) between 1 and 255),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (org_id, platform, bundle_id),
  unique (id, org_id)
);

create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- Only the SHA-256 of the token is stored. The token itself is shown once, at creation.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  token_prefix text not null check (char_length(token_prefix) between 4 and 16),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_tokens_org_id_idx on public.api_tokens (org_id);

create table public.scans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  app_id uuid not null,
  source public.scan_source not null,
  status text not null default 'complete' check (status in ('complete', 'failed')),
  commit_sha text check (commit_sha is null or commit_sha ~ '^[0-9a-fA-F]{7,64}$'),
  branch text check (char_length(branch) <= 255),
  repo text check (char_length(repo) <= 255),
  pr_number int,
  input_kind text,
  framework text,
  module text,
  app_version text,
  tool_version text,
  score int not null check (score between 0 and 100),
  verdict public.scan_verdict not null,
  blocker_count int not null default 0 check (blocker_count >= 0),
  warning_count int not null default 0 check (warning_count >= 0),
  info_count int not null default 0 check (info_count >= 0),
  not_audited text[] not null default '{}',
  report jsonb not null,
  token_id uuid references public.api_tokens (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  scanned_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (app_id, org_id) references public.apps (id, org_id) on delete cascade,
  unique (id, org_id)
);
create index scans_app_created_idx on public.scans (app_id, created_at desc);
create index scans_org_id_idx on public.scans (org_id);

create table public.findings (
  id bigint generated always as identity primary key,
  scan_id uuid not null,
  org_id uuid not null,
  rule_id text not null,
  severity public.finding_severity not null,
  confidence public.finding_confidence not null,
  message text not null,
  file text,
  line int,
  evidence jsonb not null default '[]',
  -- Snapshot of the rule at scan time, so old scans keep the wording they were judged by.
  title text,
  guideline text,
  fix text,
  source_url text,
  store_codes text[] not null default '{}',
  foreign key (scan_id, org_id) references public.scans (id, org_id) on delete cascade
);
create index findings_scan_id_idx on public.findings (scan_id);
create index findings_org_id_idx on public.findings (org_id);

-- ---------------------------------------------------------------- helpers
-- True when the signed-in user belongs to the org with one of the given roles.
-- SECURITY DEFINER so policies on members don't recurse into themselves.
create function private.has_org_role(p_org uuid, p_roles public.member_role[] default '{owner,admin,member}')
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role = any (p_roles)
  );
$$;
revoke all on function private.has_org_role(uuid, public.member_role[]) from public;
grant execute on function private.has_org_role(uuid, public.member_role[]) to authenticated;

-- An org must always keep at least one owner.
create function private.keep_one_owner() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Cascading delete of the whole organization: nothing to protect.
  if not exists (select 1 from public.organizations o where o.id = old.org_id) then
    return coalesce(new, old);
  end if;
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and not exists (
       select 1 from public.members m
       where m.org_id = old.org_id and m.role = 'owner' and m.user_id <> old.user_id
     ) then
    raise exception 'An organization needs at least one owner' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger members_keep_one_owner
  before update or delete on public.members
  for each row execute function private.keep_one_owner();

-- ---------------------------------------------------------------- row level security
alter table public.organizations enable row level security;
alter table public.members enable row level security;
alter table public.apps enable row level security;
alter table public.api_tokens enable row level security;
alter table public.scans enable row level security;
alter table public.findings enable row level security;

-- Signed-out visitors get nothing, even before policies are checked.
revoke all on public.organizations, public.members, public.apps, public.api_tokens, public.scans, public.findings from anon;
revoke all on public.organizations, public.members, public.apps, public.api_tokens, public.scans, public.findings from authenticated;
-- Column-level update grants: e.g. nobody can change an org's plan or move a row to another org.
grant select, delete on public.organizations to authenticated;
grant update (name, slug) on public.organizations to authenticated;
grant select, insert, delete on public.members to authenticated;
grant update (role) on public.members to authenticated;
grant select, insert, delete on public.apps to authenticated;
grant update (name) on public.apps to authenticated;
grant select, insert, delete on public.api_tokens to authenticated;
grant update (name, revoked_at) on public.api_tokens to authenticated;
grant select, delete on public.scans to authenticated;
grant select on public.findings to authenticated;

-- organizations (created only through create_organization)
create policy "members read their orgs" on public.organizations
  for select to authenticated using (private.has_org_role(id));
create policy "owners and admins rename orgs" on public.organizations
  for update to authenticated
  using (private.has_org_role(id, '{owner,admin}'))
  with check (private.has_org_role(id, '{owner,admin}'));
create policy "owners delete orgs" on public.organizations
  for delete to authenticated using (private.has_org_role(id, '{owner}'));

-- members: owners manage everyone; admins manage non-owners; anyone may leave.
create policy "members see their org's members" on public.members
  for select to authenticated using (private.has_org_role(org_id));
create policy "owners and admins add members" on public.members
  for insert to authenticated
  with check (
    private.has_org_role(org_id, '{owner,admin}')
    and (role <> 'owner' or private.has_org_role(org_id, '{owner}'))
  );
create policy "owners and admins change roles" on public.members
  for update to authenticated
  using (
    private.has_org_role(org_id, '{owner,admin}')
    and (role <> 'owner' or private.has_org_role(org_id, '{owner}'))
  )
  with check (
    private.has_org_role(org_id, '{owner,admin}')
    and (role <> 'owner' or private.has_org_role(org_id, '{owner}'))
  );
create policy "owners and admins remove members, anyone can leave" on public.members
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    or (
      private.has_org_role(org_id, '{owner,admin}')
      and (role <> 'owner' or private.has_org_role(org_id, '{owner}'))
    )
  );

-- apps: any member can add and rename; owners and admins delete.
create policy "members read apps" on public.apps
  for select to authenticated using (private.has_org_role(org_id));
create policy "members add apps" on public.apps
  for insert to authenticated with check (private.has_org_role(org_id));
create policy "members edit apps" on public.apps
  for update to authenticated
  using (private.has_org_role(org_id)) with check (private.has_org_role(org_id));
create policy "owners and admins delete apps" on public.apps
  for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

-- api_tokens: only owners and admins see or manage them.
create policy "owners and admins read tokens" on public.api_tokens
  for select to authenticated using (private.has_org_role(org_id, '{owner,admin}'));
create policy "owners and admins create tokens" on public.api_tokens
  for insert to authenticated
  with check (private.has_org_role(org_id, '{owner,admin}') and created_by = (select auth.uid()));
create policy "owners and admins revoke tokens" on public.api_tokens
  for update to authenticated
  using (private.has_org_role(org_id, '{owner,admin}'))
  with check (private.has_org_role(org_id, '{owner,admin}'));
create policy "owners and admins delete tokens" on public.api_tokens
  for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

-- scans + findings: read by members; written only by the ingest functions.
create policy "members read scans" on public.scans
  for select to authenticated using (private.has_org_role(org_id));
create policy "owners and admins delete scans" on public.scans
  for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));
create policy "members read findings" on public.findings
  for select to authenticated using (private.has_org_role(org_id));

-- ---------------------------------------------------------------- functions (RPC)

-- Create an org and make the caller its owner, in one step.
create function public.create_organization(p_name text, p_slug text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  insert into public.organizations (name, slug, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), v_uid)
  returning id into v_org;
  insert into public.members (org_id, user_id, role) values (v_org, v_uid, 'owner');
  return v_org;
end;
$$;

-- Add an existing ShipCheck user to an org by email.
create function public.add_member(p_org uuid, p_email text, p_role public.member_role default 'member')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if not private.has_org_role(p_org, '{owner,admin}') then
    raise exception 'Only owners and admins can add members' using errcode = '42501';
  end if;
  if p_role = 'owner' and not private.has_org_role(p_org, '{owner}') then
    raise exception 'Only owners can add another owner' using errcode = '42501';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
  if v_user is null then
    raise exception 'No ShipCheck account uses that email yet. Ask them to sign up first.' using errcode = 'P0002';
  end if;
  insert into public.members (org_id, user_id, role) values (p_org, v_user, p_role)
  on conflict (org_id, user_id) do nothing;
  if not found then
    raise exception 'That person is already a member' using errcode = '23505';
  end if;
  return v_user;
end;
$$;

-- Internal: store one ScanReport (already validated by the API) for an org.
-- The app is matched by (platform, bundle id) and created on first upload.
create function private.ingest(
  p_org uuid,
  p_report jsonb,
  p_source public.scan_source,
  p_meta jsonb,
  p_token uuid,
  p_user uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_facts jsonb := p_report -> 'facts';
  v_summary jsonb := p_report -> 'summary';
  v_platform public.app_platform;
  v_bundle text;
  v_app uuid;
  v_scan uuid;
  v_count int;
begin
  if jsonb_typeof(v_facts) is distinct from 'object' or jsonb_typeof(v_summary) is distinct from 'object'
     or jsonb_typeof(p_report -> 'findings') is distinct from 'array' then
    raise exception 'Not a ShipCheck report' using errcode = '22023';
  end if;
  if jsonb_array_length(p_report -> 'findings') > 2000 then
    raise exception 'Too many findings in one report (max 2000)' using errcode = '22023';
  end if;

  v_platform := (v_facts ->> 'platform')::public.app_platform;
  v_bundle := left(coalesce(nullif(btrim(v_facts ->> 'bundleId'), ''), nullif(btrim(p_meta ->> 'appName'), ''), 'unknown-' || (v_facts ->> 'platform')), 255);

  select a.id into v_app from public.apps a
  where a.org_id = p_org and a.platform = v_platform and a.bundle_id = v_bundle;
  if v_app is null then
    insert into public.apps (org_id, platform, bundle_id, name)
    values (p_org, v_platform, v_bundle, left(coalesce(nullif(btrim(p_meta ->> 'appName'), ''), v_bundle), 120))
    on conflict (org_id, platform, bundle_id) do update set name = public.apps.name
    returning id into v_app;
  end if;

  insert into public.scans (
    org_id, app_id, source, commit_sha, branch, repo, pr_number,
    input_kind, framework, module, app_version, tool_version,
    score, verdict, blocker_count, warning_count, info_count, not_audited,
    report, token_id, created_by, scanned_at
  ) values (
    p_org, v_app, p_source,
    nullif(p_meta ->> 'commitSha', ''), nullif(p_meta ->> 'branch', ''), nullif(p_meta ->> 'repo', ''),
    (p_meta ->> 'prNumber')::int,
    v_facts ->> 'inputKind', v_facts ->> 'framework', v_facts ->> 'module', v_facts ->> 'version',
    p_report -> 'tool' ->> 'version',
    (v_summary ->> 'score')::int, (v_summary ->> 'verdict')::public.scan_verdict,
    coalesce((v_summary ->> 'blocker')::int, 0), coalesce((v_summary ->> 'warning')::int, 0), coalesce((v_summary ->> 'info')::int, 0),
    coalesce(array(select jsonb_array_elements_text(v_facts -> 'notAudited')), '{}'),
    -- Never keep the absolute path of the machine that ran the scan.
    p_report #- '{facts,root}',
    p_token, p_user,
    coalesce((p_report ->> 'scannedAt')::timestamptz, now())
  ) returning id into v_scan;

  insert into public.findings (
    scan_id, org_id, rule_id, severity, confidence, message, file, line, evidence,
    title, guideline, fix, source_url, store_codes
  )
  select v_scan, p_org,
    f ->> 'ruleId',
    (f ->> 'severity')::public.finding_severity,
    (f ->> 'confidence')::public.finding_confidence,
    f ->> 'message',
    f -> 'evidence' -> 0 ->> 'file',
    (f -> 'evidence' -> 0 ->> 'line')::int,
    coalesce(f -> 'evidence', '[]'),
    f -> 'rule' ->> 'title',
    f -> 'rule' ->> 'guideline',
    f -> 'rule' ->> 'fix',
    f -> 'rule' ->> 'sourceUrl',
    coalesce(array(select jsonb_array_elements_text(coalesce(f -> 'rule' -> 'storeCodes', '[]'))), '{}')
  from jsonb_array_elements(p_report -> 'findings') as f;
  get diagnostics v_count = row_count;

  return jsonb_build_object('scanId', v_scan, 'appId', v_app, 'orgId', p_org, 'findings', v_count);
end;
$$;
revoke all on function private.ingest(uuid, jsonb, public.scan_source, jsonb, uuid, uuid) from public;

-- CLI / GitHub Action upload. Callable without a session: the API token is the credential.
create function public.ingest_scan_with_token(p_token text, p_report jsonb, p_source public.scan_source, p_meta jsonb default '{}')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_tok public.api_tokens%rowtype;
begin
  if p_source not in ('cli', 'action') then
    raise exception 'Token uploads come from the CLI or the GitHub Action' using errcode = '22023';
  end if;
  select * into v_tok from public.api_tokens t
  where t.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
    and t.revoked_at is null;
  if v_tok.id is null then
    raise exception 'Invalid or revoked API token' using errcode = '28000';
  end if;
  update public.api_tokens set last_used_at = now() where id = v_tok.id;
  return private.ingest(v_tok.org_id, p_report, p_source, coalesce(p_meta, '{}'), v_tok.id, null);
end;
$$;

-- Browser upload: the server scanned the binary and stores the report for a member's org.
create function public.ingest_web_scan(p_org uuid, p_report jsonb, p_meta jsonb default '{}')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.has_org_role(p_org) then
    raise exception 'You are not a member of this organization' using errcode = '42501';
  end if;
  return private.ingest(p_org, p_report, 'web', coalesce(p_meta, '{}'), null, auth.uid());
end;
$$;

revoke all on function public.create_organization(text, text) from public, anon, authenticated;
revoke all on function public.add_member(uuid, text, public.member_role) from public, anon, authenticated;
revoke all on function public.ingest_scan_with_token(text, jsonb, public.scan_source, jsonb) from public, anon, authenticated;
revoke all on function public.ingest_web_scan(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_organization(text, text) to authenticated;
grant execute on function public.add_member(uuid, text, public.member_role) to authenticated;
grant execute on function public.ingest_scan_with_token(text, jsonb, public.scan_source, jsonb) to anon, authenticated;
grant execute on function public.ingest_web_scan(uuid, jsonb, jsonb) to authenticated;
revoke all on function private.keep_one_owner() from public;
