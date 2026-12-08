# Database

WhoFi targets Postgres for production/self-hosted installs.

The app still runs in demo mode without a database. These migrations define the persistence contract before runtime wiring.

## Apply path

`supabase/migrations/` is the apply path. The files use Supabase CLI timestamps. `db/migrations/0001_initial.sql` stays as the original baseline. The same SQL is copied to `supabase/migrations/20261208000001_initial.sql`.

Peter applies these files to the WhoFI Supabase project. Do not point a migration runner at the hosted project from this repo's tests or scripts.

## Apply locally

Use a local or throwaway Postgres only:

```text
createdb whofi_dev
psql whofi_dev -f supabase/migrations/20261208000001_initial.sql
psql whofi_dev -f supabase/migrations/20261208000002_whofi_persistence.sql
psql whofi_dev -f supabase/migrations/20261208000003_rls_and_grants.sql
```

`tests/db/migrations.test.ts` applies the same files to a local database when `psql` can create one.

## Design rules

- Use generated UUID primary keys.
- Store normalized WiFi observations separately from current device state.
- Keep provider identifiers as external references, not hardcoded product assumptions.
- Keep notification secrets outside the database.
- Do not store packet contents or browsing history.
- Row level security is enabled on every WhoFi table. `anon` and `authenticated` have no table grants and no policies. The Next.js server uses the service role, which is granted read and write. That grant is explicit because new Supabase projects do not expose new `public` tables to the Data API until a role is granted.

## Runtime

`WHOFI_STORAGE_BACKEND=auto` selects Supabase only when `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `WHOFI_DEVICE_KEY_SECRET` are present and the REST API answers. A missing or unreachable database leaves the `.whofi/` files and browser `localStorage` in place. `POST /api/retention/purge` defaults to a dry run. Retention defaults are 90 days for observations and 365 days for snapshots. Peter applies the migration files to the WhoFI Supabase project through OpenClaw. This repo does not connect to that project.
