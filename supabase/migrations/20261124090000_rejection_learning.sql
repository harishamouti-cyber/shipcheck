-- ShipCheck Phase 5: rejection learning + admin.
--   * platform admins (ShipCheck staff, not org owners)
--   * admin review queue for rejection drafts, with approve / edit / reject
--   * rule specs written from approved rejections (a developer later writes the code check)
--   * public rejection stories imported by admins (paraphrase + link only)
--   * "times seen" per rule and accuracy tracking from reported review outcomes
-- AI never decides pass/fail; none of this changes how scans are judged.

-- ---------------------------------------------------------------- platform admins
-- Lives in the private schema with no grants, so nobody can add themselves through the API.
-- Staff are added by running SQL as the database owner:
--   insert into private.platform_admins (user_id, note) values ('<auth user id>', 'who and why');
create table private.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
revoke all on private.platform_admins from public, anon, authenticated;

create function private.is_platform_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.platform_admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function private.is_platform_admin() from public;
grant execute on function private.is_platform_admin() to authenticated;

-- For the UI: is the signed-in user ShipCheck staff?
create function public.is_platform_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_platform_admin();
$$;
revoke all on function public.is_platform_admin() from public, anon, authenticated;
grant execute on function public.is_platform_admin() to authenticated;

-- ---------------------------------------------------------------- rejections: public stories + review fields
alter table public.rejections alter column org_id drop not null;
alter table public.rejections
  add column source text not null default 'user' check (source in ('user', 'public')),
  add column source_url text check (source_url is null or (source_url ~ '^https://' and char_length(source_url) <= 2000)),
  add column reviewed_by uuid references auth.users (id) on delete set null,
  add column reviewed_at timestamptz,
  add column review_note text check (char_length(review_note) <= 2000),
  add column updated_at timestamptz,
  -- A user's rejection always belongs to an org; a public story never does and always keeps its link.
  add constraint rejections_source_shape check (
    (source = 'user' and org_id is not null) or (source = 'public' and org_id is null and source_url is not null)
  ),
  add constraint rejections_rule_ids_shape check (
    array_position(linked_rule_ids, null) is null
    and cardinality(linked_rule_ids) <= 20
  );
-- One draft per public story.
create unique index rejections_public_source_url_idx on public.rejections (source_url) where source = 'public';
create index rejections_status_created_idx on public.rejections (status, created_at desc);
create index rejections_linked_rule_ids_idx on public.rejections using gin (linked_rule_ids);

-- Members can only ever create user rejections for their own org (org_id must be set).
-- The existing insert policy already requires has_org_role(org_id), which is false for null.

create policy "platform admins read every rejection" on public.rejections
  for select to authenticated using (private.is_platform_admin());

