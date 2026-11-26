-- Servdeck Plan 2: menu (categories, dishes, option groups, options), menu images, customer menu RPC.
-- Money is integer poisha (1 taka = 100 poisha). Text has an English and a Bangla column; Bangla may be ''.

create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name_en text not null check (char_length(name_en) between 1 and 60),
  name_bn text not null default '' check (char_length(name_bn) <= 60),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id)
);
create index menu_categories_restaurant_idx on public.menu_categories (restaurant_id, sort);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category_id uuid not null,
  name_en text not null check (char_length(name_en) between 1 and 80),
  name_bn text not null default '' check (char_length(name_bn) <= 80),
  description_en text not null default '' check (char_length(description_en) <= 300),
  description_bn text not null default '' check (char_length(description_bn) <= 300),
  price int not null check (price between 0 and 10000000),
  photo_path text,
  available boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  constraint menu_items_photo_in_restaurant_folder
    check (photo_path is null or photo_path like restaurant_id::text || '/items/%'),
  -- Same-restaurant category. NO ACTION (checked at statement end) refuses deleting a category that
  -- still has dishes, yet lets a restaurant delete cascade through both tables.
  foreign key (category_id, restaurant_id) references public.menu_categories (id, restaurant_id)
);
create index menu_items_category_idx on public.menu_items (category_id, sort);
create index menu_items_restaurant_idx on public.menu_items (restaurant_id);

