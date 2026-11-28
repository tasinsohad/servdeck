-- Servdeck Plan 5: AI menu import. A manager uploads 1–5 photos of the printed menu into the PRIVATE bucket
-- menu-imports at <restaurant_id>/imports/<uuid>.<jpg|png|webp>; the server reads them in the background (service
-- role: claim_menu_import → finish_menu_import) and stores a review draft; the manager reviews it and applies it
-- (20261201000210_menu_import_apply.sql). Plan 6's switch (restaurants.ai_import_enabled) and monthly limit
-- (restaurants.ai_imports_per_month, calendar month in Asia/Dhaka) are enforced here; the platform-wide switch
-- (ai_settings.enabled) joins them in 20261201000215_ai_provider_settings.sql through ai_import_allowed().
--
-- Import photos never touch menu-images: can_upload_menu_image keeps its items|logo rule, they do not count toward
-- the menu-photo quota (storage_used_bytes), and Plan 6's orphan sweep never lists them.

-- 1. The bucket: private (the server downloads with the service role), 4 MB, JPEG/PNG/WebP only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-imports', 'menu-imports', false, 4194304, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Internal: whether this restaurant may use AI import now. Plan 6's per-restaurant switch here; the platform
-- switch is added by 20261201000215_ai_provider_settings.sql (create or replace).
create function public.ai_import_allowed(p_restaurant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select r.ai_import_enabled from public.restaurants r where r.id = p_restaurant_id), false)
$$;
revoke execute on function public.ai_import_allowed(uuid) from public, anon, authenticated, service_role;

-- Upload rule for menu-imports: exactly <restaurant_id>/imports/<uuid>.<ext>, an active manager of an active
-- restaurant (manages_storage_folder, suspension-aware), AI import allowed, and at most 30 photos held per
-- restaurant (5 photos × a few drafts waiting for review). Volatile: the count is taken under a per-restaurant lock
-- so parallel uploads cannot all pass it.
create function public.can_upload_menu_import(p_name text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/imports/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    return false;
  end if;
  if not public.manages_storage_folder(p_name) then
    return false;
  end if;
  v_restaurant_id := split_part(p_name, '/', 1)::uuid;
  if not public.ai_import_allowed(v_restaurant_id) then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('servdeck:menu-imports:' || v_restaurant_id::text, 0));
  return (
    select count(*) from storage.objects o
    where o.bucket_id = 'menu-imports' and o.name like v_restaurant_id::text || '/%'
  ) < 30;
end
$$;
revoke execute on function public.can_upload_menu_import(text) from public, anon;
grant execute on function public.can_upload_menu_import(text) to authenticated;

create policy "menu imports: managers upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'menu-imports' and public.can_upload_menu_import(name));
create policy "menu imports: managers read" on storage.objects
  for select to authenticated
  using (bucket_id = 'menu-imports' and public.manages_storage_folder(name));
create policy "menu imports: managers delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'menu-imports' and public.manages_storage_folder(name));

-- 2. The imports.
create type public.menu_import_status as enum ('pending', 'processing', 'ready', 'failed', 'applied', 'discarded');

