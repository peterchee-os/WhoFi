import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deviceKeyParts } from "../../lib/device-key.ts";
import { emptyStoredReviewState } from "../../lib/review-state.ts";
import { createFileStores } from "../../lib/store/file-stores.ts";
import { createMemoryStores } from "../../lib/store/memory-stores.ts";
import type { WhoFiStores } from "../../lib/store/types.ts";

const secret = "test-only-device-key-secret";
const deviceId = "demo:example:02:00:00:00:00:11";

test("device keys hash the MAC and keep a display copy", () => {
  const parts = deviceKeyParts(deviceId, secret);
  assert.equal(parts.macDisplay, "02:00:00:00:00:11");
  assert.equal(parts.deviceKey.includes("02:00:00:00:00:11"), false);
  assert.equal(parts.deviceKey, deviceKeyParts(deviceId, secret).deviceKey);
});

test("memory review state is shared and rejects a stale write", async () => {
  await assertSharedReview(createMemoryStores(secret));
});

test("file review state is shared and rejects a stale write", async () => {
  const dir = mkdtempSync(join(tmpdir(), "whofi-review-"));
  const stores = createFileStores({
    WHOFI_DEVICE_KEY_SECRET: secret,
    WHOFI_REVIEW_STATE_PATH: join(dir, "review-state.json")
  });
  await assertSharedReview(stores);
});

async function assertSharedReview(stores: WhoFiStores) {
  const first = await stores.reviewState.read();
  const saved = await stores.reviewState.write({
    ...emptyStoredReviewState(),
    profileOverrides: { [deviceId]: "prof-example" }
  }, first.revisions);
  assert.equal(saved.ok, true);
  if (!saved.ok) return;

  const second = await stores.reviewState.read();
  assert.equal(second.state.profileOverrides[deviceId], "prof-example");
  const stale = await stores.reviewState.write({
    ...second.state,
    profileOverrides: { [deviceId]: "prof-other" }
  }, {
    ...second.revisions,
    [`device:${deviceId}`]: "rev-stale"
  });
  assert.equal(stale.ok, false);
  if (stale.ok) return;
  assert.equal(stale.status, 409);
  assert.equal((await stores.reviewState.read()).state.profileOverrides[deviceId], "prof-example");

  const riskWrite = await stores.reviewState.write({
    ...second.state,
    riskOverrides: { "dev-example": "watch" }
  }, second.revisions);
  assert.equal(riskWrite.ok, true);
  const after = await stores.reviewState.read();
  assert.equal(after.state.profileOverrides[deviceId], "prof-example");
  assert.equal(after.state.riskOverrides["dev-example"], "watch");
  assert.equal(after.records.devices.some((device) => device.deviceKey.includes("02:00:00:00:00:11")), false);
}
