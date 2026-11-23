-- The product is now called Okayed (it was ShipCheck). Rewrite the user-facing error messages of
-- every function that still says "ShipCheck". CREATE OR REPLACE keeps owners, grants and SECURITY
-- DEFINER settings, so nothing else changes.
do $$
declare
  r record;
begin
  for r in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prokind = 'f'
      and pg_get_functiondef(p.oid) like '%ShipCheck%'
  loop
    execute replace(pg_get_functiondef(r.oid), 'ShipCheck', 'Okayed');
  end loop;
end
$$;
