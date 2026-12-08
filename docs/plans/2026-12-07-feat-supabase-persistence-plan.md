---
title: WhoFi Supabase Persistence - Plan
type: feat
date: 2026-12-07
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# WhoFi Supabase Persistence - Plan

## Goal Capsule

- **Objective:** Thinkspace staff can share one WhoFi record of company assignments, reviews and snapshot history across people and computers, instead of each browser and machine keeping its own copy, without WhoFi ever writing secrets or exposing stored device data to the public.
- **Means:** Move the shared parts of today's browser `localStorage` review state and the `.whofi/` JSON files into the new Supabase project "WhoFI" (ref `cieoobmmyonrqnxqvelz`), reached only from the Next.js server with the service role key, with RLS on every table and the existing admin gate in front (KTD1–KTD10).
- **Authority:** Peter, 2026-12-07 (verbatim): "we also have a supabase whofi now. it's in 1password too." and "/ce-plan the new supabase into this". Peter's standing rules: he approves plans before any build; he applies production SQL and migrations himself through OpenClaw with his 1Password service account; the public repo carries no secrets or PII; no AI comment noise in code.
- **Stop conditions:** No code, commits, branches or pushes in this planning step. No SQL, migration, auth or settings change against the Supabase project. No secret values printed or copied. Agents never run migrations against the live Supabase project; the build only adds migration files.
- **Execution profile:** Five small PRs (see Implementation Units). Each merges only after Peter says go. Applying the migrations to Supabase is a separate step Peter does himself.
- **Completion owner:** A later `/ce-work` cloud agent builds it; Ava reviews and merges on Peter's go; Peter applies migrations to Supabase.

---

## Product Contract

### Summary

WhoFi on `main` (`e126144`, the six merged Meraki/company UI PRs) has no database. Data lives in three places:

| Data | Where it lives today | Shared? |
|---|---|---|
| Live device list (Omada, Meraki, demo) | Fetched from the controller on each load | Live only |
| Browser review state: owner assignments (`profileOverrides`), device status (`statusOverrides`), risk (`riskOverrides`), alert statuses, activity log, ignored profile suggestions, ignored company-review items, imported profiles, notification settings, email delivery log, a browser copy of snapshot history | Browser `localStorage`, key `whofi.demo.reviewState` (`app/page.tsx`, `ReviewState`) | No, per browser |
| Snapshot history entries and full captures, with review notes | `.whofi/snapshot-history.json` (server file, `lib/snapshot-history-store.ts`) | Only on that machine |
| Snapshot review policy | `.whofi/snapshot-review-policy.json` (`lib/snapshot-review-policy-store.ts`) | Only on that machine |
| Company/VLAN/password-group registry | `.whofi/company-network-registry.json` (`lib/registry/load-company-network-registry.ts`) | Only on that machine |

A Postgres schema exists in `db/migrations/0001_initial.sql` (tables `profile`, `identity_link`, `network_provider`, `location`, `device`, `network_observation`, `wifi_session`, `alert`, `notification_settings`, `email_delivery`, `review_activity`) but nothing in the app uses it.

The new Supabase project "WhoFI" (ref `cieoobmmyonrqnxqvelz`, region us-west-2, Postgres 17) was created 2026-12-07 2:28 PM PT. Read-only checks through the Supabase connector show **no tables and no applied migrations**. Installed extensions include `pgcrypto`, `uuid-ossp`, `supabase_vault` and `pg_stat_statements`; `citext`, which `0001_initial.sql` uses, is not installed.

### Problem Frame

- Reviews, owner assignments and ignored items are trapped in one browser. A second staff member or another computer sees none of them.
- Snapshot history and the company registry are files on one machine, so a redeploy or a different host loses or splits them.
- MACs and IPs are personal-ish data. Storing them in a hosted database needs retention limits and a purge, and access only through the server.
- The repo is public, so migrations and fixtures must use fictional data only.

### Requirements

**What moves**

