-- Allow authenticated staff to read their restaurant's default waiter shift hours (column-level SELECT on restaurants).
grant select (default_shift_start, default_shift_end) on public.restaurants to authenticated;
