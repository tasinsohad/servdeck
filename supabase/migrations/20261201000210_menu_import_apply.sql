-- Servdeck Plan 5: add a reviewed menu import to the menu in one transaction. The payload is checked again here
-- with the manual menu forms' limits (src/lib/menu/schemas.ts; the review screen uses the same schemas through
-- src/lib/menu-import/apply.ts), so a hand-crafted request cannot store anything the forms would refuse.

-- Internal: a JSON string, already trimmed, of p_min..p_max characters (code points, like the table checks).
create function public.menu_import_text_ok(p jsonb, p_min int, p_max int) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v text;
begin
  if p is null or jsonb_typeof(p) <> 'string' then
    return false;
  end if;
  v := p #>> '{}';
  return char_length(v) between p_min and p_max and v = btrim(v);
end
$$;

-- Internal: a whole number of poisha, 0 to ৳ 100,000 (MAX_PRICE_POISHA).
create function public.menu_import_money_ok(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or jsonb_typeof(p) <> 'number' then
    return false;
  end if;
  if (p #>> '{}') !~ '^[0-9]{1,8}$' then
    return false;
  end if;
  return (p #>> '{}')::int <= 10000000;
end
$$;

-- Internal: the whole payload's shape and limits. Each check is its own IF, so a later check never runs on a
-- value an earlier one refused (SQL does not promise left-to-right evaluation of OR).
create function public.menu_import_payload_ok(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  c jsonb;
  d jsonb;
  g jsonb;
  o jsonb;
  v_dishes int := 0;
begin
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(p -> 'categories') is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(p -> 'categories') not between 1 and 50 then
    return false;
  end if;
  for c in select value from jsonb_array_elements(p -> 'categories') loop
    if jsonb_typeof(c) <> 'object' or jsonb_typeof(c -> 'dishes') is distinct from 'array' then
      return false;
    end if;
    if jsonb_array_length(c -> 'dishes') not between 1 and 200 then
      return false;
    end if;
    if jsonb_typeof(c -> 'existingId') = 'string' then
      if (c ->> 'existingId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return false;
      end if;
    elsif jsonb_typeof(c -> 'existingId') = 'null' then
      if not public.menu_import_text_ok(c -> 'nameEn', 1, 60) or not public.menu_import_text_ok(c -> 'nameBn', 0, 60) then
        return false;
      end if;
    else
      return false;
    end if;
    for d in select value from jsonb_array_elements(c -> 'dishes') loop
      v_dishes := v_dishes + 1;
      if jsonb_typeof(d) <> 'object' or jsonb_typeof(d -> 'groups') is distinct from 'array' then
        return false;
      end if;
      if not public.menu_import_text_ok(d -> 'nameEn', 1, 80) or not public.menu_import_text_ok(d -> 'nameBn', 0, 80)
         or not public.menu_import_text_ok(d -> 'descriptionEn', 0, 300)
         or not public.menu_import_text_ok(d -> 'descriptionBn', 0, 300)
         or not public.menu_import_money_ok(d -> 'price')
         or jsonb_array_length(d -> 'groups') > 10 then
        return false;
      end if;
      for g in select value from jsonb_array_elements(d -> 'groups') loop
        if jsonb_typeof(g) <> 'object' or jsonb_typeof(g -> 'options') is distinct from 'array' then
          return false;
        end if;
        if not public.menu_import_text_ok(g -> 'nameEn', 1, 60) or not public.menu_import_text_ok(g -> 'nameBn', 0, 60)
           or jsonb_typeof(g -> 'minSelect') is distinct from 'number'
           or jsonb_typeof(g -> 'maxSelect') is distinct from 'number'
           or jsonb_array_length(g -> 'options') not between 1 and 30 then
          return false;
        end if;
        if (g ->> 'minSelect') !~ '^[0-9]{1,2}$' or (g ->> 'maxSelect') !~ '^[0-9]{1,2}$' then
          return false;
        end if;
        if (g ->> 'minSelect')::int > 20 or (g ->> 'maxSelect')::int not between 1 and 20
           or (g ->> 'minSelect')::int > (g ->> 'maxSelect')::int
           or (g ->> 'minSelect')::int > jsonb_array_length(g -> 'options') then
          return false;
        end if;
        for o in select value from jsonb_array_elements(g -> 'options') loop
          if jsonb_typeof(o) <> 'object' then
            return false;
          end if;
          if not public.menu_import_text_ok(o -> 'nameEn', 1, 60) or not public.menu_import_text_ok(o -> 'nameBn', 0, 60)
             or not public.menu_import_money_ok(o -> 'priceDelta') then
            return false;
          end if;
        end loop;
      end loop;
    end loop;
  end loop;
  return v_dishes <= 500;
end
$$;

revoke execute on function
  public.menu_import_text_ok(jsonb, int, int),
  public.menu_import_money_ok(jsonb),
  public.menu_import_payload_ok(jsonb)
from public, anon, authenticated, service_role;

-- Managers: add the reviewed import to the menu. Locks the import first, so a double click waits and is refused.
-- New categories go after the existing ones; dishes go after the category's own; options keep their order.
-- Dishes are available and have no photo. One call, one transaction: any refusal adds nothing.
create function public.apply_menu_import(p_import_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.menu_import_status;
  v_paths text[];
  v_staff_id uuid;
  v_max_dishes int;
  v_new_dishes int;
  v_new_categories int := 0;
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

  return jsonb_build_object('categories', v_new_categories, 'dishes', v_new_dishes, 'imagePaths', to_jsonb(v_paths));
end
$$;
revoke execute on function public.apply_menu_import(uuid, jsonb) from public, anon, service_role;
grant execute on function public.apply_menu_import(uuid, jsonb) to authenticated;
