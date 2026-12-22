-- ============================================================================
-- 0005_view_scope.sql
-- The accounts ticked for a person on Users & roles now limit what they can SEE
-- as well as what they can change. Applies to viewers and editors. Nothing
-- ticked (network_scope is null) means all accounts. Admins always see all.
-- ============================================================================
begin;

-- The signed-in person's ticked accounts, or null for "everything".
create or replace function public.my_scope()
returns uuid[]
language sql stable security definer set search_path = public as $$
  select case when role = 'admin' then null else network_scope end
  from public.user_roles where user_id = auth.uid();
$$;

drop policy if exists networks_select on public.networks;
create policy networks_select on public.networks
  for select to authenticated
  using ((select public.my_scope()) is null
         or id = any ((select public.my_scope())::uuid[]));

drop policy if exists apps_select on public.apps;
create policy apps_select on public.apps
  for select to authenticated
  using ((select public.my_scope()) is null
         or network_id = any ((select public.my_scope())::uuid[]));

-- Figures follow their app: visible only if the app above is visible.
drop policy if exists daily_metrics_select on public.daily_metrics;
create policy daily_metrics_select on public.daily_metrics
  for select to authenticated
  using (app_id in (select id from public.apps));

drop policy if exists twelve_select on public.twelve_hour_reports;
create policy twelve_select on public.twelve_hour_reports
  for select to authenticated
  using (app_id in (select id from public.apps));

commit;
