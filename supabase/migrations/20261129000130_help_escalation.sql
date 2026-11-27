-- Servdeck Plan 4: a help call nobody took within 2 minutes escalates, then again every 2 minutes (for at most
-- an hour: a call open that long was abandoned). pg_cron runs run_help_call_escalation() every minute. It marks
-- escalations in the database (staff screens show them through Realtime) and, when Vault holds the app's URL and
-- bearer secret, asks the app to push them (pg_net → POST <app>/api/push/escalations). Postgres cannot sign Web
-- Push messages itself, so the app sends them.
--
-- Hosted Supabase behaviour this relies on (Supabase docs: Cron, pg_net, Vault): pg_cron is created in
-- pg_catalog with its tables in schema "cron" and jobs run as the role that scheduled them; pg_net is created
-- in schema "extensions" and provides net.http_post(url, body, params, headers, timeout_milliseconds), which
-- queues the request and sends it after the transaction commits; Vault (supabase_vault) is enabled on every
-- project and vault.decrypted_secrets is readable by the postgres role.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
create extension if not exists pg_net with schema extensions;

-- Internal: escalate every open call that has waited 2 minutes since it was made or last escalated.
create function public.escalate_help_calls()
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  update public.help_calls c
  set escalated_at = now(), escalation_count = c.escalation_count + 1
  where c.status = 'open'
    and coalesce(c.escalated_at, c.created_at) <= now() - interval '2 minutes'
    and c.created_at > now() - interval '1 hour'
    and exists (select 1 from public.restaurants r where r.id = c.restaurant_id and r.status = 'active');
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- Internal: the cron job. Escalates, then asks the app to push whatever has not been pushed yet. Without the
-- Vault secrets (dev: hosted Supabase cannot reach localhost) calls still escalate; they just aren't re-pushed.
-- If the app does not answer, the next minute's run asks again until take_escalations() has taken them.
create function public.run_help_call_escalation()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  perform public.escalate_help_calls();
  if not exists (
    select 1 from public.help_calls c
    where c.status = 'open' and c.escalated_at > coalesce(c.escalation_pushed_at, '-infinity'::timestamptz)
  ) then
    return;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'servdeck_app_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'servdeck_cron_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || '/api/push/escalations',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 5000
  );
end
$$;

revoke execute on function
  public.escalate_help_calls(),
  public.run_help_call_escalation()
from public, anon, authenticated, service_role;

-- Server only (/api/push/escalations): the escalations nobody has pushed yet, with who to push them to. Marks
-- them pushed in the same statement; concurrent callers skip rows another caller is taking, and the condition is
-- re-checked on the locked row, so an escalation is never returned twice.
create function public.take_escalations()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  with taken as (
    update public.help_calls c
    set escalation_pushed_at = c.escalated_at
    where c.id in (
      select p.id from public.help_calls p
      where p.status = 'open' and p.escalated_at > coalesce(p.escalation_pushed_at, '-infinity'::timestamptz)
      for update skip locked
    )
      and c.status = 'open'
      and c.escalated_at > coalesce(c.escalation_pushed_at, '-infinity'::timestamptz)
    returning c.id, c.restaurant_id, c.table_id, c.type, c.escalation_count, c.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'callId', k.id,
    'restaurantId', k.restaurant_id,
    'tableLabel', t.label,
    'type', k.type,
    'escalationCount', k.escalation_count,
    'createdAt', k.created_at,
    'recipients', public.push_recipients(k.restaurant_id, 'floor')
  ) order by k.created_at, k.id), '[]'::jsonb)
  into v_result
  from taken k
  join public.tables t on t.id = k.table_id;
  return v_result;
end
$$;
revoke execute on function public.take_escalations() from public, anon, authenticated;
grant execute on function public.take_escalations() to service_role;

-- Every minute. cron.schedule() with a job name replaces an existing job of that name.
select cron.schedule('servdeck-escalate-help-calls', '* * * * *', 'select public.run_help_call_escalation()');