-- ---------------------------------------------------------------- rule specs
-- An approved rejection that no existing rule covers becomes a spec. A developer then writes the
-- code check and a fixture in packages/core and marks the spec implemented.
create table public.rule_specs (
  id uuid primary key default gen_random_uuid(),
  proposed_rule_id text unique check (proposed_rule_id ~ '^[A-Z]{2,8}(-[A-Z0-9]{2,12}){1,3}$'),
  platform text not null check (platform in ('ios', 'macos', 'android', 'apple', 'all')),
  title text not null check (char_length(btrim(title)) between 3 and 200),
  guideline text check (char_length(guideline) <= 200),
  store_codes text[] not null default '{}' check (cardinality(store_codes) <= 10),
  severity text not null default 'warning' check (severity in ('blocker', 'warning', 'info')),
  -- What the code check should look for, in plain English, for the developer writing it.
  detection text not null check (char_length(btrim(detection)) between 10 and 4000),
  fix text check (char_length(fix) <= 4000),
  source_url text check (source_url is null or (source_url ~ '^https://' and char_length(source_url) <= 2000)),
  status text not null default 'spec' check (status in ('spec', 'implemented', 'dropped')),
  from_rejection_id uuid references public.rejections (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index rule_specs_created_idx on public.rule_specs (created_at desc);
alter table public.rule_specs enable row level security;
revoke all on public.rule_specs from anon, authenticated;
grant select on public.rule_specs to authenticated;
create policy "platform admins read rule specs" on public.rule_specs
  for select to authenticated using (private.is_platform_admin());

-- ---------------------------------------------------------------- review outcomes (accuracy tracking)
create table public.scan_outcomes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  scan_id uuid not null,
  outcome text not null check (outcome in ('rejected', 'approved')),
  rejection_id uuid references public.rejections (id) on delete set null,
  -- Rejected: did this scan flag the reason? Approved: did this scan show blockers (a false alarm)?
  flagged boolean not null,
  -- 'linked_rules': worked out in code from the rejection's linked rules and the scan's findings.
  -- 'reported': the user told us (no parsed rejection with linked rules to compare against).
  -- 'blockers': approvals, from the scan's blocker count.
  flag_basis text not null check (flag_basis in ('linked_rules', 'reported', 'blockers')),
  reported_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (scan_id),
  foreign key (scan_id, org_id) references public.scans (id, org_id) on delete cascade
);
create index scan_outcomes_outcome_created_idx on public.scan_outcomes (outcome, created_at desc);
create index scan_outcomes_org_idx on public.scan_outcomes (org_id);
alter table public.scan_outcomes enable row level security;
revoke all on public.scan_outcomes from anon, authenticated;
grant select, delete on public.scan_outcomes to authenticated;
create policy "members read their org's outcomes" on public.scan_outcomes
  for select to authenticated using (private.has_org_role(org_id));
create policy "owners and admins delete outcomes" on public.scan_outcomes
  for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

-- ---------------------------------------------------------------- functions

-- Admin: save edits to a rejection and optionally decide it. Approving one that no existing rule
-- covers needs a rule spec, which is stored alongside.
create function public.admin_review_rejection(
  p_id uuid,
  p_status text,
  p_summary text,
  p_root_cause text,
  p_triggered_by text,
  p_fix text,
  p_guidelines text[],
  p_linked_rule_ids text[],
  p_note text default null,
  p_spec jsonb default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.rejections%rowtype;
  v_spec uuid;
  v_rules text[] := coalesce(p_linked_rule_ids, '{}');
begin
  if not private.is_platform_admin() then
    raise exception 'Only ShipCheck staff can review rejections' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'approved', 'rejected') then
    raise exception 'Status must be draft, approved or rejected' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_rules) r where r !~ '^[A-Z]{2,8}(-[A-Z0-9]{2,12}){1,3}$') then
    raise exception 'Linked rule ids look like IOS-PERM-001' using errcode = '22023';
  end if;
  select * into v_row from public.rejections where id = p_id for update;
  if v_row.id is null then
    raise exception 'Rejection not found' using errcode = 'P0002';
  end if;
  if p_status = 'approved' and cardinality(v_rules) = 0 and p_spec is null then
    raise exception 'No existing rule is linked, so approving needs a rule spec' using errcode = '22023';
  end if;

  update public.rejections set
    summary = coalesce(nullif(btrim(p_summary), ''), summary),
    root_cause = nullif(btrim(p_root_cause), ''),
    triggered_by = nullif(btrim(p_triggered_by), ''),
    fix = nullif(btrim(p_fix), ''),
    guidelines = coalesce(p_guidelines, guidelines),
    linked_rule_ids = v_rules,
    status = p_status,
    review_note = nullif(btrim(p_note), ''),
    reviewed_by = case when p_status = 'draft' then reviewed_by else auth.uid() end,
    reviewed_at = case when p_status = 'draft' then reviewed_at else now() end,
    updated_at = now()
  where id = p_id;

  if p_status = 'approved' and p_spec is not null then
    insert into public.rule_specs (
      proposed_rule_id, platform, title, guideline, store_codes, severity, detection, fix, source_url,
      from_rejection_id, created_by
    ) values (
      nullif(btrim(p_spec ->> 'proposedRuleId'), ''),
      coalesce(nullif(p_spec ->> 'platform', ''), case when v_row.platform = 'unknown' then 'all' else v_row.platform end),
      btrim(p_spec ->> 'title'),
      nullif(btrim(p_spec ->> 'guideline'), ''),
      coalesce(array(select jsonb_array_elements_text(coalesce(p_spec -> 'storeCodes', '[]'))), v_row.store_codes),
      coalesce(nullif(p_spec ->> 'severity', ''), 'warning'),
      btrim(p_spec ->> 'detection'),
      coalesce(nullif(btrim(p_spec ->> 'fix'), ''), nullif(btrim(p_fix), '')),
      coalesce(nullif(btrim(p_spec ->> 'sourceUrl'), ''), v_row.source_url),
      p_id,
      auth.uid()
    ) returning id into v_spec;
  end if;

  return jsonb_build_object('id', p_id, 'status', p_status, 'specId', v_spec);
end;
$$;