- R1. Shared review state moves to Supabase: owner assignments, device status and risk overrides, alert statuses, ignored profile suggestions, ignored company-review items, imported profiles, and the activity log.
- R2. Snapshot history entries, captures and their review notes move to Supabase, keeping the existing limits (`WHOFI_SNAPSHOT_CAPTURE_LIMIT`, `WHOFI_SNAPSHOT_HISTORY_LIMIT`) and the existing capture/compare/prune/import/export behavior.
- R3. The snapshot review policy moves to Supabase.
- R4. The company registry moves to Supabase. It holds names and IDs only (site, provider, password-group name, VLAN, company key and display names, validity dates). It never holds Wi-Fi passwords.
- R5. Notification settings move to Supabase, without provider secrets (Resend key stays in env).
- R6. Live device lists stay live-only. WhoFi does not store a running copy of every device it sees; only snapshot captures an operator chooses to save are stored.

**Schema**

- R7. New migrations build on `0001_initial.sql` and add what the Meraki/company work needs: company registry, company attribution on captures, device review state keyed by device, company-review ignores, and snapshot tables. No existing column meaning changes.
- R8. Migrations live in one folder, `supabase/migrations/`, in Supabase CLI timestamp format, so Peter's apply step and the migration history line up. `db/migrations/0001_initial.sql` is copied there unchanged as the baseline.

**Access and security**

