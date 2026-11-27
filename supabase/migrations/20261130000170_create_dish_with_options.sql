-- Add dish creates the dish, its option groups and their options in one transaction (the Add dish form on /app/menu).
-- Errors: 42501 not_allowed | restaurant_inactive (acting_staff_id), 22023 invalid_input, 23503 (category of another
-- restaurant: composite foreign key), P0001 limit_dishes (the dish-limit trigger; src/lib/limits.ts words it).
-- The photo is uploaded by the app after this returns the dish id.

create function public.create_dish_with_options(p_restaurant_id uuid, p_dish jsonb, p_groups jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_item_id uuid;
  v_sort int;
  v_group jsonb;
  v_option jsonb;
  v_group_id uuid;
  v_group_no int := 0;
  v_option_no int;
  v_min int;
  v_max int;
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);

  -- Shapes (the table checks would also refuse bad lengths and ranges, but with no useful message)
  if p_dish is null or jsonb_typeof(p_dish) is distinct from 'object'
     or jsonb_typeof(p_dish -> 'category_id') is distinct from 'string'
     or jsonb_typeof(p_dish -> 'name_en') is distinct from 'string' or char_length(p_dish ->> 'name_en') not between 1 and 80
     or jsonb_typeof(p_dish -> 'name_bn') is distinct from 'string' or char_length(p_dish ->> 'name_bn') > 80
     or jsonb_typeof(p_dish -> 'description_en') is distinct from 'string' or char_length(p_dish ->> 'description_en') > 300
     or jsonb_typeof(p_dish -> 'description_bn') is distinct from 'string' or char_length(p_dish ->> 'description_bn') > 300
     or jsonb_typeof(p_dish -> 'price') is distinct from 'number' or (p_dish ->> 'price') !~ '^\d{1,8}$'
     or (p_dish ->> 'price')::int > 10000000 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_groups is null or jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups) > 10 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for v_group in select * from jsonb_array_elements(p_groups) loop
    if jsonb_typeof(v_group) is distinct from 'object'
       or jsonb_typeof(v_group -> 'name_en') is distinct from 'string' or char_length(v_group ->> 'name_en') not between 1 and 60
       or jsonb_typeof(v_group -> 'name_bn') is distinct from 'string' or char_length(v_group ->> 'name_bn') > 60
       or jsonb_typeof(v_group -> 'min_select') is distinct from 'number' or (v_group ->> 'min_select') !~ '^\d{1,2}$'
       or jsonb_typeof(v_group -> 'max_select') is distinct from 'number' or (v_group ->> 'max_select') !~ '^\d{1,2}$'
       or jsonb_typeof(v_group -> 'options') is distinct from 'array' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_min := (v_group ->> 'min_select')::int;
    v_max := (v_group ->> 'max_select')::int;
    if v_min not between 0 and 20 or v_max not between 1 and 20 or v_min > v_max
       or jsonb_array_length(v_group -> 'options') not between greatest(v_min, 1) and 30 then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    for v_option in select * from jsonb_array_elements(v_group -> 'options') loop
      if jsonb_typeof(v_option) is distinct from 'object'
         or jsonb_typeof(v_option -> 'name_en') is distinct from 'string' or char_length(v_option ->> 'name_en') not between 1 and 60
         or jsonb_typeof(v_option -> 'name_bn') is distinct from 'string' or char_length(v_option ->> 'name_bn') > 60
         or jsonb_typeof(v_option -> 'price_delta') is distinct from 'number' or (v_option ->> 'price_delta') !~ '^\d{1,8}$'
         or (v_option ->> 'price_delta')::int > 10000000 then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
    end loop;
  end loop;

  -- Last in its category, as addDish always did; two adds at once may share a sort value, which the list tolerates
  select coalesce(max(i.sort), -1) + 1 into v_sort
  from public.menu_items i
  where i.restaurant_id = p_restaurant_id and i.category_id = (p_dish ->> 'category_id')::uuid;

  insert into public.menu_items (restaurant_id, category_id, name_en, name_bn, description_en, description_bn, price, sort)
  values (p_restaurant_id, (p_dish ->> 'category_id')::uuid, p_dish ->> 'name_en', p_dish ->> 'name_bn',
          p_dish ->> 'description_en', p_dish ->> 'description_bn', (p_dish ->> 'price')::int, v_sort)
  returning id into v_item_id;

  for v_group in select * from jsonb_array_elements(p_groups) loop
    insert into public.option_groups (restaurant_id, item_id, name_en, name_bn, min_select, max_select, sort)
    values (p_restaurant_id, v_item_id, v_group ->> 'name_en', v_group ->> 'name_bn',
            (v_group ->> 'min_select')::int, (v_group ->> 'max_select')::int, v_group_no)
    returning id into v_group_id;
    v_group_no := v_group_no + 1;
    v_option_no := 0;
    for v_option in select * from jsonb_array_elements(v_group -> 'options') loop
      insert into public.options (restaurant_id, group_id, name_en, name_bn, price_delta, sort)
      values (p_restaurant_id, v_group_id, v_option ->> 'name_en', v_option ->> 'name_bn',
              (v_option ->> 'price_delta')::int, v_option_no);
      v_option_no := v_option_no + 1;
    end loop;
  end loop;

  return v_item_id;
end
$$;

revoke execute on function public.create_dish_with_options(uuid, jsonb, jsonb) from public, anon, service_role;
grant execute on function public.create_dish_with_options(uuid, jsonb, jsonb) to authenticated;
