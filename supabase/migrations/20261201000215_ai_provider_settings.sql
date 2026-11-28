-- Servdeck Plan 5, Addendum A: AI provider settings in the admin panel. One row: the platform-wide AI import switch
-- (off until an owner turns it on), the provider, model and base URL, and the API key — stored encrypted in
-- Supabase Vault (secret name servdeck_ai_key), never in a normal column, never returned by admin_get_settings()
-- and never written to the audit log. Only owner admins change it (service-role RPCs below); only the server reads
-- the decrypted key (ai_runtime_config, service role only).

create table public.ai_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  provider text not null default 'anthropic'
    check (provider in ('anthropic', 'openai', 'google', 'nvidia', 'openrouter', 'xai', 'custom')),
  model text check (char_length(model) between 1 and 120 and model = btrim(model)),
  base_url text check (char_length(base_url) <= 300 and base_url ~ '^https://[^\s/?#]+[^\s]*$'),
  key_secret_id uuid,
  key_last4 text check (char_length(key_last4) = 4),
  updated_at timestamptz not null default now(),
  updated_by uuid -- no foreign key: the row outlives its editor's admin account
);
insert into public.ai_settings (id) values (true);
alter table public.ai_settings enable row level security;
revoke all on public.ai_settings from public, anon, authenticated, service_role;

-- Internal: what the AI-settings audit rows (and nothing else) record. Never key material or the secret id.
create function public.ai_settings_audit() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', a.enabled, 'provider', a.provider, 'model', a.model, 'baseUrlSet', a.base_url is not null,
    'keySet', a.key_secret_id is not null, 'keyLast4', a.key_last4)
  from public.ai_settings a
  where a.id
$$;
revoke execute on function public.ai_settings_audit() from public, anon, authenticated, service_role;

-- AI import needs both switches: Servdeck's platform switch and the restaurant's own (Plan 6).
-- (Replaces 20261201000200's version; create_menu_import, get_menu_import_quota and the upload rule use it.)
create or replace function public.ai_import_allowed(p_restaurant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.enabled from public.ai_settings a where a.id), false)
     and coalesce((select r.ai_import_enabled from public.restaurants r where r.id = p_restaurant_id), false)
$$;

-- Owner admins: the switch, provider, model and base URL (empty text = none). A custom provider needs a base URL.
-- Errors: 42501 not_admin | owner_only, 22023 invalid_reason | invalid_ai_settings.
create function public.admin_set_ai_settings(
  p_admin_id uuid, p_enabled boolean, p_provider text, p_model text, p_base_url text, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_model text := nullif(btrim(coalesce(p_model, '')), '');
  v_base_url text := nullif(btrim(coalesce(p_base_url, '')), '');
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_enabled is null
     or p_provider is null
     or p_provider not in ('anthropic', 'openai', 'google', 'nvidia', 'openrouter', 'xai', 'custom')
     or char_length(v_model) > 120
     or (v_base_url is not null and (char_length(v_base_url) > 300 or v_base_url !~ '^https://[^\s/?#]+[^\s]*$'))
     or (p_provider = 'custom' and v_base_url is null) then
    raise exception 'invalid_ai_settings' using errcode = '22023';
  end if;
  perform 1 from public.ai_settings where id for update;
  v_before := public.ai_settings_audit();
  update public.ai_settings
  set enabled = p_enabled, provider = p_provider, model = v_model, base_url = v_base_url,
      updated_at = now(), updated_by = p_admin_id
  where id;
  perform public.write_admin_audit(v_admin, 'ai_settings_updated', null, null, null, v_reason, v_before,
    public.ai_settings_audit(), p_ip);
end
$$;

-- Owner admins: save (or replace) the API key in Vault. 10–500 printable characters without spaces; the last 4
-- are kept for "Key saved · ends in …". Errors: 42501 not_admin | owner_only, 22023 invalid_reason | invalid_ai_key.
create function public.admin_set_ai_key(p_admin_id uuid, p_key text, p_reason text, p_ip inet default null)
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
  update public.ai_settings
  set key_secret_id = v_secret_id, key_last4 = right(v_key, 4), updated_at = now(), updated_by = p_admin_id
  where id;
  perform public.write_admin_audit(v_admin, 'ai_key_saved', null, null, null, v_reason, v_before,
    public.ai_settings_audit(), p_ip);
end
$$;

-- Owner admins: remove the saved key (the Vault secret is deleted). Errors as admin_set_ai_key.
create function public.admin_clear_ai_key(p_admin_id uuid, p_reason text, p_ip inet default null) returns void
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
  set key_secret_id = null, key_last4 = null, updated_at = now(), updated_by = p_admin_id
  where id;
  perform public.write_admin_audit(v_admin, 'ai_key_removed', null, null, null, v_reason, v_before,
    public.ai_settings_audit(), p_ip);
end
$$;

revoke execute on function
  public.admin_set_ai_settings(uuid, boolean, text, text, text, text, inet),
  public.admin_set_ai_key(uuid, text, text, inet),
  public.admin_clear_ai_key(uuid, text, inet)
from public, anon, authenticated;
grant execute on function
  public.admin_set_ai_settings(uuid, boolean, text, text, text, text, inet),
  public.admin_set_ai_key(uuid, text, text, inet),
  public.admin_clear_ai_key(uuid, text, inet)
to service_role;

-- Server only (src/lib/ai/config.ts): the settings with the decrypted key (null when none is saved).
create function public.ai_runtime_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', a.enabled, 'provider', a.provider, 'model', a.model, 'baseUrl', a.base_url,
    'key', (select d.decrypted_secret from vault.decrypted_secrets d where d.id = a.key_secret_id))
  from public.ai_settings a
  where a.id
$$;
revoke execute on function public.ai_runtime_config() from public, anon, authenticated;
grant execute on function public.ai_runtime_config() to service_role;

-- Plan 6's settings read gains the AI section — without the key or its secret id.
-- (Same body as 20261130000140_admin_read_rpcs.sql apart from 'ai'; create or replace keeps its grants.)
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
        'keySaved', a.key_secret_id is not null, 'keyLast4', a.key_last4, 'updatedAt', a.updated_at)
      from public.ai_settings a where a.id))
  from public.platform_settings s
  where s.id
$$;

-- Plan 6's platform-settings save audits admin_get_settings(); leave the AI section out of those rows (it has its
-- own audited RPCs). Same body as 20261130000157_admin_write_fixes.sql apart from "- 'ai'".
create or replace function public.admin_update_settings(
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
  perform 1 from public.platform_settings where id for update;
  v_before := public.admin_get_settings() - 'updatedAt' - 'ai';
  update public.platform_settings
  set signups_open = p_signups_open, banner_enabled = p_banner_enabled, banner_text_en = v_text,
      default_max_tables = p_default_max_tables, default_max_staff = p_default_max_staff,
      default_max_dishes = p_default_max_dishes, default_storage_mb = p_default_storage_mb,
      default_ai_imports_per_month = p_default_ai_imports_per_month, updated_at = now()
  where id;
  perform public.write_admin_audit(v_admin, 'settings_updated', null, null, null, v_reason, v_before,
    public.admin_get_settings() - 'updatedAt' - 'ai', p_ip);
end
$$;
