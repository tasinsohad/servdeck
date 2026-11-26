-- Plan 2 carry-over hardening from the Plan 1 review.

-- 1. Staff may change a table's label, active flag and QR code — nothing else
--    (not restaurant_id, id or created_at).
revoke update on public.tables from anon, authenticated;
grant update (label, active, qr_code) on public.tables to authenticated;

-- 2. QR codes are always 32 lowercase hex characters (the column default and newQrCode() both
--    produce that), so a typo'd or crafted code can never be stored.
alter table public.tables
  add constraint tables_qr_code_format check (qr_code ~ '^[0-9a-f]{32}$');

-- 3. The membership helpers exist for RLS policies on signed-in users; anon never needs them.
revoke execute on function public.is_staff_of(uuid) from public, anon;
revoke execute on function public.is_manager_of(uuid) from public, anon;
grant execute on function public.is_staff_of(uuid) to authenticated, service_role;
grant execute on function public.is_manager_of(uuid) to authenticated, service_role;

-- 4. A staff login (8801XXXXXXXXX@<staff domain>) is tied to the mobile number on the staff row.
--    It never changes in place, for anyone: a new number means a new account.
--    Unchanged emails pass, because GoTrue sometimes rewrites every column of the row.
create function public.keep_staff_logins() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.email ~* '^8801[3-9][0-9]{8}@' and new.email is distinct from old.email then
    raise exception 'staff login emails cannot be changed';
  end if;
  return new;
end
$$;
revoke execute on function public.keep_staff_logins() from public, anon, authenticated;

create trigger keep_staff_logins
  before update of email on auth.users
  for each row execute function public.keep_staff_logins();
