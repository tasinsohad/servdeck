-- Part 10: QR code styles and card text. One design per restaurant, checked in the app by src/lib/qr/style.ts
-- (null = the Servdeck default). Managers save it only through save_qr_style, which keeps "Powered by Servdeck"
-- unless part 8's qr_branding_removable allows removing it. Guests never read it: anon gets no column grant.

alter table public.restaurants
  add column qr_style jsonb,
  add constraint restaurants_qr_style_shape check (
    qr_style is null or (jsonb_typeof(qr_style) = 'object' and octet_length(qr_style::text) <= 4096)
  );

-- Restaurant SELECT for staff is column-level (20261130000110). No UPDATE grant: writes go through the RPC below.
grant select (qr_style) on public.restaurants to authenticated;

create or replace function public.save_qr_style(p_restaurant_id uuid, p_style jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_removable boolean;
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  if p_style is not null and jsonb_typeof(p_style) <> 'object' then
    raise exception 'invalid_style' using errcode = '22023';
  end if;
  select r.qr_branding_removable into v_removable from public.restaurants r where r.id = p_restaurant_id;
  if p_style is not null and p_style -> 'hidePoweredBy' = 'true'::jsonb and not coalesce(v_removable, false) then
    raise exception 'branding_locked' using errcode = '42501';
  end if;
  update public.restaurants set qr_style = p_style where id = p_restaurant_id;
end
$$;
revoke execute on function public.save_qr_style(uuid, jsonb) from public, anon;
grant execute on function public.save_qr_style(uuid, jsonb) to authenticated;
