-- Servdeck Plan 6: storage hygiene for open sign-up (roadmap carry-forward). Uploads only into a restaurant's items/
-- and logo/ folders with the names the app generates, a per-restaurant quota, and the list behind the admin's
-- orphan-file sweep. Hosted Supabase: storage.objects.metadata->>'size' holds each object's bytes, and objects are
-- removed through the Storage API (direct deletes from storage.objects are refused), so the sweep only lists here.

-- Internal: bytes in a restaurant's folder of menu-images.
create function public.storage_used_bytes(p_restaurant_id uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'menu-images' and o.name like p_restaurant_id::text || '/%'
$$;
revoke execute on function public.storage_used_bytes(uuid) from public, anon, authenticated, service_role;

-- Upload rule: exactly the path imagePath() writes, an active manager of an active restaurant
-- (manages_storage_folder) and room in the quota. The check runs before the new object counts, so the quota can
-- be passed by at most one image (4 MB).
create function public.can_upload_menu_image(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_quota bigint;
begin
  if p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(items|logo)/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    return false;
  end if;
  if not public.manages_storage_folder(p_name) then
    return false;
  end if;
  v_restaurant_id := split_part(p_name, '/', 1)::uuid;
  select r.storage_mb::bigint * 1048576 into v_quota from public.restaurants r where r.id = v_restaurant_id;
  return public.storage_used_bytes(v_restaurant_id) < v_quota;
end
$$;
revoke execute on function public.can_upload_menu_image(text) from public, anon;
grant execute on function public.can_upload_menu_image(text) to authenticated;

drop policy "menu images: managers upload" on storage.objects;
create policy "menu images: managers upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'menu-images' and public.can_upload_menu_image(name));

-- Managers: how full the restaurant's photo storage is (uploads check it first to say so clearly).
create function public.get_storage_usage(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager_of(p_restaurant_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('usedBytes', public.storage_used_bytes(r.id), 'quotaMb', r.storage_mb)
    from public.restaurants r where r.id = p_restaurant_id
  );
end
$$;
revoke execute on function public.get_storage_usage(uuid) from public, anon;
grant execute on function public.get_storage_usage(uuid) to authenticated;

-- Owner admins: menu-images objects older than a day that no dish or logo uses (replaced photos whose removal
-- failed, deleted restaurants' leftovers, uploads that were never saved). Oldest first, at most 1000 per call.
create function public.admin_orphan_objects(p_admin_id uuid, p_limit int default 1000) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_actor(p_admin_id, true);
  return coalesce((
    select jsonb_agg(x.name order by x.created_at, x.name)
    from (
      select o.name, o.created_at
      from storage.objects o
      where o.bucket_id = 'menu-images'
        and o.created_at < now() - interval '1 day'
        and not exists (select 1 from public.menu_items i where i.photo_path = o.name)
        and not exists (select 1 from public.restaurants r where r.logo_path = o.name)
      order by o.created_at, o.name
      limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
    ) x
  ), '[]'::jsonb);
end
$$;
revoke execute on function public.admin_orphan_objects(uuid, int) from public, anon, authenticated;
grant execute on function public.admin_orphan_objects(uuid, int) to service_role;

create index menu_items_photo_path_idx on public.menu_items (photo_path) where photo_path is not null;
create index restaurants_logo_path_idx on public.restaurants (logo_path) where logo_path is not null;
