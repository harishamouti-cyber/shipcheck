-- Members of an org with their email, for the settings page. Only callable by members of that org.
create function public.list_members(p_org uuid)
returns table (user_id uuid, email text, role public.member_role, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, u.email::text, m.role, m.created_at
  from public.members m
  join auth.users u on u.id = m.user_id
  where m.org_id = p_org and private.has_org_role(p_org)
  order by m.created_at;
$$;
revoke all on function public.list_members(uuid) from public, anon, authenticated;
grant execute on function public.list_members(uuid) to authenticated;