-- Admin: add a public rejection story (already paraphrased by the server) to the draft queue.
create function public.admin_add_public_rejection(
  p_source_url text,
  p_platform text,
  p_guidelines text[],
  p_store_codes text[],
  p_summary text,
  p_root_cause text,
  p_triggered_by text,
  p_fix text,
  p_linked_rule_ids text[]
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_platform_admin() then
    raise exception 'Only ShipCheck staff can import public stories' using errcode = '42501';
  end if;
  insert into public.rejections (
    org_id, source, source_url, platform, guidelines, store_codes, summary, root_cause, triggered_by, fix,
    linked_rule_ids, created_by
  ) values (
    null, 'public', p_source_url, p_platform, coalesce(p_guidelines, '{}'), coalesce(p_store_codes, '{}'),
    p_summary, p_root_cause, p_triggered_by, p_fix, coalesce(p_linked_rule_ids, '{}'), auth.uid()
  ) returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'That story is already in the queue' using errcode = '23505';
end;
$$;

-- How often each rule has been linked from a real rejection (drafts and approved; rejected drafts
-- don't count). Only counts leave this function, never rows.
create function public.rule_seen_counts()
returns table (rule_id text, times_seen bigint, last_seen timestamptz)
language sql stable security definer set search_path = ''
as $$
  select r.rule_id, count(*) as times_seen, max(x.created_at) as last_seen
  from public.rejections x
  cross join lateral unnest(x.linked_rule_ids) as r(rule_id)
  where x.status <> 'rejected'
  group by r.rule_id
  order by count(*) desc, r.rule_id;
$$;

-- Member: report what the store decided for a scan. One outcome per scan; reporting again replaces it.
-- Whether ShipCheck flagged it is worked out here from data, not taken on trust, whenever possible.
create function public.report_scan_outcome(
  p_scan uuid,
  p_outcome text,
  p_rejection uuid default null,
  p_flagged boolean default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_scan public.scans%rowtype;
  v_rules text[];
  v_flagged boolean;
  v_basis text;
begin
  select * into v_scan from public.scans s where s.id = p_scan;
  if v_scan.id is null or not private.has_org_role(v_scan.org_id) then
    raise exception 'Scan not found' using errcode = '42501';
  end if;
  if p_outcome not in ('rejected', 'approved') then
    raise exception 'Outcome must be rejected or approved' using errcode = '22023';
  end if;

  if p_outcome = 'approved' then
    if p_rejection is not null then
      raise exception 'An approval has no rejection to link' using errcode = '22023';
    end if;
    v_flagged := v_scan.blocker_count > 0;
    v_basis := 'blockers';
  else
    if p_rejection is not null then
      select x.linked_rule_ids into v_rules from public.rejections x
      where x.id = p_rejection and x.org_id = v_scan.org_id;
      if not found then
        raise exception 'That rejection belongs to another organization' using errcode = '42501';
      end if;
    end if;
    if cardinality(coalesce(v_rules, '{}')) > 0 then
      v_flagged := exists (
        select 1 from public.findings f
        where f.scan_id = v_scan.id and f.org_id = v_scan.org_id and f.rule_id = any (v_rules)
      );
      v_basis := 'linked_rules';
    elsif p_flagged is null then
      raise exception 'Tell us whether this scan flagged the reason for the rejection' using errcode = '22023';
    else
      -- A scan with no findings can't have flagged anything, whatever the report says.
      v_flagged := p_flagged and exists (select 1 from public.findings f where f.scan_id = v_scan.id and f.org_id = v_scan.org_id);
      v_basis := 'reported';
    end if;
  end if;

  insert into public.scan_outcomes (org_id, scan_id, outcome, rejection_id, flagged, flag_basis, reported_by)
  values (v_scan.org_id, v_scan.id, p_outcome, p_rejection, v_flagged, v_basis, auth.uid())
  on conflict (scan_id) do update set
    outcome = excluded.outcome, rejection_id = excluded.rejection_id, flagged = excluded.flagged,
    flag_basis = excluded.flag_basis, reported_by = excluded.reported_by, updated_at = now();

  return jsonb_build_object('outcome', p_outcome, 'flagged', v_flagged, 'basis', v_basis);
end;
$$;

-- Public accuracy number: of the last N reported rejections (all organizations), how many had been
-- flagged by ShipCheck. Also how many approvals had blockers (false alarms). Aggregates only.
create function public.accuracy_stats(p_window int default 50)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with recent_rejections as (
    select o.flagged from public.scan_outcomes o
    where o.outcome = 'rejected'
    order by o.created_at desc
    limit least(greatest(coalesce(p_window, 50), 1), 500)
  ), recent_approvals as (
    select o.flagged from public.scan_outcomes o
    where o.outcome = 'approved'
    order by o.created_at desc
    limit least(greatest(coalesce(p_window, 50), 1), 500)
  )
  select jsonb_build_object(
    'caught', (select count(*) filter (where flagged) from recent_rejections),
    'rejections', (select count(*) from recent_rejections),
    'approvals', (select count(*) from recent_approvals),
    'approvedWithBlockers', (select count(*) filter (where flagged) from recent_approvals)
  );
$$;

revoke all on function public.admin_review_rejection(uuid, text, text, text, text, text, text[], text[], text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_add_public_rejection(text, text, text[], text[], text, text, text, text, text[]) from public, anon, authenticated;
revoke all on function public.rule_seen_counts() from public, anon, authenticated;
revoke all on function public.report_scan_outcome(uuid, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.accuracy_stats(int) from public, anon, authenticated;
grant execute on function public.admin_review_rejection(uuid, text, text, text, text, text, text[], text[], text, jsonb) to authenticated;
grant execute on function public.admin_add_public_rejection(text, text, text[], text[], text, text, text, text, text[]) to authenticated;
grant execute on function public.rule_seen_counts() to anon, authenticated;
grant execute on function public.report_scan_outcome(uuid, text, uuid, boolean) to authenticated;
grant execute on function public.accuracy_stats(int) to anon, authenticated;
