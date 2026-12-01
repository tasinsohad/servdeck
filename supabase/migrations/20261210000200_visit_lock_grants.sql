-- Grant authenticated staff (via RLS) read access to session-device links and execute on idle-lock readers
-- used by security-invoker get_open_tabs() and get_today_overview().

create policy "staff read session devices" on public.table_session_devices
  for select to authenticated using (public.is_staff_of(restaurant_id));

grant select on public.table_session_devices to authenticated;

grant execute on function
  public.session_effective_activity_at(public.table_sessions),
  public.session_is_idle_locked(public.table_sessions, int)
to authenticated;
