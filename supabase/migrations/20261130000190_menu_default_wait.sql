-- The customer menu also carries the restaurant's default wait (shown as "Average wait" in the header).
create or replace function public.get_menu_by_qr(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'table', jsonb_build_object('id', t.id, 'label', t.label),
    'restaurant', jsonb_build_object(
      'id', r.id, 'name', r.name, 'logoPath', r.logo_path, 'orderingPaused', r.ordering_paused,
      'defaultWaitMinutes', r.default_wait_minutes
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
