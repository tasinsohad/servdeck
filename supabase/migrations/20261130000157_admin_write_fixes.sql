-- Review fixes for the admin write RPCs: deleting a restaurant now refuses while staff logins or files remain,
-- the settings row is locked before its "before" values are read, a slug race reports slug_taken, and
-- admin_set_staff_active returns the staff member's restaurant_id.

create or replace function public.admin_update_restaurant_profile(
  p_admin_id uuid, p_restaurant_id uuid, p_name text, p_slug text, p_owner_name text, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_owner text := btrim(coalesce(p_owner_name, ''));
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if char_length(v_name) not between 1 and 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 3 and 60 then
    raise exception 'invalid_slug' using errcode = '22023';
  end if;
  if char_length(v_owner) not between 1 and 80 then
    raise exception 'invalid_owner_name' using errcode = '22023';
  end if;
  select jsonb_build_object('name', r.name, 'slug', r.slug, 'ownerName', o.name) into v_before
  from public.restaurants r
  left join public.staff o on o.restaurant_id = r.id and o.is_owner
  where r.id = p_restaurant_id
  for update of r;
  if v_before is null then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.restaurants x where x.slug = v_slug and x.id <> p_restaurant_id) then
    raise exception 'slug_taken' using errcode = '23505';
  end if;
  begin
    update public.restaurants set name = v_name, slug = v_slug where id = p_restaurant_id;
  exception when unique_violation then
    raise exception 'slug_taken' using errcode = '23505';
  end;
  update public.staff set name = v_owner where restaurant_id = p_restaurant_id and is_owner;
  perform public.write_admin_audit(v_admin, 'restaurant_profile_updated', p_restaurant_id, null, null, v_reason,
    v_before, jsonb_build_object('name', v_name, 'slug', v_slug, 'ownerName', v_owner), p_ip);
end
$$;

drop function public.admin_set_staff_active(uuid, uuid, boolean, text, inet);
create function public.admin_set_staff_active(
  p_admin_id uuid, p_staff_id uuid, p_active boolean, p_reason text, p_ip inet default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_staff public.staff;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_active is null then
    raise exception 'invalid_active' using errcode = '22023';
  end if;
  select * into v_staff from public.staff where id = p_staff_id for update;
  if not found then
    raise exception 'staff_not_found' using errcode = 'P0002';
  end if;
  if v_staff.is_owner then
    raise exception 'staff_is_owner' using errcode = 'P0001';
  end if;
  if v_staff.active = p_active then
    raise exception 'staff_unchanged' using errcode = 'P0001';
  end if;
  update public.staff set active = p_active where id = p_staff_id;
  if not p_active then
    -- Calls this member had claimed go back to the queue, so they escalate again instead of waiting for nobody.
    update public.help_calls set status = 'open', claimed_by = null, claimed_at = null
    where claimed_by = p_staff_id and status = 'claimed';
  end if;
  perform public.write_admin_audit(v_admin, case when p_active then 'staff_reactivated' else 'staff_deactivated' end,
    v_staff.restaurant_id, v_staff.user_id, v_staff.name, v_reason,
    jsonb_build_object('active', v_staff.active), jsonb_build_object('active', p_active), p_ip);
  return v_staff.restaurant_id;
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
  if exists (select 1 from storage.objects where bucket_id = 'menu-images' and name like p_restaurant_id::text || '/%') then
    raise exception 'restaurant_has_files' using errcode = 'P0001';
  end if;
  perform public.write_admin_audit(v_admin, 'restaurant_deleted', p_restaurant_id, null, null, v_reason,
    jsonb_build_object('name', v_restaurant.name, 'slug', v_restaurant.slug), null, p_ip);
  delete from public.restaurants where id = p_restaurant_id;
end
$$;

create or replace function public.admin_update_settings(
  p_admin_id uuid, p_signups_open boolean, p_banner_enabled boolean, p_banner_text_en text,
  p_default_max_tables int, p_default_max_staff int, p_default_max_dishes int, p_default_storage_mb int,
  p_default_ai_imports_per_month int, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_text text := btrim(coalesce(p_banner_text_en, ''));
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_signups_open is null or p_banner_enabled is null then
    raise exception 'invalid_settings' using errcode = '22023';
  end if;
  if char_length(v_text) > 280 or (p_banner_enabled and v_text = '') then
    raise exception 'invalid_banner' using errcode = '22023';
  end if;
  if coalesce(p_default_max_tables, 0) not between 1 and 1000
     or coalesce(p_default_max_staff, 0) not between 1 and 500
     or coalesce(p_default_max_dishes, 0) not between 1 and 5000
     or coalesce(p_default_storage_mb, 0) not between 1 and 100000
     or coalesce(p_default_ai_imports_per_month, -1) not between 0 and 1000 then
    raise exception 'invalid_limits' using errcode = '22023';
  end if;
  perform 1 from public.platform_settings where id for update;
  v_before := public.admin_get_settings() - 'updatedAt';
  update public.platform_settings
  set signups_open = p_signups_open, banner_enabled = p_banner_enabled, banner_text_en = v_text,
      default_max_tables = p_default_max_tables, default_max_staff = p_default_max_staff,
      default_max_dishes = p_default_max_dishes, default_storage_mb = p_default_storage_mb,
      default_ai_imports_per_month = p_default_ai_imports_per_month, updated_at = now()
  where id;
  perform public.write_admin_audit(v_admin, 'settings_updated', null, null, null, v_reason, v_before,
    public.admin_get_settings() - 'updatedAt', p_ip);
end
$$;

revoke execute on function
  public.admin_update_restaurant_profile(uuid, uuid, text, text, text, text, inet),
  public.admin_set_staff_active(uuid, uuid, boolean, text, inet),
  public.admin_finish_restaurant_delete(uuid, uuid, text, inet),
  public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet)
from public, anon, authenticated;
grant execute on function
  public.admin_update_restaurant_profile(uuid, uuid, text, text, text, text, inet),
  public.admin_set_staff_active(uuid, uuid, boolean, text, inet),
  public.admin_finish_restaurant_delete(uuid, uuid, text, inet),
  public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet)
to service_role;
