-- Staff log in with a hidden email derived from their mobile number: 8801XXXXXXXXX@<staff domain>.
-- Without this, anyone could sign up (or change their email) to such an address and block that
-- number from ever becoming staff. Only the admin API sets app_metadata.servdeck_staff, which
-- public sign-up cannot do.
--
-- The match is on the local-part shape, not the domain, so it keeps working if the configured
-- STAFF_LOGIN_EMAIL_DOMAIN differs between environments and can't be sidestepped by case tricks.
create or replace function public.reserve_staff_logins()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email ~* '^8801[3-9][0-9]{8}@'
     and coalesce(new.raw_app_meta_data->>'servdeck_staff', '') <> 'true' then
    raise exception 'this login is reserved for staff accounts';
  end if;
  return new;
end;
$$;

revoke execute on function public.reserve_staff_logins() from public, anon, authenticated;

create trigger reserve_staff_logins
  before insert or update of email on auth.users
  for each row execute function public.reserve_staff_logins();
