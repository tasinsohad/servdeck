-- Servdeck Plan 5 review fixes.
--
-- 1. Import photos no longer pile up. The 30-photo upload cap of 20261201000200_menu_imports.sql counted every
--    object in the restaurant's folder, so photos left behind (a timed-out or crashed run, uploads abandoned before
--    the import started, old drafts) eventually blocked every upload. The cap now counts only photos an import still
--    needs (pending, processing or ready) and photos uploaded in the last hour (an import being put together). The
--    server removes the rest lazily: menu_import_stale_objects() lists them, src/lib/ai/import-cleanup.ts deletes them
--    through the Storage API (service role) when a manager uploads or starts an import.
-- 2. The saved API key is bound to the provider and base-URL host it was saved for: ai_runtime_config() never hands a
--    key to another provider or host (an Anthropic key is never sent to api.openai.com or a custom server after the
--    owner switches provider), and the settings page says which provider the saved key is for.
-- 3. ai_import_ready(): whether AI import can run, without decrypting the key (pages and upload checks use it; only
--    the reader and "Test connection" read the key through ai_runtime_config()).

-- 1. Import photos ------------------------------------------------------------------------------------------------

-- Same rules as 20261201000200's version apart from what the 30-photo cap counts.
create or replace function public.can_upload_menu_import(p_name text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/imports/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    return false;
  end if;
  if not public.manages_storage_folder(p_name) then
    return false;
  end if;
  v_restaurant_id := split_part(p_name, '/', 1)::uuid;
  if not public.ai_import_allowed(v_restaurant_id) then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('servdeck:menu-imports:' || v_restaurant_id::text, 0));
  return (
    select count(*) from storage.objects o
    where o.bucket_id = 'menu-imports' and o.name like v_restaurant_id::text || '/%'
      and (o.created_at > now() - interval '1 hour'
        or exists (
          select 1 from public.menu_imports m
          where m.restaurant_id = v_restaurant_id and m.status in ('pending', 'processing', 'ready')
            and o.name = any (m.image_paths)))
  ) < 30;
end
$$;

-- Server only: this restaurant's import photos that nothing needs any more — no pending, processing or ready import
-- uses them and they are over an hour old (so an upload still being put into an import is never listed). At most 100
-- per call; the server removes them through the Storage API (a direct delete on storage.objects would leave the
-- files behind).
create function public.menu_import_stale_objects(p_restaurant_id uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.name order by s.name), '{}'::text[])
  from (
    select o.name
    from storage.objects o
    where o.bucket_id = 'menu-imports' and o.name like p_restaurant_id::text || '/%'
      and o.created_at <= now() - interval '1 hour'
      and not exists (
        select 1 from public.menu_imports m
        where m.restaurant_id = p_restaurant_id and m.status in ('pending', 'processing', 'ready')
          and o.name = any (m.image_paths))
    order by o.name
    limit 100
  ) s
$$;
revoke execute on function public.menu_import_stale_objects(uuid) from public, anon, authenticated;
grant execute on function public.menu_import_stale_objects(uuid) to service_role;

-- 2. The key belongs to one provider and host ---------------------------------------------------------------------

alter table public.ai_settings
  add column key_provider text
    check (key_provider in ('anthropic', 'openai', 'google', 'nvidia', 'openrouter', 'xai', 'custom')),
  add column key_host text check (char_length(key_host) between 1 and 300);

