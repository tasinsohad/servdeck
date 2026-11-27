-- Servdeck Plan 6: every change an admin makes. Each RPC takes the acting admin's user id, checks the role in
-- Postgres (admin_actor), validates, changes the data and writes admin_audit_log in the same transaction.
-- Service role only: the app calls them from server actions after adminFor(action).

-- Owner: suspend, reactivate, close or reopen. Closed → suspended is refused (reopen first).
create function public.admin_set_restaurant_status(
  p_admin_id uuid, p_restaurant_id uuid, p_status text, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_old public.restaurant_status;
  v_action text;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_status is null or p_status not in ('active', 'suspended', 'closed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  select r.status into v_old from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if v_old::text = p_status then
    raise exception 'status_unchanged' using errcode = 'P0001';
  end if;
  v_action := case
    when v_old = 'active' and p_status = 'suspended' then 'restaurant_suspended'
    when v_old = 'suspended' and p_status = 'active' then 'restaurant_reactivated'
    when p_status = 'closed' then 'restaurant_closed'
    when v_old = 'closed' and p_status = 'active' then 'restaurant_reopened'
  end;
  if v_action is null then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  update public.restaurants
  set status = p_status::public.restaurant_status,
      status_reason = case when p_status = 'active' then null else v_reason end,
      status_changed_at = now()
  where id = p_restaurant_id;
  perform public.write_admin_audit(v_admin, v_action, p_restaurant_id, null, null, v_reason,
    jsonb_build_object('status', v_old), jsonb_build_object('status', p_status), p_ip);
end
$$;

-- Owner: restaurant name, web address (slug) and the owner's display name.
create function public.admin_update_restaurant_profile(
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
  update public.restaurants set name = v_name, slug = v_slug where id = p_restaurant_id;
  update public.staff set name = v_owner where restaurant_id = p_restaurant_id and is_owner;
  perform public.write_admin_audit(v_admin, 'restaurant_profile_updated', p_restaurant_id, null, null, v_reason,
    v_before, jsonb_build_object('name', v_name, 'slug', v_slug, 'ownerName', v_owner), p_ip);
end
$$;

-- Owner: plan label and limits. Lowering a limit below what is in use keeps existing rows; new ones are refused.
create function public.admin_set_restaurant_limits(
  p_admin_id uuid, p_restaurant_id uuid, p_plan text, p_max_tables int, p_max_staff int, p_max_dishes int,
  p_storage_mb int, p_ai_imports_per_month int, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_plan is null or p_plan not in ('free', 'pro', 'custom') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if coalesce(p_max_tables, 0) not between 1 and 1000 or coalesce(p_max_staff, 0) not between 1 and 500
     or coalesce(p_max_dishes, 0) not between 1 and 5000 or coalesce(p_storage_mb, 0) not between 1 and 100000
     or coalesce(p_ai_imports_per_month, -1) not between 0 and 1000 then
    raise exception 'invalid_limits' using errcode = '22023';
  end if;
  select jsonb_build_object('plan', r.plan, 'maxTables', r.max_tables, 'maxStaff', r.max_staff,
    'maxDishes', r.max_dishes, 'storageMb', r.storage_mb, 'aiImportsPerMonth', r.ai_imports_per_month)
  into v_before
  from public.restaurants r where r.id = p_restaurant_id for update;
  if v_before is null then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  update public.restaurants
  set plan = p_plan::public.restaurant_plan, max_tables = p_max_tables, max_staff = p_max_staff,
      max_dishes = p_max_dishes, storage_mb = p_storage_mb, ai_imports_per_month = p_ai_imports_per_month
  where id = p_restaurant_id;
  perform public.write_admin_audit(v_admin, 'restaurant_limits_updated', p_restaurant_id, null, null, v_reason, v_before,
    jsonb_build_object('plan', p_plan, 'maxTables', p_max_tables, 'maxStaff', p_max_staff, 'maxDishes', p_max_dishes,
      'storageMb', p_storage_mb, 'aiImportsPerMonth', p_ai_imports_per_month), p_ip);
end
$$;

-- Owner: AI menu import on/off and Servdeck's ordering lock. Locking pauses ordering; unlocking resumes it.
create function public.admin_set_restaurant_features(
  p_admin_id uuid, p_restaurant_id uuid, p_ai_import_enabled boolean, p_ordering_locked boolean, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_ai_import_enabled is null or p_ordering_locked is null then
    raise exception 'invalid_features' using errcode = '22023';
  end if;
  select jsonb_build_object('aiImportEnabled', r.ai_import_enabled, 'orderingLocked', r.ordering_locked,
    'orderingPaused', r.ordering_paused)
  into v_before
  from public.restaurants r where r.id = p_restaurant_id for update;
  if v_before is null then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  update public.restaurants
  set ai_import_enabled = p_ai_import_enabled,
      ordering_locked = p_ordering_locked,
      ordering_paused = case when p_ordering_locked then true when ordering_locked then false else ordering_paused end
  where id = p_restaurant_id;
  perform public.write_admin_audit(v_admin, 'restaurant_features_updated', p_restaurant_id, null, null, v_reason, v_before,
    (select jsonb_build_object('aiImportEnabled', r.ai_import_enabled, 'orderingLocked', r.ordering_locked,
       'orderingPaused', r.ordering_paused) from public.restaurants r where r.id = p_restaurant_id), p_ip);
end
$$;

-- Any admin: an internal note (support history). The note is its own explanation, so no reason is asked.
create function public.admin_add_note(p_admin_id uuid, p_restaurant_id uuid, p_body text, p_ip inet default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, false);
  if char_length(v_body) not between 1 and 2000 then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  if not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  insert into public.admin_notes (restaurant_id, admin_user_id, admin_email, body)
  values (p_restaurant_id, v_admin.user_id,
    coalesce((select u.email from auth.users u where u.id = v_admin.user_id), ''), v_body)
  returning id into v_id;
  perform public.write_admin_audit(v_admin, 'note_added', p_restaurant_id, null, null, null, null,
    jsonb_build_object('noteId', v_id), p_ip);
end
$$;

-- Owner: deactivate or reactivate a staff member (never the owner). Reactivating counts against max_staff.
create function public.admin_set_staff_active(
  p_admin_id uuid, p_staff_id uuid, p_active boolean, p_reason text, p_ip inet default null
) returns void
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
end
$$;

-- The checks before Auth-API work on a staff login: 'password' (any admin; staff with a mobile login, not the owner)
-- or 'release' (owner admins; the account must be deactivated first; its claimed help calls are reopened before the
-- login is deleted). Returns what the server needs.
create function public.admin_staff_target(p_admin_id uuid, p_staff_id uuid, p_purpose text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_staff public.staff;
begin
  if p_purpose is null or p_purpose not in ('password', 'release') then
    raise exception 'invalid_purpose' using errcode = '22023';
  end if;
  perform public.admin_actor(p_admin_id, p_purpose = 'release');
  select * into v_staff from public.staff where id = p_staff_id;
  if not found then
    raise exception 'staff_not_found' using errcode = 'P0002';
  end if;
  if v_staff.is_owner then
    raise exception 'staff_is_owner' using errcode = 'P0001';
  end if;
  if v_staff.phone is null then
    raise exception 'staff_has_no_phone' using errcode = 'P0001';
  end if;
  if p_purpose = 'release' and v_staff.active then
    raise exception 'staff_still_active' using errcode = 'P0001';
  end if;
  if p_purpose = 'release' then
    -- The login is deleted next (the staff row cascades): reopen any call still claimed by this member first,
    -- so it escalates again (deactivating already does this; this covers a claim made in between).
    update public.help_calls set status = 'open', claimed_by = null, claimed_at = null
    where claimed_by = p_staff_id and status = 'claimed';
  end if;
  return jsonb_build_object('staffId', v_staff.id, 'userId', v_staff.user_id, 'restaurantId', v_staff.restaurant_id,
    'name', v_staff.name, 'phone', v_staff.phone, 'role', v_staff.role);
end
$$;

-- Any admin, after the Auth API set a temporary password: force a change at next login, and log it.
create function public.admin_flag_staff_password_reset(
  p_admin_id uuid, p_staff_id uuid, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_target jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, false);
  v_reason := public.admin_check_reason(p_reason);
  v_target := public.admin_staff_target(p_admin_id, p_staff_id, 'password');
  update public.staff set must_change_password = true where id = p_staff_id;
  perform public.write_admin_audit(v_admin, 'staff_password_reset', (v_target->>'restaurantId')::uuid,
    (v_target->>'userId')::uuid, v_target->>'name', v_reason, null, null, p_ip);
end
$$;

-- Owner: sign out every user of a restaurant (owner included). Refresh tokens go with their sessions; an access
-- token already issued keeps working for RLS reads until it expires (≤ 1 hour), but getUser() refuses it.
create function public.admin_sign_out_restaurant(
  p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_ip inet default null
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_count int;
  v_push int;
  v_shift int;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  delete from auth.sessions a
  using public.staff s
  where s.restaurant_id = p_restaurant_id and a.user_id = s.user_id;
  get diagnostics v_count = row_count;
  -- Push devices are removed and everyone goes off shift, so nobody is paged or counted on duty on a revoked login.
  delete from public.push_subscriptions where restaurant_id = p_restaurant_id;
  get diagnostics v_push = row_count;
  update public.staff set on_shift = false where restaurant_id = p_restaurant_id and on_shift;
  get diagnostics v_shift = row_count;
  perform public.write_admin_audit(v_admin, 'restaurant_sessions_revoked', p_restaurant_id, null, null, v_reason, null,
    jsonb_build_object('sessions', v_count, 'pushDevices', v_push, 'offShift', v_shift), p_ip);
  return v_count;
end
$$;

-- Owner, step 1 of a permanent delete: only a closed restaurant, only with its exact name. Logs the start and
-- returns the staff logins and storage files the server must remove before step 2.
create function public.admin_begin_restaurant_delete(
  p_admin_id uuid, p_restaurant_id uuid, p_confirm_name text, p_reason text, p_ip inet default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_restaurant public.restaurants;
  v_users jsonb;
  v_objects jsonb;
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
  v_users := coalesce((
    select jsonb_agg(s.user_id order by s.created_at, s.id) from public.staff s where s.restaurant_id = p_restaurant_id
  ), '[]'::jsonb);
  v_objects := coalesce((
    select jsonb_agg(o.name order by o.name) from storage.objects o
    where o.bucket_id = 'menu-images' and o.name like p_restaurant_id::text || '/%'
  ), '[]'::jsonb);
  perform public.write_admin_audit(v_admin, 'restaurant_delete_started', p_restaurant_id, null, null, v_reason,
    jsonb_build_object('name', v_restaurant.name, 'slug', v_restaurant.slug,
      'staffLogins', jsonb_array_length(v_users), 'files', jsonb_array_length(v_objects)), null, p_ip);
  return jsonb_build_object('userIds', v_users, 'objects', v_objects);
end
$$;

-- ACCEPTED EXCEPTION (Realtime): the cascade below hard-deletes rows of Realtime-published tables (orders,
-- table_sessions, help_calls, menu_items). Their DELETE events carry only the primary key, so they leak nothing
-- another restaurant could read, and the restaurant's own staff are deleted along with it (no one is left listening).
-- Owner, step 2: log the delete (the name is read before it goes) and delete the restaurant; tables, staff rows,
-- menu, tabs, orders, help calls, push subscriptions and notes cascade. Audit entries have no foreign key and stay.
create function public.admin_finish_restaurant_delete(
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
  perform public.write_admin_audit(v_admin, 'restaurant_deleted', p_restaurant_id, null, null, v_reason,
    jsonb_build_object('name', v_restaurant.name, 'slug', v_restaurant.slug), null, p_ip);
  delete from public.restaurants where id = p_restaurant_id;
end
$$;

-- Owner: sign-ups switch, staff announcement banner and the default limits for new restaurants.
create function public.admin_update_settings(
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
  public.admin_set_restaurant_status(uuid, uuid, text, text, inet),
  public.admin_update_restaurant_profile(uuid, uuid, text, text, text, text, inet),
  public.admin_set_restaurant_limits(uuid, uuid, text, int, int, int, int, int, text, inet),
  public.admin_set_restaurant_features(uuid, uuid, boolean, boolean, text, inet),
  public.admin_add_note(uuid, uuid, text, inet),
  public.admin_set_staff_active(uuid, uuid, boolean, text, inet),
  public.admin_staff_target(uuid, uuid, text),
  public.admin_flag_staff_password_reset(uuid, uuid, text, inet),
  public.admin_sign_out_restaurant(uuid, uuid, text, inet),
  public.admin_begin_restaurant_delete(uuid, uuid, text, text, inet),
  public.admin_finish_restaurant_delete(uuid, uuid, text, inet),
  public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet)
from public, anon, authenticated;
grant execute on function
  public.admin_set_restaurant_status(uuid, uuid, text, text, inet),
  public.admin_update_restaurant_profile(uuid, uuid, text, text, text, text, inet),
  public.admin_set_restaurant_limits(uuid, uuid, text, int, int, int, int, int, text, inet),
  public.admin_set_restaurant_features(uuid, uuid, boolean, boolean, text, inet),
  public.admin_add_note(uuid, uuid, text, inet),
  public.admin_set_staff_active(uuid, uuid, boolean, text, inet),
  public.admin_staff_target(uuid, uuid, text),
  public.admin_flag_staff_password_reset(uuid, uuid, text, inet),
  public.admin_sign_out_restaurant(uuid, uuid, text, inet),
  public.admin_begin_restaurant_delete(uuid, uuid, text, text, inet),
  public.admin_finish_restaurant_delete(uuid, uuid, text, inet),
  public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet)
to service_role;
