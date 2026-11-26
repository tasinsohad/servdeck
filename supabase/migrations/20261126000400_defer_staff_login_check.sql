-- GoTrue's admin createUser INSERTs the row with only {provider, providers} in raw_app_meta_data
-- and writes our servdeck_staff flag in a later UPDATE within the same transaction. A BEFORE
-- INSERT check therefore never sees the flag and rejects every staff account. Run the check as a
-- deferred constraint trigger instead, so it sees the row as it will be committed.
drop trigger reserve_staff_logins on auth.users;

create or replace function public.reserve_staff_logins()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_meta jsonb;
begin
  select email, raw_app_meta_data into v_email, v_meta from auth.users where id = new.id;
  if not found then
    return null; -- row deleted later in the same transaction
  end if;
  if v_email ~* '^8801[3-9][0-9]{8}@'
     and coalesce(v_meta->>'servdeck_staff', '') <> 'true' then
    raise exception 'this login is reserved for staff accounts';
  end if;
  return null;
end;
$$;

revoke execute on function public.reserve_staff_logins() from public, anon, authenticated;

create constraint trigger reserve_staff_logins
  after insert or update of email on auth.users
  deferrable initially deferred
  for each row execute function public.reserve_staff_logins();

-- Flag staff accounts created before the reservation existed (no-op on a fresh project).
update auth.users u
set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || '{"servdeck_staff": true}'
where exists (select 1 from public.staff s where s.user_id = u.id and s.phone is not null);
