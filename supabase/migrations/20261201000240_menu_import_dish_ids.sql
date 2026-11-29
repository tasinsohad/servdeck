-- AI menu import: apply_menu_import() also returns the new dishes' ids, in the payload's order (categories, then
-- their dishes), so the review screen can upload the photos the manager picked for each dish once they exist.
-- Same body as 20261201000210_menu_import_apply.sql apart from v_dish_ids; create or replace keeps its grants.

create or replace function public.apply_menu_import(p_import_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.menu_import_status;
  v_paths text[];
  v_staff_id uuid;
  v_max_dishes int;
  v_new_dishes int;
  v_new_categories int := 0;
  v_dish_ids uuid[] := array[]::uuid[];
  v_cat jsonb;
  v_dish jsonb;
  v_group jsonb;
  v_group_sort bigint;
  v_cat_id uuid;
  v_dish_id uuid;
  v_group_id uuid;
  v_cat_sort int;
  v_dish_sort int;
begin
  select m.restaurant_id, m.status, m.image_paths into v_restaurant_id, v_status, v_paths
  from public.menu_imports m where m.id = p_import_id
  for update;
  if v_restaurant_id is null then
    raise exception 'import_not_found';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager']::public.staff_role[]);
  if v_status = 'applied' then
    raise exception 'import_already_applied';
  end if;
  if v_status <> 'ready' then
    raise exception 'import_wrong_status';
  end if;
  if not public.menu_import_payload_ok(p_payload) then
    raise exception 'invalid_import';
  end if;

  -- The plan's dish limit for the whole import at once (the per-row trigger would stop halfway with the same error).
  select coalesce(sum(jsonb_array_length(c.value -> 'dishes')), 0)::int into v_new_dishes
  from jsonb_array_elements(p_payload -> 'categories') as c;
  select r.max_dishes into v_max_dishes from public.restaurants r where r.id = v_restaurant_id;
  if (select count(*) from public.menu_items i where i.restaurant_id = v_restaurant_id) + v_new_dishes > v_max_dishes then
    raise exception 'limit_dishes' using detail = v_max_dishes::text;
  end if;

  select coalesce(max(c.sort), -1) into v_cat_sort from public.menu_categories c where c.restaurant_id = v_restaurant_id;

  for v_cat in select value from jsonb_array_elements(p_payload -> 'categories') loop
    if jsonb_typeof(v_cat -> 'existingId') = 'string' then
      v_cat_id := null;
      select c.id into v_cat_id from public.menu_categories c
      where c.id = (v_cat ->> 'existingId')::uuid and c.restaurant_id = v_restaurant_id;
      if v_cat_id is null then
        raise exception 'invalid_import' using detail = 'category';
      end if;
    else
      v_cat_sort := v_cat_sort + 1;
      insert into public.menu_categories (restaurant_id, name_en, name_bn, sort)
      values (v_restaurant_id, v_cat ->> 'nameEn', v_cat ->> 'nameBn', v_cat_sort)
      returning id into v_cat_id;
      v_new_categories := v_new_categories + 1;
    end if;

    select coalesce(max(i.sort), -1) into v_dish_sort from public.menu_items i where i.category_id = v_cat_id;
    for v_dish in select value from jsonb_array_elements(v_cat -> 'dishes') loop
      v_dish_sort := v_dish_sort + 1;
      insert into public.menu_items (
        restaurant_id, category_id, name_en, name_bn, description_en, description_bn, price, available, sort
      ) values (
        v_restaurant_id, v_cat_id, v_dish ->> 'nameEn', v_dish ->> 'nameBn', v_dish ->> 'descriptionEn',
        v_dish ->> 'descriptionBn', (v_dish ->> 'price')::int, true, v_dish_sort
      )
      returning id into v_dish_id;
      v_dish_ids := v_dish_ids || v_dish_id;

      for v_group, v_group_sort in
        select value, ordinality - 1 from jsonb_array_elements(v_dish -> 'groups') with ordinality
      loop
        insert into public.option_groups (restaurant_id, item_id, name_en, name_bn, min_select, max_select, sort)
        values (v_restaurant_id, v_dish_id, v_group ->> 'nameEn', v_group ->> 'nameBn',
                (v_group ->> 'minSelect')::int, (v_group ->> 'maxSelect')::int, v_group_sort::int)
        returning id into v_group_id;
        insert into public.options (restaurant_id, group_id, name_en, name_bn, price_delta, sort)
        select v_restaurant_id, v_group_id, o.value ->> 'nameEn', o.value ->> 'nameBn',
               (o.value ->> 'priceDelta')::int, (o.ordinality - 1)::int
        from jsonb_array_elements(v_group -> 'options') with ordinality as o;
      end loop;
    end loop;
  end loop;

  update public.menu_imports
  set status = 'applied', applied_at = now(), applied_by = v_staff_id, dishes_added = v_new_dishes
  where id = p_import_id;

  return jsonb_build_object('categories', v_new_categories, 'dishes', v_new_dishes, 'imagePaths', to_jsonb(v_paths),
    'dishIds', to_jsonb(v_dish_ids));
end
$$;
revoke execute on function public.apply_menu_import(uuid, jsonb) from public, anon, service_role;
grant execute on function public.apply_menu_import(uuid, jsonb) to authenticated;
