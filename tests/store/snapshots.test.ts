import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { demoDevices } from "../../lib/demo-data.ts";
import { buildSessionSnapshot } from "../../lib/session-rollups.ts";
import { buildSnapshotCaptureComparison, createSnapshotHistoryEntry, type SnapshotCaptureRecord } from "../../lib/snapshot-history.ts";
import { containsRawField } from "../../lib/store/json.ts";
import { createFileStores } from "../../lib/store/file-stores.ts";
import { createMemoryStores } from "../../lib/store/memory-stores.ts";
import {
  appendSnapshotHistory,
  importSnapshotArchive,
  pruneSnapshotHistory,
  readSnapshotCaptures
} from "../../lib/snapshot-history-store.ts";
import { clearStorageBackendCache } from "../../lib/store/backend.ts";
import { resetMemoryStores } from "../../lib/store/index.ts";

test("file and memory snapshot stores strip raw payloads and compare the same way", async () => {
  const fileDir = mkdtempSync(join(tmpdir(), "whofi-snapshots-"));
  const file = createFileStores({
    WHOFI_SNAPSHOT_HISTORY_PATH: join(fileDir, "snapshot-history.json"),
    WHOFI_SNAPSHOT_REVIEW_POLICY_PATH: join(fileDir, "policy.json")
  });
  const memory = createMemoryStores();
  const older = capture("snap-older", "2026-12-01T00:00:00.000Z");
  const newer = capture("snap-newer", "2026-12-02T00:00:00.000Z");
  (newer.deviceSnapshot as { raw?: unknown }).raw = { secret: "do-not-store" };

  for (const store of [file.snapshots, memory.snapshots]) {
    await store.write({ captures: [newer, older], entries: [newer.summary, older.summary] });
    const read = await store.read();
    assert.equal(containsRawField(read), false);
    assert.equal(read.captures.length, 2);
    const comparison = buildSnapshotCaptureComparison(read.captures[0], read.captures[1]);
    assert.equal(typeof comparison.deltas.onlineDevices, "number");
  }
});

test("snapshot history append, prune, and import stay de-duplicated on the file backend", async () => {
  clearStorageBackendCache();
  resetMemoryStores();
  const dir = mkdtempSync(join(tmpdir(), "whofi-history-"));
  const env = {
    WHOFI_SNAPSHOT_CAPTURE_LIMIT: "1",
    WHOFI_SNAPSHOT_HISTORY_LIMIT: "1",
    WHOFI_SNAPSHOT_HISTORY_PATH: join(dir, "snapshot-history.json"),
    WHOFI_STORAGE_BACKEND: "file"
  };
  await appendSnapshotHistory(deviceSnapshot("2026-12-01T00:00:00.000Z"), env);
  await appendSnapshotHistory(deviceSnapshot("2026-12-02T00:00:00.000Z"), env);
  assert.equal((await readSnapshotCaptures(env)).length, 1);
  const pruned = await pruneSnapshotHistory(env);
  assert.equal(pruned.captures.length, 1);

  const archive = { captures: [capture("snap-import", "2026-12-03T00:00:00.000Z")], entries: [] };
  await importSnapshotArchive(archive, { ...env, WHOFI_SNAPSHOT_CAPTURE_LIMIT: "5", WHOFI_SNAPSHOT_HISTORY_LIMIT: "5" });
  await importSnapshotArchive(archive, { ...env, WHOFI_SNAPSHOT_CAPTURE_LIMIT: "5", WHOFI_SNAPSHOT_HISTORY_LIMIT: "5" });
  const ids = (await readSnapshotCaptures({
    ...env,
    WHOFI_SNAPSHOT_CAPTURE_LIMIT: "5",
    WHOFI_SNAPSHOT_HISTORY_LIMIT: "5"
  })).map((item) => item.id);
  assert.equal(ids.filter((id) => id === "snap-import").length, 1);
});

function capture(id: string, observedAt: string): SnapshotCaptureRecord {
  const devices = demoDevices.slice(0, 1);
  const summary = createSnapshotHistoryEntry("demo", devices, observedAt, id);
  return {
    capturedAt: observedAt,
    deviceSnapshot: {
      count: devices.length,
      devices,
      observedAt,
      source: "demo"
    },
    id,
    sessionSnapshot: buildSessionSnapshot({
      count: devices.length,
      devices,
      observedAt,
      source: "demo"
    }),
    summary
  };
}

function deviceSnapshot(observedAt: string) {
  return {
    count: 1,
    devices: demoDevices.slice(0, 1),
    observedAt,
    source: "demo" as const
  };
}