-- Internal: 1–5 distinct names in the restaurant's imports/ folder, exactly as the upload action writes them.
create function public.menu_import_paths_ok(p_restaurant_id uuid, p_paths text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(cardinality(p_paths) between 1 and 5, false)
    and (select count(distinct p) from unnest(p_paths) as p) = cardinality(p_paths)
    and not exists (
      select 1 from unnest(p_paths) as p
      where p is null
         or p !~ ('^' || p_restaurant_id::text || '/imports/'
           || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'))
$$;
revoke execute on function public.menu_import_paths_ok(uuid, text[]) from public, anon, authenticated, service_role;

create table public.menu_imports (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_by uuid references public.staff(id) on delete set null,
  created_by_name text not null check (char_length(created_by_name) between 1 and 200),
  status public.menu_import_status not null default 'pending',
  image_paths text[] not null,
  result jsonb,
  error text,
  provider text check (char_length(provider) between 1 and 40),
  model text check (char_length(model) <= 120),
  input_tokens int check (input_tokens >= 0),
  output_tokens int check (output_tokens >= 0),
  cache_read_tokens int check (cache_read_tokens >= 0),
  cache_write_tokens int check (cache_write_tokens >= 0),
  dishes_added int check (dishes_added >= 0),
  applied_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  applied_at timestamptz,
  constraint menu_imports_paths check (public.menu_import_paths_ok(restaurant_id, image_paths)),
  constraint menu_imports_error check (error is null or error in (
    'not_set_up', 'unavailable', 'photos_missing', 'not_a_menu', 'no_dishes', 'refused', 'too_long', 'busy',
    'failed', 'timed_out')),
  constraint menu_imports_failed_has_error check ((status = 'failed') = (error is not null)),
  constraint menu_imports_ready_has_result check (status not in ('ready', 'applied') or result is not null)
);
create index menu_imports_restaurant_created_idx on public.menu_imports (restaurant_id, created_at desc);
create index menu_imports_created_idx on public.menu_imports (created_at);
create index menu_imports_created_by_idx on public.menu_imports (created_by);
create index menu_imports_applied_by_idx on public.menu_imports (applied_by);
-- One running import per restaurant (create_menu_import also checks it under a row lock).
create unique index menu_imports_one_active_idx on public.menu_imports (restaurant_id)
  where status in ('pending', 'processing');

-- Managers read their restaurant's imports; every change goes through the RPCs below.
alter table public.menu_imports enable row level security;
revoke all on public.menu_imports from public, anon, authenticated, service_role;
grant select on public.menu_imports to authenticated;
create policy "managers read menu imports" on public.menu_imports
  for select to authenticated using (public.is_manager_of(restaurant_id));

-- Internal: imports this calendar month (Asia/Dhaka) that count toward the limit — every import except a failure
-- that never reached the reader (no tokens recorded: busy, timed out, not set up, photos missing).
-- All restaurants when p_restaurant_id is null (admin overview).
create function public.ai_imports_this_month(p_restaurant_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int
  from public.menu_imports m
  where (p_restaurant_id is null or m.restaurant_id = p_restaurant_id)
    and m.created_at >= date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
    and (m.status <> 'failed' or m.input_tokens is not null)
$$;
revoke execute on function public.ai_imports_this_month(uuid) from public, anon, authenticated, service_role;

-- Managers: whether AI import is on (both switches), the monthly limit, what is used and the running import
-- (stuck ones left out).
create function public.get_menu_import_quota(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  return (
    select jsonb_build_object(
      'enabled', public.ai_import_allowed(r.id),
      'limit', r.ai_imports_per_month,
      'used', public.ai_imports_this_month(r.id),
      'activeId', (
        select m.id from public.menu_imports m
        where m.restaurant_id = r.id and m.status in ('pending', 'processing')
          and coalesce(m.started_at, m.created_at) > now() - interval '10 minutes'
        order by m.created_at desc
        limit 1))
    from public.restaurants r
    where r.id = p_restaurant_id
  );
end
$$;
revoke execute on function public.get_menu_import_quota(uuid) from public, anon, service_role;
grant execute on function public.get_menu_import_quota(uuid) to authenticated;

-- Managers: start an import with photos already uploaded to the restaurant's folder of menu-imports.
create function public.create_menu_import(p_restaurant_id uuid, p_image_paths text[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff_id uuid;
  v_name text;
  v_limit int;
  v_id uuid;
begin
  v_staff_id := public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  -- Concurrent starts for one restaurant wait here, so the checks below cannot race.
  select r.ai_imports_per_month into v_limit
  from public.restaurants r where r.id = p_restaurant_id
  for update;
  if not public.ai_import_allowed(p_restaurant_id) then
    raise exception 'ai_import_disabled' using errcode = 'P0001';
  end if;
  if not public.menu_import_paths_ok(p_restaurant_id, p_image_paths) then
    raise exception 'invalid_import' using errcode = 'P0001';
  end if;
  -- A run that died (a deploy, the platform's time limit) never blocks the next import for long.
  update public.menu_imports
  set status = 'failed', error = 'timed_out', finished_at = now()
  where restaurant_id = p_restaurant_id and status in ('pending', 'processing')
    and coalesce(started_at, created_at) <= now() - interval '10 minutes';
  if exists (
    select 1 from public.menu_imports m
    where m.restaurant_id = p_restaurant_id and m.status in ('pending', 'processing')
  ) then
    raise exception 'import_in_progress' using errcode = 'P0001';
  end if;
  if public.ai_imports_this_month(p_restaurant_id) >= v_limit then
    raise exception 'limit_ai_imports' using errcode = 'P0001', detail = v_limit::text;
  end if;
  select s.name into v_name from public.staff s where s.id = v_staff_id;
  insert into public.menu_imports (restaurant_id, created_by, created_by_name, image_paths)
  values (p_restaurant_id, v_staff_id, v_name, p_image_paths)
  returning id into v_id;
  return v_id;
end
$$;
revoke execute on function public.create_menu_import(uuid, text[]) from public, anon, service_role;
grant execute on function public.create_menu_import(uuid, text[]) to authenticated;

-- Server only: take a pending import (of an active restaurant) for reading. Null when there is nothing to do.
create function public.claim_menu_import(p_import_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job jsonb;
begin
  update public.menu_imports m
  set status = 'processing', started_at = now()
  from public.restaurants r
  where m.id = p_import_id and m.status = 'pending' and r.id = m.restaurant_id and r.status = 'active'
  returning jsonb_build_object('restaurantId', m.restaurant_id, 'imagePaths', to_jsonb(m.image_paths)) into v_job;
  return v_job;
end
$$;
revoke execute on function public.claim_menu_import(uuid) from public, anon, authenticated;
grant execute on function public.claim_menu_import(uuid) to service_role;

-- Server only: store the review draft (ready) or why reading failed, with the provider and token usage. False when
-- the import was not being read (already finished, or never claimed).
-- p_usage keys (all optional): provider, model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens.
create function public.finish_menu_import(
  p_import_id uuid, p_result jsonb default null, p_error text default null, p_usage jsonb default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (p_result is null) = (p_error is null) or (p_result is not null and jsonb_typeof(p_result) <> 'object')
     or (p_usage is not null and jsonb_typeof(p_usage) <> 'object') then
    raise exception 'invalid_import' using errcode = 'P0001';
  end if;
  update public.menu_imports
  set status = (case when p_result is null then 'failed' else 'ready' end)::public.menu_import_status,
      result = p_result,
      error = p_error,
      finished_at = now(),
      provider = nullif(left(p_usage ->> 'provider', 40), ''),
      model = nullif(left(p_usage ->> 'model', 120), ''),
      input_tokens = (p_usage ->> 'inputTokens')::int,
      output_tokens = (p_usage ->> 'outputTokens')::int,
      cache_read_tokens = (p_usage ->> 'cacheReadTokens')::int,
      cache_write_tokens = (p_usage ->> 'cacheWriteTokens')::int
  where id = p_import_id and status = 'processing';
  return found;
end
$$;
revoke execute on function public.finish_menu_import(uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.finish_menu_import(uuid, jsonb, text, jsonb) to service_role;

-- Managers: throw a draft away. Returns its photo paths so the server action can delete them.
create function public.discard_menu_import(p_import_id uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.menu_import_status;
  v_paths text[];
begin
  select m.restaurant_id, m.status, m.image_paths into v_restaurant_id, v_status, v_paths
  from public.menu_imports m where m.id = p_import_id
  for update;
  if v_restaurant_id is null then
    raise exception 'import_not_found' using errcode = 'P0001';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['manager']::public.staff_role[]);
  if v_status <> 'ready' then
    raise exception 'import_wrong_status' using errcode = 'P0001';
  end if;
  update public.menu_imports set status = 'discarded', finished_at = coalesce(finished_at, now())
  where id = p_import_id;
  return v_paths;
end
$$;
revoke execute on function public.discard_menu_import(uuid) from public, anon, service_role;
grant execute on function public.discard_menu_import(uuid) to authenticated;

-- 3. Delete permanently also removes the restaurant's import photos: step 1 lists them (importObjects, removed by
-- the server from the menu-imports bucket) and step 2 refuses while any remain. Same bodies as
-- 20261130000180_admin_review_fixes.sql / 20261130000157_admin_write_fixes.sql apart from the menu-imports lines.
create or replace function public.admin_begin_restaurant_delete(
  p_admin_id uuid, p_restaurant_id uuid, p_confirm_name text, p_reason text, p_ip inet default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_restaurant public.restaurants;
  v_users jsonb;
  v_objects jsonb;
  v_import_objects jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  select * into v_restaurant from public.restaurants where id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if v_restaurant.status <> 'closed' then
    raise exception 'restaurant_not_closed' using errcode = 'P0001';
  end if;
  if p_confirm_name is null or btrim(p_confirm_name) <> v_restaurant.name then
    raise exception 'confirm_name_mismatch' using errcode = 'P0001';
  end if;
  -- Deleting the staff logins would delete an admin's login too; an admin is never staff, so stop if one is.
  if exists (
    select 1 from public.staff s join public.platform_admins a on a.user_id = s.user_id
    where s.restaurant_id = p_restaurant_id
  ) then
    raise exception 'restaurant_has_admin' using errcode = 'P0001';
  end if;
  v_users := coalesce((
    select jsonb_agg(s.user_id order by s.created_at, s.id) from public.staff s where s.restaurant_id = p_restaurant_id
  ), '[]'::jsonb);
  v_objects := coalesce((
    select jsonb_agg(o.name order by o.name) from storage.objects o
    where o.bucket_id = 'menu-images' and o.name like p_restaurant_id::text || '/%'
  ), '[]'::jsonb);
  v_import_objects := coalesce((
    select jsonb_agg(o.name order by o.name) from storage.objects o
    where o.bucket_id = 'menu-imports' and o.name like p_restaurant_id::text || '/%'
  ), '[]'::jsonb);
  perform public.write_admin_audit(v_admin, 'restaurant_delete_started', p_restaurant_id, null, null, v_reason,
    jsonb_build_object('name', v_restaurant.name, 'slug', v_restaurant.slug,
      'staffLogins', jsonb_array_length(v_users), 'files', jsonb_array_length(v_objects),
      'importFiles', jsonb_array_length(v_import_objects)), null, p_ip);
  return jsonb_build_object('userIds', v_users, 'objects', v_objects, 'importObjects', v_import_objects);
end
$$;

create or replace function public.admin_finish_restaurant_delete(
  p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_restaurant public.restaurants;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  select * into v_restaurant from public.restaurants where id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if v_restaurant.status <> 'closed' then
    raise exception 'restaurant_not_closed' using errcode = 'P0001';
  end if;
  -- Deleting an Auth user cascades its staff row, so no staff row left means every login was removed first.
  if exists (select 1 from public.staff where restaurant_id = p_restaurant_id) then
    raise exception 'restaurant_has_logins' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from storage.objects
    where bucket_id in ('menu-images', 'menu-imports') and name like p_restaurant_id::text || '/%'
  ) then
    raise exception 'restaurant_has_files' using errcode = 'P0001';
  end if;
  perform public.write_admin_audit(v_admin, 'restaurant_deleted', p_restaurant_id, null, null, v_reason,
    jsonb_build_object('name', v_restaurant.name, 'slug', v_restaurant.slug), null, p_ip);
  delete from public.restaurants where id = p_restaurant_id;
end
$$;
