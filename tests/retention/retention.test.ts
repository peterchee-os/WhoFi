import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { demoDevices } from "../../lib/demo-data.ts";
import { importLocalState } from "../../lib/retention/import-local-state.ts";
import { purgeExpiredData } from "../../lib/retention/purge.ts";
import { buildSessionSnapshot } from "../../lib/session-rollups.ts";
import { createSnapshotHistoryEntry, type SnapshotCaptureRecord } from "../../lib/snapshot-history.ts";
import { readSnapshotCaptures } from "../../lib/snapshot-history-store.ts";
import { clearStorageBackendCache } from "../../lib/store/backend.ts";
import { createMemoryStores } from "../../lib/store/memory-stores.ts";
import { emptyStoredReviewState } from "../../lib/review-state.ts";

test("dry-run purge keeps rows and a real purge drops expired snapshots", async () => {
  clearStorageBackendCache();
  const dir = mkdtempSync(join(tmpdir(), "whofi-purge-"));
  const env = fileEnv(dir);
  const oldCapture = capture("snap-old", "2020-01-01T00:00:00.000Z");
  const newCapture = capture("snap-new", "2026-12-01T00:00:00.000Z");
  writeFileSync(join(dir, "snapshot-history.json"), JSON.stringify({
    captures: [oldCapture, newCapture],
    entries: [oldCapture.summary, newCapture.summary]
  }));

  const preview = await purgeExpiredData(env, { dryRun: true, now: new Date("2026-12-08T00:00:00.000Z") });
  assert.equal(preview.dryRun, true);
  assert.equal(preview.captures, 1);
  assert.equal((await readSnapshotCaptures(env)).length, 2);

  const purged = await purgeExpiredData(env, { dryRun: false, now: new Date("2026-12-08T00:00:00.000Z") });
  assert.equal(purged.captures, 1);
  assert.deepEqual((await readSnapshotCaptures(env)).map((item) => item.id), ["snap-new"]);
});

test("per-device delete removes only that device from a capture", async () => {
  const stores = createMemoryStores("test-only-device-key-secret");
  const deviceId = "demo:example:02:00:00:00:00:11";
  const kept = demoDevices[0];
  const target = {
    ...demoDevices[1],
    id: deviceId,
    mac: "02:00:00:00:00:11"
  };
  const record = capture("snap-devices", "2026-12-01T00:00:00.000Z");
  record.deviceSnapshot.devices = [kept, target];
  await stores.snapshots.write({ captures: [record], entries: [record.summary] });
  await stores.reviewState.write({
    ...emptyStoredReviewState(),
    profileOverrides: {
      [deviceId]: "prof-example",
      [kept.id]: "prof-lina"
    }
  }, {});

  const preview = await stores.retention.deleteDevice(deviceId, true);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.reviewRows, 1);
  assert.equal((await stores.snapshots.read()).captures[0]?.deviceSnapshot.devices.length, 2);

  await stores.retention.deleteDevice(deviceId, false);
  const after = await stores.snapshots.read();
  assert.deepEqual(after.captures[0]?.deviceSnapshot.devices.map((device) => device.id), [kept.id]);
  const review = await stores.reviewState.read();
  assert.equal(review.state.profileOverrides[deviceId], undefined);
  assert.equal(review.state.profileOverrides[kept.id], "prof-lina");
});

test("import is idempotent and rejects a password field", async () => {
  clearStorageBackendCache();
  const dir = mkdtempSync(join(tmpdir(), "whofi-import-"));
  const env = fileEnv(dir);
  const record = capture("snap-import", "2026-12-03T00:00:00.000Z");
  writeFileSync(join(dir, "snapshot-history.json"), JSON.stringify({ captures: [record], entries: [record.summary] }));
  writeFileSync(join(dir, "company-network-registry.json"), JSON.stringify({
    entries: [{
      companyDisplay: "Example Tenant A",
      companyKey: "yardi-example-a",
      companyShort: "Example A",
      site: "example-site",
      vlan: "120"
    }]
  }));
  const packagePath = join(dir, "package.json");
  writeFileSync(packagePath, JSON.stringify({
    ignoredProfileSuggestionIds: ["suggestion-example"],
    importedProfiles: [{
      displayName: "Example Person",
      id: "prof-example",
      profileLevel: "seen",
      profileType: "guest"
    }],
    profileOverrides: { "dev-example": "prof-example" },
    schema: "whofi.operator-review-package.v1"
  }));

  const preview = await importLocalState({ env, packagePath, whofiDir: dir });
  assert.equal(preview.dryRun, true);
  assert.equal(exists(join(dir, "review-state.json")), false);

  await importLocalState({ confirm: true, env, packagePath, whofiDir: dir });
  await importLocalState({ confirm: true, env, packagePath, whofiDir: dir });
  assert.equal((await readSnapshotCaptures(env)).filter((item) => item.id === "snap-import").length, 1);

  const secretDir = mkdtempSync(join(tmpdir(), "whofi-secret-"));
  writeFileSync(join(secretDir, "company-network-registry.json"), JSON.stringify({
    entries: [{
      companyDisplay: "Example Tenant A",
      companyKey: "yardi-example-a",
      companyShort: "Example A",
      passphrase: "do-not-store-this",
      site: "example-site",
      vlan: "120"
    }]
  }));
  await assert.rejects(
    () => importLocalState({ confirm: true, env: fileEnv(secretDir), whofiDir: secretDir }),
    /secret field/
  );
  assert.equal(readFileSync(join(secretDir, "company-network-registry.json"), "utf8").includes("do-not-store-this"), true);
});

function fileEnv(dir: string): NodeJS.ProcessEnv {
  return {
    WHOFI_COMPANY_REGISTRY_PATH: join(dir, "company-network-registry.json"),
    WHOFI_REVIEW_STATE_PATH: join(dir, "review-state.json"),
    WHOFI_SNAPSHOT_HISTORY_PATH: join(dir, "snapshot-history.json"),
    WHOFI_STORAGE_BACKEND: "file"
  };
}

function exists(path: string) {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}

function capture(id: string, observedAt: string): SnapshotCaptureRecord {
  const devices = demoDevices.slice(0, 1);
  const summary = createSnapshotHistoryEntry("demo", devices, observedAt, id);
  return {
    capturedAt: observedAt,
    deviceSnapshot: { count: devices.length, devices, observedAt, source: "demo" },
    id,
    sessionSnapshot: buildSessionSnapshot({ count: devices.length, devices, observedAt, source: "demo" }),
    summary
  };
}