-- Internal: the host a provider's requests go to — the base URL's host, else the provider's default (the same
-- defaults as src/lib/ai/providers/registry.ts). Lowercase, port included when the URL names one.
create function public.ai_key_host(p_provider text, p_base_url text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(
    lower(substring(p_base_url from '^https://([^/?#]+)')),
    case p_provider
      when 'anthropic' then 'api.anthropic.com'
      when 'openai' then 'api.openai.com'
      when 'google' then 'generativelanguage.googleapis.com'
      when 'nvidia' then 'integrate.api.nvidia.com'
      when 'openrouter' then 'openrouter.ai'
      when 'xai' then 'api.x.ai'
    end)
$$;
revoke execute on function public.ai_key_host(text, text) from public, anon, authenticated, service_role;

-- Internal: a key is saved, but for another provider or host than the settings now name.
create function public.ai_key_mismatch(a public.ai_settings) returns boolean
language sql stable set search_path = '' as $$
  select a.key_secret_id is not null
    and (a.key_provider is distinct from a.provider
      or a.key_host is distinct from public.ai_key_host(a.provider, a.base_url))
$$;
revoke execute on function public.ai_key_mismatch(public.ai_settings) from public, anon, authenticated, service_role;

-- A key saved before this migration was saved for the settings it has been used with since.
update public.ai_settings
set key_provider = provider, key_host = public.ai_key_host(provider, base_url)
where id and key_secret_id is not null;

-- Same body as 20261201000215_ai_provider_settings.sql apart from key_provider / key_host.
create or replace function public.admin_set_ai_key(p_admin_id uuid, p_key text, p_reason text, p_ip inet default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_key text := btrim(coalesce(p_key, ''));
  v_secret_id uuid;
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if char_length(v_key) not between 10 and 500 or v_key !~ '^[!-~]+$' then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;
  perform 1 from public.ai_settings where id for update;
  v_before := public.ai_settings_audit();
  select s.id into v_secret_id from vault.secrets s where s.name = 'servdeck_ai_key';
  if v_secret_id is null then
    v_secret_id := vault.create_secret(v_key, 'servdeck_ai_key', 'Servdeck AI menu import API key');
  else
    perform vault.update_secret(v_secret_id, v_key);
  end if;
  -- The key is for the provider and host saved right now; switching either later stops it from being sent.
  update public.ai_settings
  set key_secret_id = v_secret_id, key_last4 = right(v_key, 4),
      key_provider = provider, key_host = public.ai_key_host(provider, base_url),
      updated_at = now(), updated_by = p_admin_id
  where id;
  perform public.write_admin_audit(v_admin, 'ai_key_saved', null, null, null, v_reason, v_before,
    public.ai_settings_audit(), p_ip);
end
$$;

-- Same body as 20261201000215_ai_provider_settings.sql apart from key_provider / key_host.
create or replace function public.admin_clear_ai_key(p_admin_id uuid, p_reason text, p_ip inet default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  perform 1 from public.ai_settings where id for update;
  v_before := public.ai_settings_audit();
  delete from vault.secrets s
  where s.name = 'servdeck_ai_key' or s.id = (select a.key_secret_id from public.ai_settings a where a.id);
  update public.ai_settings
  set key_secret_id = null, key_last4 = null, key_provider = null, key_host = null,
      updated_at = now(), updated_by = p_admin_id
  where id;
  perform public.write_admin_audit(v_admin, 'ai_key_removed', null, null, null, v_reason, v_before,
    public.ai_settings_audit(), p_ip);
end
$$;

-- Server only (src/lib/ai/config.ts): the settings with the decrypted key — null when none is saved or when it was
-- saved for another provider or host (keyMismatch). The key is not even decrypted then.
create or replace function public.ai_runtime_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', a.enabled, 'provider', a.provider, 'model', a.model, 'baseUrl', a.base_url,
    'keyProvider', a.key_provider, 'keyMismatch', public.ai_key_mismatch(a),
    'key', case when public.ai_key_mismatch(a) then null
      else (select d.decrypted_secret from vault.decrypted_secrets d where d.id = a.key_secret_id) end)
  from public.ai_settings a
  where a.id
$$;

-- 3. Server only (src/lib/ai/config.ts aiMode()): the settings and whether a usable key is saved, never the key.
create function public.ai_import_ready() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', a.enabled, 'provider', a.provider, 'model', a.model, 'baseUrl', a.base_url,
    'keyReady', a.key_secret_id is not null and not public.ai_key_mismatch(a)
      and exists (select 1 from vault.secrets s where s.id = a.key_secret_id))
  from public.ai_settings a
  where a.id
$$;
revoke execute on function public.ai_import_ready() from public, anon, authenticated;
grant execute on function public.ai_import_ready() to service_role;

-- The settings page learns which provider the saved key is for and whether it still fits (no secret).
-- Same body as 20261201000215_ai_provider_settings.sql apart from keyProvider / keyMismatch.
create or replace function public.admin_get_settings()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'signupsOpen', s.signups_open,
    'bannerEnabled', s.banner_enabled,
    'bannerTextEn', s.banner_text_en,
    'defaults', jsonb_build_object(
      'maxTables', s.default_max_tables, 'maxStaff', s.default_max_staff, 'maxDishes', s.default_max_dishes,
      'storageMb', s.default_storage_mb, 'aiImportsPerMonth', s.default_ai_imports_per_month),
    'updatedAt', s.updated_at,
    'ai', (
      select jsonb_build_object(
        'enabled', a.enabled, 'provider', a.provider, 'model', a.model, 'baseUrl', a.base_url,
        'keySaved', a.key_secret_id is not null, 'keyLast4', a.key_last4,
        'keyProvider', a.key_provider, 'keyMismatch', public.ai_key_mismatch(a),
        'updatedAt', a.updated_at)
      from public.ai_settings a where a.id))
  from public.platform_settings s
  where s.id
$$;
