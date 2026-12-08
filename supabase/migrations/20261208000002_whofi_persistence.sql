alter table profile add column if not exists external_ref text;
alter table profile add column if not exists revision text not null default '0';
create unique index if not exists profile_external_ref_key on profile (external_ref);

alter table alert add column if not exists external_ref text;
alter table alert add column if not exists revision text not null default '0';
alter table alert add column if not exists updated_at timestamptz not null default now();
create unique index if not exists alert_external_ref_key on alert (external_ref);

alter table notification_settings add column if not exists revision text not null default '0';
alter table email_delivery add column if not exists revision text not null default '0';

alter table network_observation add column if not exists observed_vlan text;
alter table network_observation add column if not exists credential_group text;
alter table network_observation add column if not exists collected_at timestamptz;

create table if not exists company_registry_entry (
  id uuid primary key default gen_random_uuid(),
  site text not null,
  provider text,
  credential_group text,
  vlan text,
  company_key text not null,
  company_display text not null,
  company_short text not null,
  valid_from date,
  valid_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists company_registry_site_vlan_key
  on company_registry_entry (site, vlan)
  where vlan is not null;

create unique index if not exists company_registry_site_credential_key
  on company_registry_entry (site, credential_group)
  where credential_group is not null;

create index if not exists idx_company_registry_site
  on company_registry_entry (site, company_key);

create table if not exists device_review_state (
  device_key text primary key,
  source text not null,
  provider_id text not null,
  mac_hash text,
  mac_display text,
  ledger_id text not null,
  profile_id uuid references profile(id) on delete set null,
  profile_ref text,
  status_override text check (
    status_override is null or status_override in (
      'unknown', 'claimed', 'staff_assigned', 'managed', 'agent_host', 'revoked', 'ignored'
    )
  ),
  risk_override text check (
    risk_override is null or risk_override in (
      'normal', 'watch', 'automation_like', 'possible_bot', 'known_agent', 'needs_review'
    )
  ),
  updated_by text,
  revision text not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_device_review_state_profile_id on device_review_state (profile_id);
create index if not exists idx_device_review_state_mac_hash on device_review_state (mac_hash);
create unique index if not exists device_review_state_ledger_id_key on device_review_state (ledger_id);

create table if not exists review_ignore (
  kind text not null check (kind in ('profile_suggestion', 'company_review')),
  item_key text not null,
  ignored_by text,
  revision text not null,
  ignored_at timestamptz not null default now(),
  primary key (kind, item_key)
);

create table if not exists snapshot_history_entry (
  id text primary key,
  observed_at timestamptz not null,
  source text not null,
  online_devices integer not null,
  unknown_devices integer not null,
  review_signals integer not null,
  total_bytes bigint not null,
  top_ap text,
  top_location text,
  top_ssid text,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_snapshot_history_entry_observed_at
  on snapshot_history_entry (observed_at desc);

create table if not exists snapshot_capture (
  id text primary key,
  captured_at timestamptz not null,
  source text not null,
  summary jsonb not null default '{}'::jsonb,
  payload jsonb not null default '{}'::jsonb,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_snapshot_capture_captured_at
  on snapshot_capture (captured_at desc);

create index if not exists idx_snapshot_capture_source_captured_at
  on snapshot_capture (source, captured_at desc);

create table if not exists snapshot_review_policy (
  scope text primary key default 'global',
  policy jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists activity_log (
  id uuid primary key default gen_random_uuid(),
  external_ref text,
  message text not null,
  actor text,
  revision text not null default '0',
  created_at timestamptz not null default now()
);

create unique index if not exists activity_log_external_ref_key on activity_log (external_ref);
create index if not exists idx_activity_log_created_at on activity_log (created_at desc);
create index if not exists idx_review_activity_created_at on review_activity (created_at desc);

-- Per-key compare-and-swap for shared review state. The lock keeps two writers from passing the same revision check.
create or replace function public.apply_review_state(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  item jsonb;
  current_revision text;
  expected_revision text;
begin
  if payload is null or jsonb_typeof(payload) <> 'object' then
    return jsonb_build_object('ok', false);
  end if;

  perform pg_advisory_xact_lock(4815162342);

  for item in select * from jsonb_array_elements(coalesce(payload->'deviceUpserts', '[]'::jsonb)) loop
    if coalesce(item->>'device_key', '') = '' or coalesce(item->>'ledger_id', '') = '' or coalesce(item->>'revision', '') = '' then
      return jsonb_build_object('ok', false);
    end if;
    select revision into current_revision from device_review_state where device_key = item->>'device_key';
    expected_revision := payload->'expected'->>('device:' || (item->>'ledger_id'));
    if not found then
      if expected_revision is not null then
        return jsonb_build_object('ok', false);
      end if;
    elsif expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'deviceDeletes', '[]'::jsonb)) loop
    select revision into current_revision from device_review_state where device_key = item->>'device_key';
    if not found then
      continue;
    end if;
    expected_revision := payload->'expected'->>('device:' || coalesce(item->>'ledger_id', ''));
    if expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'ignoreUpserts', '[]'::jsonb)) loop
    select revision into current_revision from review_ignore
      where kind = item->>'kind' and item_key = item->>'item_key';
    expected_revision := payload->'expected'->>('ignore:' || (item->>'kind') || ':' || (item->>'item_key'));
    if not found then
      if expected_revision is not null then
        return jsonb_build_object('ok', false);
      end if;
    elsif expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'ignoreDeletes', '[]'::jsonb)) loop
    select revision into current_revision from review_ignore
      where kind = item->>'kind' and item_key = item->>'item_key';
    if not found then
      continue;
    end if;
    expected_revision := payload->'expected'->>('ignore:' || (item->>'kind') || ':' || (item->>'item_key'));
    if expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'profileUpserts', '[]'::jsonb)) loop
    select revision into current_revision from profile where external_ref = item->>'external_ref';
    expected_revision := payload->'expected'->>('profile:' || (item->>'external_ref'));
    if not found then
      if expected_revision is not null then
        return jsonb_build_object('ok', false);
      end if;
    elsif expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'profileDeletes', '[]'::jsonb)) loop
    select revision into current_revision from profile where external_ref = item->>'external_ref';
    if not found then
      continue;
    end if;
    expected_revision := payload->'expected'->>('profile:' || (item->>'external_ref'));
    if expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'alertUpserts', '[]'::jsonb)) loop
    select revision into current_revision from alert where external_ref = item->>'external_ref';
    expected_revision := payload->'expected'->>('alert:' || (item->>'external_ref'));
    if not found then
      if expected_revision is not null then
        return jsonb_build_object('ok', false);
      end if;
    elsif expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'alertDeletes', '[]'::jsonb)) loop
    select revision into current_revision from alert where external_ref = item->>'external_ref';
    if not found then
      continue;
    end if;
    expected_revision := payload->'expected'->>('alert:' || (item->>'external_ref'));
    if expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'activityUpserts', '[]'::jsonb)) loop
    select revision into current_revision from activity_log where external_ref = item->>'external_ref';
    expected_revision := payload->'expected'->>('activity:' || (item->>'external_ref'));
    if not found then
      if expected_revision is not null then
        return jsonb_build_object('ok', false);
      end if;
    elsif expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'activityDeletes', '[]'::jsonb)) loop
    select revision into current_revision from activity_log where external_ref = item->>'external_ref';
    if not found then
      continue;
    end if;
    expected_revision := payload->'expected'->>('activity:' || (item->>'external_ref'));
    if expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'emailUpserts', '[]'::jsonb)) loop
    select revision into current_revision from email_delivery where idempotency_key = item->>'idempotency_key';
    expected_revision := payload->'expected'->>('email:' || (item->>'idempotency_key'));
    if not found then
      if expected_revision is not null then
        return jsonb_build_object('ok', false);
      end if;
    elsif expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'emailDeletes', '[]'::jsonb)) loop
    select revision into current_revision from email_delivery where idempotency_key = item->>'idempotency_key';
    if not found then
      continue;
    end if;
    expected_revision := payload->'expected'->>('email:' || (item->>'idempotency_key'));
    if expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end loop;

  if payload ? 'notification' and jsonb_typeof(payload->'notification') = 'object' then
    select revision into current_revision from notification_settings where scope = 'global';
    expected_revision := payload->'expected'->>'notification';
    if not found then
      if expected_revision is not null then
        return jsonb_build_object('ok', false);
      end if;
    elsif expected_revision is distinct from current_revision then
      return jsonb_build_object('ok', false);
    end if;
  end if;

  for item in select * from jsonb_array_elements(coalesce(payload->'profileUpserts', '[]'::jsonb)) loop
    insert into profile (
      display_name, profile_type, profile_level, organization_name, email,
      external_ref, revision, last_seen_at, updated_at
    ) values (
      item->>'display_name',
      item->>'profile_type',
      coalesce(nullif(item->>'profile_level', ''), 'seen'),
      nullif(item->>'organization_name', ''),
      nullif(item->>'email', ''),
      item->>'external_ref',
      item->>'revision',
      nullif(item->>'last_seen_at', '')::timestamptz,
      now()
    )
    on conflict (external_ref) do update set
      display_name = excluded.display_name,
      profile_type = excluded.profile_type,
      profile_level = excluded.profile_level,
      organization_name = excluded.organization_name,
      email = excluded.email,
      revision = excluded.revision,
      last_seen_at = excluded.last_seen_at,
      updated_at = now();
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'profileDeletes', '[]'::jsonb)) loop
    delete from profile where external_ref = item->>'external_ref';
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'deviceUpserts', '[]'::jsonb)) loop
    insert into device_review_state (
      device_key, source, provider_id, mac_hash, mac_display, ledger_id,
      profile_id, profile_ref, status_override, risk_override, updated_by, revision, updated_at
    ) values (
      item->>'device_key',
      item->>'source',
      item->>'provider_id',
      nullif(item->>'mac_hash', ''),
      nullif(item->>'mac_display', ''),
      item->>'ledger_id',
      (select id from profile where external_ref = nullif(item->>'profile_ref', '')),
      nullif(item->>'profile_ref', ''),
      nullif(item->>'status_override', ''),
      nullif(item->>'risk_override', ''),
      nullif(item->>'updated_by', ''),
      item->>'revision',
      now()
    )
    on conflict (device_key) do update set
      source = excluded.source,
      provider_id = excluded.provider_id,
      mac_hash = excluded.mac_hash,
      mac_display = excluded.mac_display,
      ledger_id = excluded.ledger_id,
      profile_id = excluded.profile_id,
      profile_ref = excluded.profile_ref,
      status_override = excluded.status_override,
      risk_override = excluded.risk_override,
      updated_by = excluded.updated_by,
      revision = excluded.revision,
      updated_at = now();
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'deviceDeletes', '[]'::jsonb)) loop
    delete from device_review_state where device_key = item->>'device_key';
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'ignoreUpserts', '[]'::jsonb)) loop
    insert into review_ignore (kind, item_key, ignored_by, revision, ignored_at)
    values (item->>'kind', item->>'item_key', nullif(item->>'ignored_by', ''), item->>'revision', now())
    on conflict (kind, item_key) do update set
      ignored_by = excluded.ignored_by,
      revision = excluded.revision,
      ignored_at = now();
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'ignoreDeletes', '[]'::jsonb)) loop
    delete from review_ignore where kind = item->>'kind' and item_key = item->>'item_key';
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'alertUpserts', '[]'::jsonb)) loop
    insert into alert (
      external_ref, title, details, severity, status, label, revision, updated_at
    ) values (
      item->>'external_ref',
      'Operator review',
      'Status set from shared review state',
      'info',
      item->>'status',
      'needs_review',
      item->>'revision',
      now()
    )
    on conflict (external_ref) do update set
      status = excluded.status,
      revision = excluded.revision,
      updated_at = now(),
      acknowledged_at = case when excluded.status = 'acknowledged' then now() else alert.acknowledged_at end,
      resolved_at = case when excluded.status = 'resolved' then now() else alert.resolved_at end;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'alertDeletes', '[]'::jsonb)) loop
    delete from alert where external_ref = item->>'external_ref';
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'activityUpserts', '[]'::jsonb)) loop
    insert into activity_log (external_ref, message, actor, revision, created_at)
    values (
      item->>'external_ref',
      item->>'message',
      nullif(item->>'actor', ''),
      item->>'revision',
      coalesce(nullif(item->>'created_at', '')::timestamptz, now())
    )
    on conflict (external_ref) do update set
      message = excluded.message,
      actor = excluded.actor,
      revision = excluded.revision;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'activityDeletes', '[]'::jsonb)) loop
    delete from activity_log where external_ref = item->>'external_ref';
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'emailUpserts', '[]'::jsonb)) loop
    insert into email_delivery (
      notification_type, recipient_email, provider, idempotency_key, status,
      error_message, revision, created_at
    ) values (
      item->>'notification_type',
      item->>'recipient_email',
      item->>'provider',
      item->>'idempotency_key',
      item->>'status',
      nullif(item->>'error_message', ''),
      item->>'revision',
      coalesce(nullif(item->>'created_at', '')::timestamptz, now())
    )
    on conflict (idempotency_key) do update set
      notification_type = excluded.notification_type,
      recipient_email = excluded.recipient_email,
      provider = excluded.provider,
      status = excluded.status,
      error_message = excluded.error_message,
      revision = excluded.revision;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload->'emailDeletes', '[]'::jsonb)) loop
    delete from email_delivery where idempotency_key = item->>'idempotency_key';
  end loop;

  if payload ? 'notification' and jsonb_typeof(payload->'notification') = 'object' then
    insert into notification_settings (
      scope, email_provider, from_name, from_email, reply_to_email,
      digest_recipients, critical_recipients, batch_settling_minutes, rules, revision, updated_at
    ) values (
      'global',
      coalesce(nullif(payload->'notification'->>'email_provider', ''), 'disabled'),
      coalesce(nullif(payload->'notification'->>'from_name', ''), 'WhoFi'),
      nullif(payload->'notification'->>'from_email', ''),
      nullif(payload->'notification'->>'reply_to_email', ''),
      coalesce(
        (select array_agg(value::citext) from jsonb_array_elements_text(coalesce(payload->'notification'->'digest_recipients', '[]'::jsonb)) value),
        '{}'::citext[]
      ),
      coalesce(
        (select array_agg(value::citext) from jsonb_array_elements_text(coalesce(payload->'notification'->'critical_recipients', '[]'::jsonb)) value),
        '{}'::citext[]
      ),
      coalesce((payload->'notification'->>'batch_settling_minutes')::integer, 30),
      coalesce(payload->'notification'->'rules', '{}'::jsonb),
      payload->'notification'->>'revision',
      now()
    )
    on conflict (scope) do update set
      email_provider = excluded.email_provider,
      from_name = excluded.from_name,
      from_email = excluded.from_email,
      reply_to_email = excluded.reply_to_email,
      digest_recipients = excluded.digest_recipients,
      critical_recipients = excluded.critical_recipients,
      batch_settling_minutes = excluded.batch_settling_minutes,
      rules = excluded.rules,
      revision = excluded.revision,
      updated_at = now();
  end if;

  return jsonb_build_object('ok', true);
