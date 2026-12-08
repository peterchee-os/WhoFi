import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const migrationsDir = join(process.cwd(), "supabase", "migrations");

function runPsql(database: string, args: string[], sql?: string) {
  const commandArgs = ["-q", "-d", database, "-v", "ON_ERROR_STOP=1", ...args];
  try {
    return execFileSync("psql", commandArgs, {
      encoding: "utf8",
      input: sql,
      stdio: ["pipe", "pipe", "pipe"]
    });
  } catch (error) {
    const stderr = error && typeof error === "object" && "stderr" in error ? String(error.stderr) : "";
    const stdout = error && typeof error === "object" && "stdout" in error ? String(error.stdout) : "";
    throw new Error(`${stderr}\n${stdout}`.trim() || "psql failed");
  }
}

function query(database: string, sql: string) {
  return runPsql(database, ["-At", "-c", sql]).trim();
}

function canCreateDatabase() {
  try {
    query("postgres", "select 1");
    return true;
  } catch {
    return false;
  }
}

const migrationFiles = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

test("migration files are the Supabase apply path", () => {
  assert.deepEqual(migrationFiles, [
    "20261208000001_initial.sql",
    "20261208000002_whofi_persistence.sql",
    "20261208000003_rls_and_grants.sql"
  ]);
  const baseline = readFileSync(join(process.cwd(), "db", "migrations", "0001_initial.sql"), "utf8");
  const copied = readFileSync(join(migrationsDir, "20261208000001_initial.sql"), "utf8");
  assert.equal(copied, baseline);
  assert.match(copied, /create extension if not exists citext;/i);
});

test("migration SQL has no secrets or real identifiers", () => {
  const sql = migrationFiles.map((name) => readFileSync(join(migrationsDir, name), "utf8")).join("\n");
  assert.doesNotMatch(sql, /eyJ[A-Za-z0-9_-]{10,}/);
  assert.doesNotMatch(sql, /([0-9a-f]{2}:){5}[0-9a-f]{2}/i);
  assert.doesNotMatch(sql, /\b(?:10|127|172|192\.168)\.\d/);
  assert.doesNotMatch(sql, /service_role_key|supabase_url|BEGIN PRIVATE KEY/i);
});

test("migrations apply twice, enable RLS, and leave anon without access", { skip: canCreateDatabase() ? false : "local Postgres is not available" }, () => {
  const database = `whofi_mig_${process.pid}_${Date.now().toString(36)}`;
  query("postgres", `create database ${database}`);

  try {
    for (let pass = 0; pass < 2; pass += 1) {
      for (const name of migrationFiles) {
        runPsql(database, ["-f", join(migrationsDir, name)]);
      }
    }

    assert.equal(query(database, "select extname from pg_extension where extname = 'citext'"), "citext");
    assert.equal(query(database, "select extname from pg_extension where extname = 'pgcrypto'"), "pgcrypto");

    const tables = query(
      database,
      `select c.relname || ':' || c.relrowsecurity::text
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
       order by 1`
    ).split("\n").filter(Boolean);

    assert.ok(tables.length >= 18);
    for (const row of tables) {
      assert.match(row, /:true$/, `${row} should have row level security enabled`);
    }

    const anonGrants = query(
      database,
      `select coalesce(string_agg(grantee || ' ' || table_name || ' ' || privilege_type, ','), '')
       from information_schema.role_table_grants
       where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')`
    );
    assert.equal(anonGrants, "");

    const serviceSelects = Number(query(
      database,
      `select count(distinct table_name)
       from information_schema.role_table_grants
       where table_schema = 'public' and grantee = 'service_role' and privilege_type = 'SELECT'`
    ));
    assert.equal(serviceSelects, tables.length);

    assert.equal(
      query(
        database,
        "select column_name from information_schema.columns where table_name = 'network_observation' and column_name = 'observed_vlan'"
      ),
      "observed_vlan"
    );

    const created = query(
      database,
      `select apply_review_state($json$${JSON.stringify({
        deviceUpserts: [{
          device_key: "demo:example:hashed",
          ledger_id: "dev-example",
          source: "demo",
          provider_id: "example",
          profile_ref: "prof-example",
          revision: "rev-1"
        }],
        expected: {}
      })}$json$::jsonb)->>'ok'`
    );
    assert.equal(created, "true");

    const stale = query(
      database,
      `select apply_review_state($json$${JSON.stringify({
        deviceUpserts: [{
          device_key: "demo:example:hashed",
          ledger_id: "dev-example",
          source: "demo",
          provider_id: "example",
          profile_ref: "prof-other",
          revision: "rev-2"
        }],
        expected: { "device:dev-example": "rev-stale" }
      })}$json$::jsonb)->>'ok'`
    );
    assert.equal(stale, "false");
    assert.equal(
      query(database, "select profile_ref from device_review_state where ledger_id = 'dev-example'"),
      "prof-example"
    );

    let anonReadFailed = false;
    try {
      query(database, "set role anon; select count(*) from profile");
    } catch (error) {
      anonReadFailed = true;
      const message = error instanceof Error ? error.message : String(error);
      assert.match(message, /permission denied/i);
      assert.equal(message.includes("service_role"), false);
    }
    assert.equal(anonReadFailed, true);

    let anonExecuteFailed = false;
    try {
      query(database, "set role anon; select apply_review_state('{}'::jsonb)");
    } catch (error) {
      anonExecuteFailed = true;
      const message = error instanceof Error ? error.message : String(error);
      assert.match(message, /permission denied/i);
    }
    assert.equal(anonExecuteFailed, true);

    const visible = query(database, "set role service_role; select count(*) from device_review_state");
    assert.equal(visible, "1");
  } finally {
    query("postgres", `drop database if exists ${database} with (force)`);
  }
});