create table public.option_groups (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  item_id uuid not null,
  name_en text not null check (char_length(name_en) between 1 and 60),
  name_bn text not null default '' check (char_length(name_bn) <= 60),
  min_select int not null default 0 check (min_select between 0 and 20),
  max_select int not null default 1 check (max_select between 1 and 20),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  constraint option_groups_min_le_max check (min_select <= max_select),
  foreign key (item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade
);
create index option_groups_item_idx on public.option_groups (item_id, sort);

create table public.options (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  group_id uuid not null,
  name_en text not null check (char_length(name_en) between 1 and 60),
  name_bn text not null default '' check (char_length(name_bn) <= 60),
  price_delta int not null default 0 check (price_delta between 0 and 10000000),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (group_id, restaurant_id) references public.option_groups (id, restaurant_id) on delete cascade
);
create index options_group_idx on public.options (group_id, sort);

-- Logos live in the restaurant's own folder of the menu-images bucket.
alter table public.restaurants
  add constraint restaurants_logo_in_restaurant_folder
  check (logo_path is null or logo_path like id::text || '/logo/%');

-- Row Level Security: staff read their restaurant's menu, managers change it.
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.option_groups enable row level security;
alter table public.options enable row level security;

create policy "staff read menu categories" on public.menu_categories
  for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "manager adds menu categories" on public.menu_categories
  for insert to authenticated with check (public.is_manager_of(restaurant_id));
create policy "manager updates menu categories" on public.menu_categories
  for update to authenticated using (public.is_manager_of(restaurant_id)) with check (public.is_manager_of(restaurant_id));
create policy "manager deletes menu categories" on public.menu_categories
  for delete to authenticated using (public.is_manager_of(restaurant_id));

create policy "staff read dishes" on public.menu_items
  for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "manager adds dishes" on public.menu_items
  for insert to authenticated with check (public.is_manager_of(restaurant_id));
create policy "manager updates dishes" on public.menu_items
  for update to authenticated using (public.is_manager_of(restaurant_id)) with check (public.is_manager_of(restaurant_id));
create policy "manager deletes dishes" on public.menu_items
  for delete to authenticated using (public.is_manager_of(restaurant_id));

create policy "staff read option groups" on public.option_groups
  for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "manager adds option groups" on public.option_groups
  for insert to authenticated with check (public.is_manager_of(restaurant_id));
create policy "manager updates option groups" on public.option_groups
  for update to authenticated using (public.is_manager_of(restaurant_id)) with check (public.is_manager_of(restaurant_id));
create policy "manager deletes option groups" on public.option_groups
  for delete to authenticated using (public.is_manager_of(restaurant_id));

create policy "staff read options" on public.options
  for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "manager adds options" on public.options
  for insert to authenticated with check (public.is_manager_of(restaurant_id));
create policy "manager updates options" on public.options
  for update to authenticated using (public.is_manager_of(restaurant_id)) with check (public.is_manager_of(restaurant_id));
create policy "manager deletes options" on public.options
  for delete to authenticated using (public.is_manager_of(restaurant_id));

-- Customers never read these tables directly; they get the menu from get_menu_by_qr().
revoke all on public.menu_categories, public.menu_items, public.option_groups, public.options from anon;

-- Column-level limits: nobody moves menu rows between restaurants or rewrites ids and timestamps.
revoke update on public.menu_categories, public.menu_items, public.option_groups, public.options from authenticated;
grant update (name_en, name_bn, sort) on public.menu_categories to authenticated;
grant update (category_id, name_en, name_bn, description_en, description_bn, price, photo_path, available, sort)
  on public.menu_items to authenticated;
grant update (name_en, name_bn, min_select, max_select, sort) on public.option_groups to authenticated;
grant update (name_en, name_bn, price_delta, sort) on public.options to authenticated;

-- Menu images: public read (customer pages show them), managers write only under <restaurant_id>/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-images', 'menu-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- True when the caller is an active manager of the restaurant named by the object's first folder.
-- Compares text, so a folder that is not a UUID is simply refused instead of raising a cast error.
create function public.manages_storage_folder(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s
    where s.user_id = auth.uid() and s.active and s.role = 'manager'
      and s.restaurant_id::text = (storage.foldername(p_name))[1]
  )
$$;
revoke execute on function public.manages_storage_folder(text) from public, anon;
grant execute on function public.manages_storage_folder(text) to authenticated;

create policy "menu images: managers upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'menu-images' and public.manages_storage_folder(name));
create policy "menu images: managers read" on storage.objects
  for select to authenticated
  using (bucket_id = 'menu-images' and public.manages_storage_folder(name));
create policy "menu images: managers delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'menu-images' and public.manages_storage_folder(name));

-- Customer menu for one QR code, as JSON. Null unless the table is active and the restaurant is active.
-- Unavailable dishes are included (flagged) so customers see them greyed out.
create function public.get_menu_by_qr(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'table', jsonb_build_object('id', t.id, 'label', t.label),
    'restaurant', jsonb_build_object(
      'id', r.id, 'name', r.name, 'logoPath', r.logo_path, 'orderingPaused', r.ordering_paused
    ),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'nameEn', c.name_en, 'nameBn', c.name_bn,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'nameEn', i.name_en, 'nameBn', i.name_bn,
            'descriptionEn', i.description_en, 'descriptionBn', i.description_bn,
            'price', i.price, 'photoPath', i.photo_path, 'available', i.available,
            'groups', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', g.id, 'nameEn', g.name_en, 'nameBn', g.name_bn,
                'minSelect', g.min_select, 'maxSelect', g.max_select,
                'options', coalesce((
                  select jsonb_agg(jsonb_build_object(
                    'id', o.id, 'nameEn', o.name_en, 'nameBn', o.name_bn, 'priceDelta', o.price_delta
                  ) order by o.sort, o.created_at, o.id)
                  from public.options o where o.group_id = g.id
                ), '[]'::jsonb)
              ) order by g.sort, g.created_at, g.id)
              from public.option_groups g where g.item_id = i.id
            ), '[]'::jsonb)
          ) order by i.sort, i.created_at, i.id)
          from public.menu_items i where i.category_id = c.id
        ), '[]'::jsonb)
      ) order by c.sort, c.created_at, c.id)
      from public.menu_categories c where c.restaurant_id = r.id
    ), '[]'::jsonb)
  )
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
$$;
revoke execute on function public.get_menu_by_qr(text) from public;
grant execute on function public.get_menu_by_qr(text) to anon, authenticated;