- R9. Only the Next.js server talks to Supabase, using `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from env. No `NEXT_PUBLIC_` Supabase variable, no Supabase client in browser code.
- R10. RLS is enabled on every WhoFi table, with no policies for `anon` or `authenticated`, and table grants to those roles revoked. Only the service role (server) can read or write.
- R11. Every API route that reads or writes stored data requires the existing admin session when `WHOFI_REQUIRE_ADMIN_AUTH=true`. Stored data is never served to an unauthenticated caller in a hosted deployment.
- R12. Secrets (Supabase keys, DB password, Meraki/Omada credentials, Wi-Fi passwords) never go in git, logs, responses or the database.

**Fallback and migration of existing data**

- R13. If Supabase env vars are missing or Supabase is unreachable, WhoFi falls back to today's behavior: `.whofi/` files on the server and `localStorage` in the browser. Demo mode always works without Supabase.
- R14. A one-time import moves existing `.whofi/` JSON files and a browser export (the existing operator review package) into Supabase, with a dry-run preview and counts, and no duplicates on re-run.

**Privacy**

- R15. Stored captures keep only the device fields WhoFi shows (MAC, IP, hostname, SSID, AP, VLAN, password-group name, usage, company attribution). Raw controller payloads are not stored.
- R16. Retention is configurable, with defaults from `docs/engineering/06-security-and-privacy.md`: raw observations 90 days, session and snapshot rollups 1 year. A purge deletes expired rows, and every purge is recorded in `review_activity`.
- R17. An admin can delete all stored data for one device (by device key) on request.

**Repo hygiene**

- R18. No secrets, real MACs, IPs or member data in migrations, fixtures, tests or docs. Fixtures use `192.0.2.0/24`, locally administered `02:…` MACs and "Example Tenant A/B".
- R19. No AI-generated comments in code.

### Scope Boundaries

- **In scope:** persistence adapter, Supabase-backed stores, migrations, RLS, import of existing local data, retention/purge, tests with a local Postgres, docs.
- **Deferred:** Supabase Auth with per-person accounts and roles; storing every live observation (continuous history); Yardi company sync into the registry; editing the registry in the UI.
- **Out of scope:** agents applying migrations to the live Supabase project; changing Supabase auth settings; any Meraki, Omada, switch or router change.

---

## Planning Contract

### Current state (evidence)

| Item | State |
|---|---|
| Repo | `peterchee-os/WhoFi`, `main` at `e126144` (merge of PR 7) |
| Local DB schema | `db/migrations/0001_initial.sql`, unused; uses `pgcrypto` and `citext` |
| Supabase project | "WhoFI", ref `cieoobmmyonrqnxqvelz`, us-west-2, Postgres 17, ACTIVE_HEALTHY, created 2026-12-07 2:28 PM PT |
| Supabase contents | No tables, no migrations (read-only `list_tables`, `list_migrations`) |
| 1Password | Peter's message: the WhoFi Supabase credentials are "in 1password too". Item name and field list not verified this run (see Discovery notes) |
| Tests | `npm test` (node test runner via tsx), `npm run test:ui` (Playwright, demo mode, port 3100) |

Browser review state (`ReviewState` in `app/page.tsx`): `activity`, `alertStatusOverrides`, `emailDeliveries`, `ignoredCompanyReviewIds`, `ignoredProfileSuggestionIds`, `importedProfiles`, `notificationSettings`, `profileOverrides`, `riskOverrides`, `snapshotHistory`, `statusOverrides`.

Device keys: a `Device.id` is `<source>:<providerId>:<mac>` (`lib/device-ledger.ts`). Overrides in `localStorage` are keyed by that id, which contains a MAC. The database should key by a hashed MAC plus source, not store the raw id string in indexes that get logged (KTD6).

### Key Technical Decisions

- KTD1. **Server-side only, service role key.** A new `lib/db/` module creates the Supabase client from `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on the server. Use plain `fetch` against the Supabase REST (PostgREST) API, or `@supabase/supabase-js` if it stays server-only; either way nothing Supabase-related is imported by client components. Default: `@supabase/supabase-js`, imported only from `lib/db/` and route handlers.
- KTD2. **RLS on, no client policies.** Every table gets `alter table … enable row level security;` and `revoke all … from anon, authenticated;`. The service role bypasses RLS. This means a leaked anon key exposes nothing.
- KTD3. **Keep the existing admin gate, not Supabase Auth (for now).** `lib/admin-auth.ts` already has `WHOFI_REQUIRE_ADMIN_AUTH`, `WHOFI_ADMIN_PASSWORD` and `WHOFI_ADMIN_SESSION_SECRET` with a signed cookie. One shared admin login fits a small operator team and adds no new user management. Supabase Auth is deferred until per-person accounts are needed.
- KTD4. **Storage adapter with three backends.** Introduce `lib/store/types.ts` with interfaces for review state, snapshot history, review policy and company registry. Implementations: `file` (today's `.whofi/` JSON), `supabase`, and `browser` (localStorage, client only, used as the fallback for review state). `WHOFI_STORAGE_BACKEND=auto|file|supabase`; `auto` picks Supabase when both env vars are set, otherwise file.
- KTD5. **Review state moves from browser to server.** The browser loads and saves review state through new routes `GET/PUT /api/review-state` instead of `localStorage` when the server store is configured. `localStorage` remains the fallback and the source for the one-time import.
- KTD6. **Device key.** Store `device_key` as `<source>:<providerId>:<mac_hash>` where `mac_hash` is HMAC-SHA256 of the normalized MAC with a server secret `WHOFI_DEVICE_KEY_SECRET`. The raw MAC stays in `device.mac_display` for admins, as `0001` already allows, and is covered by retention.
- KTD7. **Snapshot captures as JSONB.** Store each `SnapshotCaptureRecord` as one row with `summary` columns (counts, totals, source, timestamps) and a `payload jsonb` holding the device and session snapshots with raw payloads stripped. This avoids re-modeling every device field now and keeps compare/import behavior identical.
- KTD8. **Migrations folder.** Use `supabase/migrations/` with timestamped names (`20261208000001_initial.sql` = copy of `0001_initial.sql`; `20261208000002_whofi_persistence.sql`; `20261208000003_rls_and_grants.sql`). Keep `db/migrations/0001_initial.sql` in place and note in `db/README.md` that `supabase/migrations/` is the apply path.
- KTD9. **Local test database, never prod.** Tests that need Postgres run against a local Postgres (Docker `postgres:17` or the Supabase CLI local stack) started by the test script on the build machine. If no local Postgres is available, store-contract tests run against an in-memory implementation of the same interface. No test or agent connects to `cieoobmmyonrqnxqvelz`.
- KTD10. **Retention by scheduled purge, run by Peter or a cron he approves.** A server function `purgeExpiredData()` deletes rows older than configured limits and logs a `review_activity` row. It is not scheduled automatically in this plan.

### Proposed schema additions (migration 0002, sketch)

```sql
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

create table if not exists device_review_state (
  device_key text primary key,
  profile_id uuid references profile(id) on delete set null,
  status_override text,
  risk_override text,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists review_ignore (
  kind text not null check (kind in ('profile_suggestion', 'company_review')),
  item_key text not null,
  ignored_by text,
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

create table if not exists snapshot_review_policy (
  scope text primary key default 'global',
  policy jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists activity_log (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  actor text,
  created_at timestamptz not null default now()
);

alter table network_observation add column if not exists observed_vlan text;
alter table network_observation add column if not exists credential_group text;
alter table network_observation add column if not exists collected_at timestamptz;
```

Migration 0003 enables RLS on every table (all `0001` tables plus the new ones) and revokes `anon`/`authenticated` grants. Alert status overrides map onto the existing `alert` table (`status`); imported profiles map onto `profile`; notification settings and email deliveries map onto the existing `notification_settings` and `email_delivery` tables.

### Data mapping

| Today | Supabase table |
|---|---|
| `profileOverrides` (owner assignment) | `device_review_state.profile_id` (+ `device_owner` later) |
| `statusOverrides`, `riskOverrides` | `device_review_state` |
| `alertStatusOverrides` | `alert.status` |
| `ignoredProfileSuggestionIds` | `review_ignore` (kind `profile_suggestion`) |
| `ignoredCompanyReviewIds` | `review_ignore` (kind `company_review`) |
| `importedProfiles` | `profile` |
| `activity` | `activity_log` |
| `notificationSettings`, `emailDeliveries` | `notification_settings`, `email_delivery` |
| `.whofi/snapshot-history.json` entries, captures, review notes | `snapshot_history_entry`, `snapshot_capture` |
| `.whofi/snapshot-review-policy.json` | `snapshot_review_policy` |
| `.whofi/company-network-registry.json` | `company_registry_entry` |
| Live device list | Not stored |

### Assumptions

- The Supabase project is empty (confirmed read-only today). If tables appear before the build, re-check before writing migrations.
- WhoFi will run on a host that can reach Supabase over HTTPS and can hold the service role key in its env. Where it is hosted is not decided; no paid hosting without Peter's OK.
- One shared admin login is acceptable for now.

### Risks

- **Service role key leak.** Mitigation: server-only env, no `NEXT_PUBLIC_`, RLS on, secret scan.
- **Split-brain between browser and server state.** Mitigation: when Supabase is configured the server is the source of truth; the browser imports once, then reads from the server.
- **Storing MACs/IPs longer than needed.** Mitigation: retention defaults, purge, per-device delete (R16, R17).
- **Migration drift** between `db/migrations` and `supabase/migrations`. Mitigation: KTD8, one apply path.
- **Serverless file system.** `.whofi/` files don't persist on serverless hosts; that is a reason to move to Supabase, and the file backend stays for local/Mac mini use.

---

## Implementation Units (later `/ce-work`, after Peter approves)

| PR | Units | What lands | Waits on |
|---|---|---|---|
| PR1 | U1 | Migration files (`supabase/migrations/`), RLS, local Postgres test setup | Peter's go |
| PR2 | U2, U3 | Storage adapter, Supabase server client, backend selection, fallback | PR1 merged |
| PR3 | U4, U5 | Review state and company registry on Supabase; `/api/review-state` | PR2 merged |
| PR4 | U6, U7 | Snapshot history, review policy, retention/purge, one-time import | PR3 merged |
| PR5 | U8 | Docs | PR4 merged |

### PR1: Migrations and local database

### U1. Supabase migration files and RLS

- **Requirements:** R7, R8, R10, R12, R18, R19.
- **Files:** `supabase/migrations/20261208000001_initial.sql` (copy of `db/migrations/0001_initial.sql`, with `create extension if not exists citext;`), `supabase/migrations/20261208000002_whofi_persistence.sql`, `supabase/migrations/20261208000003_rls_and_grants.sql`, `db/README.md`, `tests/db/migrations.test.ts`.
- **Approach:** Write the tables in the sketch above. Enable RLS and revoke `anon`/`authenticated` on every table. Tests apply all migrations to a local Postgres (Docker) and check that each table has RLS enabled and that `anon` has no grants.
- **Test scenarios:** migrations apply cleanly twice (idempotent); RLS enabled on every public table; `citext` created; no secrets or real identifiers in SQL.

### PR2: Storage adapter and Supabase client

Waits on: PR1 merged.

### U2. Store interfaces and backends

- **Requirements:** R13.
- **Files:** `lib/store/types.ts`, `lib/store/file/*.ts` (wrap existing `.whofi` stores), `lib/store/memory/*.ts`, `lib/store/index.ts` (backend selection), tests.
- **Approach:** Define interfaces for review state, snapshot history, review policy and company registry that match today's file-store functions. Keep the existing file stores as the `file` backend.

### U3. Supabase server client

- **Requirements:** R9, R12.
- **Files:** `lib/db/supabase-server.ts`, `lib/store/supabase/*.ts`, `.env.example` (names only: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WHOFI_STORAGE_BACKEND`, `WHOFI_DEVICE_KEY_SECRET`, `WHOFI_RETENTION_OBSERVATION_DAYS`, `WHOFI_RETENTION_SNAPSHOT_DAYS`), tests.
- **Approach:** Create the client only on the server; throw a clear configuration error if imported from client code (use the `server-only` package or a runtime check). Redact keys in errors.
- **Test scenarios:** `auto` picks file when env missing; picks Supabase when both set; unreachable Supabase falls back to file and logs a redacted warning; a client-bundle check fails if the Supabase client is imported by a `"use client"` file.

### PR3: Review state and registry

Waits on: PR2 merged.

### U4. Review state API

- **Requirements:** R1, R5, R11, KTD5, KTD6.
- **Files:** `app/api/review-state/route.ts`, `lib/store/*`, `app/page.tsx` (load/save review state through the API when server storage is on), tests.
- **Approach:** `GET` returns the shared review state; `PUT` saves changes with last-write-wins per key and an `updated_at` check to avoid silent overwrites. Both require the admin session when admin auth is on. The browser keeps `localStorage` as a cache and fallback.
- **Test scenarios:** two browsers see the same assignment; stale write returns 409; unauthenticated request rejected when admin auth is on; no Supabase: browser uses `localStorage` as today.

### U5. Company registry from Supabase

- **Requirements:** R4, R12.
- **Files:** `lib/registry/load-company-network-registry.ts`, `lib/store/supabase/registry.ts`, tests.
- **Approach:** Load registry entries from `company_registry_entry`, falling back to the `.whofi/` file. Keep the existing validation that rejects password-like fields.
- **Test scenarios:** Supabase entries produce the same attribution as file entries; expired entries ignored; file fallback works.

### PR4: Snapshots, retention and import

Waits on: PR3 merged.

### U6. Snapshot history and review policy

- **Requirements:** R2, R3, R15.
- **Files:** `lib/snapshot-history-store.ts`, `lib/snapshot-review-policy-store.ts` (route through the adapter), `lib/store/supabase/snapshots.ts`, tests.
- **Approach:** Keep the public functions (`appendSnapshotHistory`, `readSnapshotCaptures`, prune, import, export, review notes) and swap the storage underneath. Strip raw payloads before storing (KTD7). Keep capture and history limits.
- **Test scenarios:** capture, compare, prune, export and import behave the same on file and Supabase backends (contract tests); stored payload has no `raw` field.

### U7. Retention, purge, and one-time import

- **Requirements:** R14, R16, R17.
- **Files:** `lib/retention/purge.ts`, `app/api/retention/purge/route.ts` (admin-only, dry-run by default), `scripts/import-local-state.ts`, tests.
- **Approach:** Purge deletes snapshot captures and entries older than the configured days and logs to `review_activity`. Per-device delete removes rows for one `device_key`. The import script reads `.whofi/*.json` and an exported operator review package (`whofi.operator-review-package.v1`), shows counts in dry-run, and upserts on confirm; re-running is safe.
- **Test scenarios:** dry-run changes nothing; expired rows removed, newer kept; per-device delete removes only that device; import twice gives no duplicates; import rejects files with password-like fields.

### PR5: Docs

Waits on: PR4 merged.

### U8. Update existing docs in place

- **Files:** `db/README.md`, `docs/engineering/03-data-model.md`, `docs/engineering/05-deployment-and-config.md`, `docs/engineering/06-security-and-privacy.md`, `.env.example`, `README.md`.
- **Approach:** Document the backends, env names (no values), RLS model, retention defaults, import steps, and that Peter applies migrations to Supabase through OpenClaw. No new docs unless needed.

---

## Verification Contract

| Check | Command / method | Applies to |
|---|---|---|
| Lint | `npm run lint` | every PR |
| Build | `npm run build` | every PR |
| Unit and store-contract tests | `npm test` (memory + file backends; local Postgres when available) | PR1–PR4 |
| Migration test | apply `supabase/migrations/*.sql` to local Postgres 17; check RLS and grants | PR1 |
| UI regression | `npm run test:ui` at 1280 and 1440 widths, demo mode, no Supabase env | every PR |
| Client bundle check | grep built client chunks for `SUPABASE_SERVICE_ROLE_KEY` and the Supabase client | PR2 onward |
| Secret scan | grep diff for keys, JWTs, real MACs (`([0-9a-f]{2}:){5}`), private IPs | every PR |
| Live Supabase check | Peter applies migrations and checks tables; agents do not connect to prod | after PR1 is merged, by Peter |

---

## Definition of Done

- R1–R19 met or explicitly deferred.
- With Supabase configured, review state, registry and snapshot history are shared across browsers and machines.
- Without Supabase, demo mode and today's file/browser behavior still work.
- RLS on every table; no Supabase key in the client bundle.
- Migration files exist; none applied to prod by agents.
- Fixtures fictional; secret scan clean; no AI comment noise.
- Each PR merged only after Peter says go.

---

## Phased checklist

- [ ] Phase 0: Peter approves this plan and answers the open questions.
- [ ] PR1: migrations + RLS + local Postgres tests.
- [ ] Peter applies PR1 migrations to the WhoFI Supabase project through OpenClaw (his step).
- [ ] PR2: storage adapter + Supabase server client + fallback.
- [ ] PR3: review state API + registry from Supabase.
- [ ] PR4: snapshots, review policy, retention/purge, one-time import.
- [ ] PR5: docs.
- [ ] Peter adds Supabase env vars to the WhoFi host from 1Password; then a read-only check that the app reads and writes.
- [ ] Later: Supabase Auth and per-person roles; continuous observation history; Yardi company sync.

---

## Open questions for Peter

1. **1Password item:** I couldn't read the 1Password item this run (the CLI waited for desktop approval). Which item holds the WhoFi Supabase details, and does it include the service role key? Default: Peter or OpenClaw confirms the item name; the host gets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from it at runtime.
2. **Where will WhoFi run?** Locally on the Mac mini, or a hosted deployment? Default: Mac mini for now, so `.whofi/` files remain a working fallback.
3. **Admin model:** keep the existing shared admin password gate (default), or move to Supabase Auth with per-person logins?
4. **Store MACs in the database?** Default: yes for admins (`device.mac_display`), but key rows by a hashed MAC and purge by retention. Alternative: store only the hash.
5. **Retention periods:** default 90 days for raw observations and 1 year for snapshot history and rollups, from the security doc.
6. **Existing local data:** import today's browser review state and `.whofi/` files, or start clean? Default: import with a dry-run preview.
7. **Migrations folder:** `supabase/migrations/` as the single apply path (default), keeping `db/migrations/0001_initial.sql` as history.
8. **Registry editing:** should admins edit the company registry in the UI once it's in Supabase, or keep it file/SQL-managed? Default: file/SQL-managed for now.

Peter approved the defaults on 2026-12-07.

---

## Discovery notes

- Supabase connector (read-only): project "WhoFI" `cieoobmmyonrqnxqvelz`, us-west-2, Postgres 17.12, created 2026-12-07 2:28 PM PT; no tables; no migrations; extensions `pgcrypto`, `uuid-ossp`, `supabase_vault`, `plpgsql`, `pg_stat_statements`.
- 1Password: `op vault list` on the Mac mini timed out waiting for desktop authorization, and the OpenClaw service-account token was not available in this shell. No 1Password item was read. Nothing may pop up on Peter's screen, so this was not retried.

---

## Sources

- WhoFi `main` `e126144`: `db/migrations/0001_initial.sql`, `db/README.md`, `app/page.tsx` (`ReviewState`), `lib/snapshot-history-store.ts`, `lib/snapshot-review-policy-store.ts`, `lib/registry/load-company-network-registry.ts`, `lib/admin-auth.ts`.
- `docs/engineering/03-data-model.md`, `docs/engineering/06-security-and-privacy.md` (retention defaults).
