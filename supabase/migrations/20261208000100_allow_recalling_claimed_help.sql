-- Allow guests to call a waiter / ask for water or the bill again even if an earlier claimed call
-- was never manually marked "Done" by staff. Still deduplicates rapid taps while a call is still 'open'.

drop index if exists public.help_calls_one_active_per_type;

create unique index help_calls_one_active_per_type on public.help_calls (session_id, type)
  where status = 'open';

create or replace function public.call_help(p_code text, p_type text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_type public.help_call_type;
  v_table_id uuid;
  v_restaurant_id uuid;
  v_label text;
  v_session_id uuid;
  v_call public.help_calls%rowtype;
  v_duplicate boolean := false;
  v_recent int;
  v_last timestamptz;
begin
  if p_type is null or p_type not in ('waiter', 'bill', 'water') then
    raise exception 'invalid_type' using errcode = '22023';
  end if;
  v_type := p_type::public.help_call_type;

  -- Lock the table, as place_order does.
  select t.id, t.restaurant_id, t.label into v_table_id, v_restaurant_id, v_label
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  v_session_id := public.join_or_open_tab(v_table_id, v_restaurant_id);

  -- A repeated tap while the same kind of call is still waiting to be picked up returns that open call.
  -- Once picked up ('claimed'), a guest can call again even if staff haven't tapped "Done".
  select c.* into v_call from public.help_calls c
  where c.session_id = v_session_id and c.type = v_type and c.status = 'open';
  if found then
    v_duplicate := true;
  else
    -- Cooldown per tab: 20 seconds between calls, 6 calls per 10 minutes.
    select count(*), max(c.created_at) into v_recent, v_last
    from public.help_calls c
    where c.session_id = v_session_id and c.created_at > now() - interval '10 minutes';
    if v_last is not null and v_last > now() - interval '20 seconds' then
      raise exception 'help_too_soon' using errcode = 'P0001';
    end if;
    if v_recent >= 6 then
      raise exception 'help_rate_limited' using errcode = 'P0001';
    end if;

    -- Finish any prior claimed call of the same type cleanly so the guest and floor don't see duplicates.
    update public.help_calls
    set status = 'done', done_at = now()
    where session_id = v_session_id and type = v_type and status = 'claimed';

    insert into public.help_calls (restaurant_id, session_id, table_id, type)
    values (v_restaurant_id, v_session_id, v_table_id, v_type)
    returning * into v_call;
  end if;

  return jsonb_build_object(
    'call', jsonb_build_object(
      'id', v_call.id, 'type', v_call.type, 'status', v_call.status, 'createdAt', v_call.created_at,
      'claimedAt', v_call.claimed_at, 'doneAt', v_call.done_at
    ),
    'duplicate', v_duplicate,
    'restaurantId', v_restaurant_id,
    'tableLabel', v_label
  );
end
$$;
revoke execute on function public.call_help(text, text) from public, anon, authenticated;
grant execute on function public.call_help(text, text) to service_role;
