import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import pg from "pg";
import { emptyStoredReviewState } from "../../lib/review-state.ts";
import { containsRawField } from "../../lib/store/json.ts";
import { createRemoteStores } from "../../lib/store/remote-stores.ts";
import { createPgTableIo } from "../../lib/store/table-io.ts";
import { buildSessionSnapshot } from "../../lib/session-rollups.ts";
import { createSnapshotHistoryEntry } from "../../lib/snapshot-history.ts";
import { demoDevices } from "../../lib/demo-data.ts";

const secret = "test-only-device-key-secret";
const deviceId = "demo:example:02:00:00:00:00:22";

function postgresAvailable() {
  try {
    execFileSync("psql", ["-q", "-d", "postgres", "-c", "select 1"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

test("remote store matches the local Postgres functions", { skip: postgresAvailable() ? false : "local Postgres is not available" }, async () => {
  const database = `whofi_store_${process.pid}_${Date.now().toString(36)}`;
  execFileSync("psql", ["-q", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", `create database ${database}`], {
    stdio: "ignore"
  });
  const pool = new pg.Pool({ database, host: "/var/run/postgresql" });
  try {
    for (const name of readdirSync(join(process.cwd(), "supabase", "migrations")).filter((file) => file.endsWith(".sql")).sort()) {
      execFileSync("psql", ["-q", "-d", database, "-v", "ON_ERROR_STOP=1", "-f", join(process.cwd(), "supabase", "migrations", name)], {
        stdio: "pipe"
      });
    }
    const io = createPgTableIo(async (sql, params) => (await pool.query(sql, params)).rows);
    const stores = createRemoteStores(io, secret);
    const first = await stores.reviewState.read();
    const saved = await stores.reviewState.write({
      ...emptyStoredReviewState(),
      alertStatusOverrides: { "alert-example": "acknowledged" },
      importedProfiles: [{
        displayName: "Example Person",
        email: "person@example.test",
        id: "prof-example",
        profileLevel: "seen",
        profileType: "guest"
      }],
      profileOverrides: { [deviceId]: "prof-example" }
    }, first.revisions);
    assert.equal(saved.ok, true);
    const second = await stores.reviewState.read();
    assert.equal(second.state.profileOverrides[deviceId], "prof-example");
    assert.equal(second.state.importedProfiles[0]?.email, "person@example.test");
    assert.equal(second.state.alertStatusOverrides["alert-example"], "acknowledged");
    const stale = await stores.reviewState.write({
      ...second.state,
      profileOverrides: { [deviceId]: "prof-other" }
    }, {
      ...second.revisions,
      [`device:${deviceId}`]: "rev-stale"
    });
    assert.equal(stale.ok, false);

    const observedAt = "2020-01-01T00:00:00.000Z";
    const devices = demoDevices.slice(0, 1);
    const summary = createSnapshotHistoryEntry("demo", devices, observedAt, "snap-pg");
    const capture = {
      capturedAt: observedAt,
      deviceSnapshot: {
        count: 1,
        devices,
        observedAt,
        raw: { controller: "do-not-store" },
        source: "demo" as const
      },
      id: "snap-pg",
      sessionSnapshot: buildSessionSnapshot({ count: 1, devices, observedAt, source: "demo" as const }),
      summary
    };
    await stores.snapshots.write({ captures: [capture], entries: [summary] });
    const stored = await stores.snapshots.read();
    assert.equal(containsRawField(stored), false);

    await pool.query(
      "insert into network_observation (observed_at, event_type, mac_hash) values ($1, 'client_seen', 'example-hash')",
      ["2020-01-01T00:00:00.000Z"]
    );
    const preview = await stores.retention.purge({
      dryRun: true,
      now: new Date("2026-12-08T00:00:00.000Z"),
      observationDays: 90,
      snapshotDays: 365
    });
    assert.equal(preview.dryRun, true);
    assert.equal(preview.observations, 1);
    assert.equal(preview.captures, 1);
    assert.equal((await stores.snapshots.read()).captures.length, 1);

    const purged = await stores.retention.purge({
      dryRun: false,
      now: new Date("2026-12-08T00:00:00.000Z"),
      observationDays: 90,
      snapshotDays: 365
    });
    assert.equal(purged.observations, 1);
    assert.equal((await stores.snapshots.read()).captures.length, 0);
    const activity = await pool.query("select count(*)::int as count from review_activity where action = 'retention_purge'");
    assert.equal(activity.rows[0]?.count, 1);

    const fresh = await stores.reviewState.read();
    await stores.reviewState.write({
      ...fresh.state,
      profileOverrides: { ...fresh.state.profileOverrides, [deviceId]: "prof-example" }
    }, fresh.revisions);
    const deleted = await stores.retention.deleteDevice(deviceId, false);
    assert.equal(deleted.dryRun, false);
    assert.equal((await stores.reviewState.read()).state.profileOverrides[deviceId], undefined);

    await stores.registry.write([{
      companyDisplay: "Example Tenant A",
      companyKey: "yardi-example-a",
      companyShort: "Example A",
      site: "example-site",
      vlan: "120"
    }]);
    const registry = await stores.registry.read();
    assert.equal(registry?.[0]?.companyShort, "Example A");
  } finally {
    await pool.end();
    execFileSync("psql", ["-q", "-d", "postgres", "-c", `drop database if exists ${database} with (force)`], {
      stdio: "ignore"
    });
  }
});