end
$$;

create or replace function public.strip_device_from_json(node jsonb, ledger_id text, mac_display text)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  key text;
  value jsonb;
  element jsonb;
  result jsonb;
begin
  if jsonb_typeof(node) = 'array' then
    result := '[]'::jsonb;
    for element in select * from jsonb_array_elements(node) loop
      if jsonb_typeof(element) = 'object'
        and (
          (ledger_id is not null and ledger_id <> '' and element->>'id' = ledger_id)
          or (mac_display is not null and mac_display <> '' and lower(coalesce(element->>'mac', '')) = lower(mac_display))
        ) then
        continue;
      end if;
      result := result || jsonb_build_array(public.strip_device_from_json(element, ledger_id, mac_display));
    end loop;
    return result;
  elsif jsonb_typeof(node) = 'object' then
    result := '{}'::jsonb;
    for key, value in select * from jsonb_each(node) loop
      if key = 'raw' then
        continue;
      end if;
      result := result || jsonb_build_object(key, public.strip_device_from_json(value, ledger_id, mac_display));
    end loop;
    return result;
  end if;
  return node;
end
$$;

create or replace function public.purge_expired_data(
  observation_days integer,
  snapshot_days integer,
  dry_run boolean
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  obs_cutoff timestamptz := now() - make_interval(days => observation_days);
  snap_cutoff timestamptz := now() - make_interval(days => snapshot_days);
  obs_count integer;
  session_count integer;
  capture_count integer;
  entry_count integer;
begin
  if observation_days < 1 or snapshot_days < 1 then
    return jsonb_build_object('ok', false);
  end if;

  select count(*) into obs_count from network_observation where observed_at < obs_cutoff;
  select count(*) into session_count from wifi_session where coalesce(ended_at, started_at) < snap_cutoff;
  select count(*) into capture_count from snapshot_capture where captured_at < snap_cutoff;
  select count(*) into entry_count from snapshot_history_entry where observed_at < snap_cutoff;

  if not dry_run then
    delete from network_observation where observed_at < obs_cutoff;
    delete from wifi_session where coalesce(ended_at, started_at) < snap_cutoff;
    delete from snapshot_capture where captured_at < snap_cutoff;
    delete from snapshot_history_entry where observed_at < snap_cutoff;
    insert into review_activity (action, message, metadata)
    values (
      'retention_purge',
      'Purged expired WhoFi rows',
      jsonb_build_object(
        'observations', obs_count,
        'sessions', session_count,
        'captures', capture_count,
        'entries', entry_count,
        'observationDays', observation_days,
        'snapshotDays', snapshot_days
      )
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'dryRun', dry_run,
    'observations', obs_count,
    'sessions', session_count,
    'captures', capture_count,
    'entries', entry_count
  );
end
$$;

create or replace function public.delete_device_data(target_device_key text, dry_run boolean)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  matched_mac_hash text;
  matched_ledger text;
  matched_mac text;
  device_uuid uuid;
  review_count integer := 0;
  device_count integer := 0;
  observation_count integer := 0;
  session_count integer := 0;
  alert_count integer := 0;
  activity_count integer := 0;
  capture_count integer := 0;
begin
  if coalesce(target_device_key, '') = '' then
    return jsonb_build_object('ok', false);
  end if;

  select mac_hash, ledger_id, mac_display
    into matched_mac_hash, matched_ledger, matched_mac
  from device_review_state
  where device_key = target_device_key;

  if matched_mac_hash is not null then
    select id into device_uuid from device where mac_hash = matched_mac_hash;
  end if;

  select count(*) into review_count from device_review_state where device_key = target_device_key;
  select count(*) into device_count from device where id = device_uuid or mac_hash = matched_mac_hash;
  select count(*) into observation_count from network_observation
    where device_id = device_uuid or (matched_mac_hash is not null and mac_hash = matched_mac_hash);
  select count(*) into session_count from wifi_session where device_id = device_uuid;
  select count(*) into alert_count from alert where device_id = device_uuid;
  select count(*) into activity_count from review_activity where device_id = device_uuid;
  select count(*) into capture_count from snapshot_capture
    where payload::text like '%' || target_device_key || '%'
      or (matched_ledger is not null and payload::text like '%' || matched_ledger || '%')
      or (matched_mac is not null and payload::text like '%' || matched_mac || '%');

  if not dry_run then
    if device_uuid is not null or matched_mac_hash is not null then
      delete from network_observation
        where device_id = device_uuid or (matched_mac_hash is not null and mac_hash = matched_mac_hash);
      delete from wifi_session where device_id = device_uuid;
      delete from alert where device_id = device_uuid;
      delete from review_activity where device_id = device_uuid;
      delete from device where id = device_uuid or (matched_mac_hash is not null and mac_hash = matched_mac_hash);
    end if;
    delete from device_review_state where device_key = target_device_key;
    update snapshot_capture
      set payload = public.strip_device_from_json(payload, matched_ledger, matched_mac)
      where (matched_ledger is not null and payload::text like '%' || matched_ledger || '%')
        or (matched_mac is not null and payload::text like '%' || matched_mac || '%');
    insert into review_activity (action, message, metadata)
    values (
      'device_delete',
      'Deleted stored data for one device',
      jsonb_build_object('deviceKey', target_device_key)
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'dryRun', dry_run,
    'reviewRows', review_count,
    'devices', device_count,
    'observations', observation_count,
    'sessions', session_count,
    'alerts', alert_count,
    'activity', activity_count,
    'capturesTouched', capture_count
  );
end
$$;

create or replace function public.replace_snapshot_archive(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  item jsonb;
  keep_ids text[];
begin
  if payload is null or jsonb_typeof(payload) <> 'object' then
    return jsonb_build_object('ok', false);
  end if;

  select coalesce(array_agg(value->>'id'), '{}') into keep_ids
  from jsonb_array_elements(coalesce(payload->'captures', '[]'::jsonb)) value;
  delete from snapshot_capture where id <> all(keep_ids);
  for item in select * from jsonb_array_elements(coalesce(payload->'captures', '[]'::jsonb)) loop
    insert into snapshot_capture (
      id, captured_at, source, summary, payload, review_note, reviewed_at
    ) values (
      item->>'id',
      (item->>'capturedAt')::timestamptz,
      item->>'source',
      coalesce(item->'summary', '{}'::jsonb),
      public.strip_device_from_json(coalesce(item->'payload', '{}'::jsonb), '', ''),
      nullif(item->>'reviewNote', ''),
      nullif(item->>'reviewedAt', '')::timestamptz
    )
    on conflict (id) do update set
      captured_at = excluded.captured_at,
      source = excluded.source,
      summary = excluded.summary,
      payload = excluded.payload,
      review_note = excluded.review_note,
      reviewed_at = excluded.reviewed_at;
  end loop;

  select coalesce(array_agg(value->>'id'), '{}') into keep_ids
  from jsonb_array_elements(coalesce(payload->'entries', '[]'::jsonb)) value;
  delete from snapshot_history_entry where id <> all(keep_ids);
  for item in select * from jsonb_array_elements(coalesce(payload->'entries', '[]'::jsonb)) loop
    insert into snapshot_history_entry (
      id, observed_at, source, online_devices, unknown_devices, review_signals,
      total_bytes, top_ap, top_location, top_ssid, review_note, reviewed_at
    ) values (
      item->>'id',
      (item->>'observedAt')::timestamptz,
      item->>'source',
      (item->>'onlineDevices')::integer,
      (item->>'unknownDevices')::integer,
      (item->>'reviewSignals')::integer,
      (item->>'totalBytes')::bigint,
      nullif(item->>'topAp', ''),
      nullif(item->>'topLocation', ''),
      nullif(item->>'topSsid', ''),
      nullif(item->>'reviewNote', ''),
      nullif(item->>'reviewedAt', '')::timestamptz
    )
    on conflict (id) do update set
      observed_at = excluded.observed_at,
      source = excluded.source,
      online_devices = excluded.online_devices,
      unknown_devices = excluded.unknown_devices,
      review_signals = excluded.review_signals,
      total_bytes = excluded.total_bytes,
      top_ap = excluded.top_ap,
      top_location = excluded.top_location,
      top_ssid = excluded.top_ssid,
      review_note = excluded.review_note,
      reviewed_at = excluded.reviewed_at;
  end loop;

  return jsonb_build_object('ok', true);
end
$$;

create or replace function public.replace_snapshot_review_policy(next_policy jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
begin
  if next_policy is null or jsonb_typeof(next_policy) <> 'object' then
    return jsonb_build_object('ok', false);
  end if;
  insert into snapshot_review_policy (scope, policy, updated_at)
  values ('global', next_policy, now())
  on conflict (scope) do update set
    policy = excluded.policy,
    updated_at = now();
  return jsonb_build_object('ok', true);
end
$$;

create or replace function public.replace_company_registry(entries jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  item jsonb;
  keep_ids uuid[];
begin
  if entries is null or jsonb_typeof(entries) <> 'array' then
    return jsonb_build_object('ok', false);
  end if;
  if entries::text ~* '"[^"]*(password|passphrase|psk|api_key)[^"]*"\s*:' then
    return jsonb_build_object('ok', false, 'error', 'secret field');
  end if;

  delete from company_registry_entry;
  for item in select * from jsonb_array_elements(entries) loop
    insert into company_registry_entry (
      site, provider, credential_group, vlan, company_key, company_display, company_short,
      valid_from, valid_to
    ) values (
      item->>'site',
      nullif(item->>'provider', ''),
      nullif(item->>'credentialGroup', ''),
      nullif(item->>'vlan', ''),
      item->>'companyKey',
      item->>'companyDisplay',
      item->>'companyShort',
      nullif(item->>'validFrom', '')::date,
      case when item->'validTo' = 'null'::jsonb then null else nullif(item->>'validTo', '')::date end
    );
  end loop;

  select coalesce(array_agg(id), '{}') into keep_ids from company_registry_entry;
  return jsonb_build_object('ok', true, 'count', coalesce(array_length(keep_ids, 1), 0));
end
$$;
