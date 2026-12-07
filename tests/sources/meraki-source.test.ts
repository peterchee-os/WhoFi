import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  deviceSourceHttpStatus,
  loadMerakiDeviceSnapshot,
  merakiSetupMessage,
  readDeviceSource
} from "../../lib/device-snapshots.ts";
import { readMerakiFetchMemory, resetMerakiFetchMemory } from "../../lib/providers/meraki-status.ts";

const exampleRegistry = readFileSync(new URL("../../config/company-network-registry.example.json", import.meta.url), "utf8");
const wirelessClient = JSON.parse(readFileSync(new URL("../fixtures/meraki/client-wireless.json", import.meta.url), "utf8"));

test("meraki is a device source and missing config is a 409", () => {
  assert.equal(readDeviceSource("meraki"), "meraki");
  assert.equal(readDeviceSource("other"), "demo");
  const message = merakiSetupMessage({ NODE_ENV: "test" });
  assert.equal(message, "Meraki isn't set up: API key or network ID missing");
  assert.equal(deviceSourceHttpStatus(message ?? ""), 409);
});

test("meraki snapshot attributes fixture clients and never returns the API key", async () => {
  resetMerakiFetchMemory();
  const dir = mkdtempSync(join(tmpdir(), "whofi-meraki-"));
  const registryPath = join(dir, "registry.json");
  writeFileSync(registryPath, exampleRegistry);
  const apiKey = "test-key-should-never-leak-0001";
  const requested: string[] = [];
  const snapshot = await loadMerakiDeviceSnapshot({
    MERAKI_API_KEY: apiKey,
    MERAKI_NETWORK_ID: "example-network",
    MERAKI_SITE_ID: "example-site",
    NODE_ENV: "test",
    WHOFI_COMPANY_REGISTRY_PATH: registryPath
  }, {}, {
    fetchImpl: async (input) => {
      requested.push(String(input));
      return new Response(JSON.stringify([wirelessClient]), { status: 200 });
    },
    now: () => 1_700_000_000_000,
    rateWindow: [],
    sleep: async () => undefined
  });

  assert.equal(snapshot.source, "meraki");
  assert.equal(snapshot.devices.length, 1);
  assert.equal(snapshot.devices[0]?.companyAttribution?.status, "match");
  assert.equal(snapshot.devices[0]?.companyAttribution?.companyDisplay, "Example A");
  assert.equal(snapshot.devices[0]?.observedVlan, "120");
  assert.equal(requested.some((url) => url.includes("identityPsks")), false);
  assert.equal(JSON.stringify(snapshot).includes(apiKey), false);
  assert.equal(readMerakiFetchMemory().deviceCount, 1);
  assert.equal(readMerakiFetchMemory().lastError, undefined);
});

test("meraki fetch errors are redacted before they are stored", async () => {
  resetMerakiFetchMemory();
  const apiKey = "test-key-should-never-leak-0001";
  await assert.rejects(
    () => loadMerakiDeviceSnapshot({
      MERAKI_API_KEY: apiKey,
      MERAKI_NETWORK_ID: "example-network",
      NODE_ENV: "test"
    }, {}, {
      fetchImpl: async () => new Response(JSON.stringify({ error: apiKey }), { status: 500 }),
      now: () => 1_700_000_000_000,
      rateWindow: [],
      sleep: async () => undefined
    }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes(apiKey), false);
      return true;
    }
  );
  assert.equal(readMerakiFetchMemory().lastError?.includes(apiKey), false);
  assert.match(readMerakiFetchMemory().lastError ?? "", /\[redacted\]/);
});
