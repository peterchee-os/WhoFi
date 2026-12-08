do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

grant usage on schema public to service_role;

do $$
declare
  who_fi_table text;
begin
  foreach who_fi_table in array array[
    'profile',
    'identity_link',
    'network_provider',
    'location',
    'device',
    'network_observation',
    'wifi_session',
    'alert',
    'notification_settings',
    'email_delivery',
    'review_activity',
    'company_registry_entry',
    'device_review_state',
    'review_ignore',
    'snapshot_history_entry',
    'snapshot_capture',
    'snapshot_review_policy',
    'activity_log'
  ]
  loop
    execute format('alter table public.%I enable row level security', who_fi_table);
    execute format('revoke all on table public.%I from public, anon, authenticated', who_fi_table);
    execute format(
      'grant select, insert, update, delete on table public.%I to service_role',
      who_fi_table
    );
  end loop;
end
$$;

revoke all on function public.apply_review_state(jsonb) from public, anon, authenticated;
revoke all on function public.strip_device_from_json(jsonb, text, text) from public, anon, authenticated;
revoke all on function public.purge_expired_data(integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.delete_device_data(text, boolean) from public, anon, authenticated;
revoke all on function public.replace_snapshot_archive(jsonb) from public, anon, authenticated;
revoke all on function public.replace_snapshot_review_policy(jsonb) from public, anon, authenticated;
revoke all on function public.replace_company_registry(jsonb) from public, anon, authenticated;

grant execute on function public.apply_review_state(jsonb) to service_role;
grant execute on function public.strip_device_from_json(jsonb, text, text) to service_role;
grant execute on function public.purge_expired_data(integer, integer, boolean) to service_role;
grant execute on function public.delete_device_data(text, boolean) to service_role;
grant execute on function public.replace_snapshot_archive(jsonb) to service_role;
grant execute on function public.replace_snapshot_review_policy(jsonb) to service_role;
grant execute on function public.replace_company_registry(jsonb) to service_role;
