-- ShipCheck Phase 6: store declarations.
--   * store_connections: an org's App Store Connect API key (read-only use). The key is encrypted
--     on the server (AES-256-GCM, key from the STORE_CREDENTIALS_KEY env var) before it gets here,
--     and the ciphertext lives in a private table that no API role can read.
--   * store_declarations: what the developer declared to the store for one app
--     (App Store privacy label, or Google Play Data safety form from its CSV export).
-- Mismatches between a build and its declaration are worked out in code (rules IOS-PRIV-005 and
-- AND-DS-001); nothing here writes to Apple or Google.

-- ---------------------------------------------------------------- store_connections
create table public.store_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  type text not null check (type in ('asc', 'play')),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  -- Non-secret reminder of which key this is, e.g. "Key 2X9R…HF34". Never the key itself.
  key_hint text check (char_length(key_hint) <= 60),
  status text not null default 'connected' check (status in ('connected', 'error')),
  last_error text check (char_length(last_error) <= 500),
  last_checked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One connection of each kind per organization.
  unique (org_id, type),
  unique (id, org_id)
);

-- The encrypted credentials. No grants to anon/authenticated: only the SECURITY DEFINER
-- functions below touch this table, and only for an org's owners and admins.
create table private.store_connection_secrets (
  connection_id uuid primary key,
  org_id uuid not null,
  ciphertext text not null check (ciphertext ~ '^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$' and char_length(ciphertext) <= 12000),
  updated_at timestamptz not null default now(),
  foreign key (connection_id, org_id) references public.store_connections (id, org_id) on delete cascade
);
revoke all on private.store_connection_secrets from public, anon, authenticated;

alter table public.store_connections enable row level security;
revoke all on public.store_connections from anon, authenticated;
-- Members can see that a store is connected (label, hint, status). Changes go through functions.
grant select, delete on public.store_connections to authenticated;
create policy "members see their org's store connections" on public.store_connections
  for select to authenticated using (private.has_org_role(org_id));
create policy "owners and admins disconnect stores" on public.store_connections
  for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

-- ---------------------------------------------------------------- store_declarations
create table public.store_declarations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  app_id uuid not null,
  store text not null check (store in ('app_store', 'google_play')),
  -- 'manual': ticked in the dashboard; 'csv': Play Console Data safety export; 'asc': read from App Store Connect.
  source text not null check (source in ('manual', 'csv', 'asc')),
  collects_data boolean not null,
  -- Store vocabulary keys (Apple: DeviceID, CrashData…; Play: PSL_DEVICE_ID…), checked in code.
  data_types text[] not null default '{}' check (
    cardinality(data_types) <= 80 and array_position(data_types, null) is null
  ),
  -- Extra parsed detail (collected vs shared per type, file name). Never credentials.
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 65536),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint store_declarations_store_source check (
    (store = 'app_store' and source in ('manual', 'asc')) or (store = 'google_play' and source in ('manual', 'csv'))
  ),
  constraint store_declarations_types_shape check (collects_data or cardinality(data_types) = 0),
  foreign key (app_id, org_id) references public.apps (id, org_id) on delete cascade
);
create index store_declarations_app_store_created_idx on public.store_declarations (app_id, store, created_at desc);
create index store_declarations_org_idx on public.store_declarations (org_id);

alter table public.store_declarations enable row level security;
revoke all on public.store_declarations from anon, authenticated;
-- Append-only history: the newest row per (app, store) is the current declaration.
grant select, delete on public.store_declarations to authenticated;
grant insert (org_id, app_id, store, source, collects_data, data_types, details) on public.store_declarations to authenticated;
create policy "members read declarations" on public.store_declarations
  for select to authenticated using (private.has_org_role(org_id));
create policy "members add declarations" on public.store_declarations
  for insert to authenticated with check (private.has_org_role(org_id) and source <> 'asc');
create policy "owners and admins delete declarations" on public.store_declarations
  for delete to authenticated using (private.has_org_role(org_id, '{owner,admin}'));

-- ---------------------------------------------------------------- functions

-- Save (or replace) an org's store credentials. The server encrypts them first; this function
-- only ever sees ciphertext. Owners and admins only.
create function public.save_store_connection(p_org uuid, p_type text, p_label text, p_key_hint text, p_ciphertext text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not private.has_org_role(p_org, '{owner,admin}') then
    raise exception 'Only owners and admins can connect a store account' using errcode = '42501';
  end if;
  insert into public.store_connections (org_id, type, label, key_hint, status, last_error, last_checked_at, created_by)
  values (p_org, p_type, btrim(p_label), p_key_hint, 'connected', null, now(), auth.uid())
  on conflict (org_id, type) do update
    set label = excluded.label, key_hint = excluded.key_hint, status = 'connected', last_error = null,
        last_checked_at = now(), created_by = excluded.created_by, updated_at = now()
  returning id into v_id;
  insert into private.store_connection_secrets (connection_id, org_id, ciphertext)
  values (v_id, p_org, p_ciphertext)
  on conflict (connection_id) do update set ciphertext = excluded.ciphertext, updated_at = now();
  return v_id;
end;
$$;

-- Ciphertext for a server-side read-only call to the store. Owners and admins only.
-- Useless without STORE_CREDENTIALS_KEY, which only the ShipCheck server has, and the server
-- never sends it (or the decrypted key) to the browser.
create function public.store_connection_ciphertext(p_connection uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_ct text;
begin
  select c.org_id into v_org from public.store_connections c where c.id = p_connection;
  if v_org is null or auth.uid() is null or not private.has_org_role(v_org, '{owner,admin}') then
    raise exception 'Only owners and admins can use store credentials' using errcode = '42501';
  end if;
  select s.ciphertext into v_ct from private.store_connection_secrets s where s.connection_id = p_connection and s.org_id = v_org;
  return v_ct;
end;
$$;

-- Record the result of a connection check (status only, never secrets). Owners and admins only.
create function public.mark_store_connection(p_connection uuid, p_ok boolean, p_error text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select c.org_id into v_org from public.store_connections c where c.id = p_connection;
  if v_org is null or auth.uid() is null or not private.has_org_role(v_org, '{owner,admin}') then
    raise exception 'Only owners and admins can check a store connection' using errcode = '42501';
  end if;
  update public.store_connections
  set status = case when p_ok then 'connected' else 'error' end,
      last_error = case when p_ok then null else left(p_error, 500) end,
      last_checked_at = now(), updated_at = now()
  where id = p_connection;
end;
$$;

revoke all on function public.save_store_connection(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.store_connection_ciphertext(uuid) from public, anon, authenticated;
revoke all on function public.mark_store_connection(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.save_store_connection(uuid, text, text, text, text) to authenticated;
grant execute on function public.store_connection_ciphertext(uuid) to authenticated;
grant execute on function public.mark_store_connection(uuid, boolean, text) to authenticated;
