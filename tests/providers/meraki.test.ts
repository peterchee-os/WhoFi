import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { demoNetworkProvider } from "../../lib/providers/demo.ts";
import {
  getMerakiClientFromEnv,
  listMerakiClientSnapshots,
  listMerakiObservations,
  normalizeMerakiClientSnapshot,
  paceMerakiRequest,
  redactApiError,
  stripIdentityPskSecrets,
  type MerakiClient,
  type MerakiClientSnapshot,
  type MerakiProviderConfig
} from "../../lib/providers/meraki.ts";
import { normalizeOmadaClientSnapshot, type OmadaProviderConfig } from "../../lib/providers/omada.ts";

const config: MerakiProviderConfig = {
  displayName: "Cisco Meraki",
  id: "meraki-test",
  networkId: "example-network",
  siteId: "example-site",
  type: "meraki"
};

const client: MerakiClient = {
  apiKey: "test-key-should-never-leak-0001",
  config
};

function fixture(name: string) {
  return JSON.parse(readFileSync(new URL(`../fixtures/meraki/${name}`, import.meta.url), "utf8"));
}

test("wireless client keeps vlan, password group, AP, and both timestamps", () => {
  const snapshot = fixture("client-wireless.json") as MerakiClientSnapshot;
  const observation = normalizeMerakiClientSnapshot(config, snapshot, "2026-12-07T12:00:00.000Z");

  assert.ok(observation);
  assert.equal(observation.observedVlan, "120");
  assert.equal(observation.credentialGroup, "MB100-EXAMPLE-A-MEMBER");
  assert.equal(observation.providerSiteId, "example-site");
  assert.equal(observation.providerNetworkId, "example-network");
  assert.equal(observation.apId, "Q000-0000-0001");
  assert.equal(observation.connectionType, "wireless");
  assert.equal(observation.collectedAt, "2026-12-07T12:00:00.000Z");
  assert.equal(observation.observedAt, new Date(1787356800 * 1000).toISOString());
  assert.equal(observation.rxBytes, 4_250_000);
  assert.equal(observation.txBytes, 1_500_000);
});

test("missing vlan and password group stay undefined", () => {
  const snapshot = fixture("client-missing.json") as MerakiClientSnapshot;
  const observation = normalizeMerakiClientSnapshot(config, snapshot, "2026-12-07T12:00:00.000Z");

  assert.ok(observation);
  assert.equal(observation.observedVlan, undefined);
  assert.equal(observation.credentialGroup, undefined);
  assert.equal("observedVlan" in observation, false);
  assert.equal("credentialGroup" in observation, false);
  assert.equal(observation.collectedAt, "2026-12-07T12:00:00.000Z");
});

test("wired client records connection type and drops vlan zero", () => {
  const snapshot = fixture("client-wired.json") as MerakiClientSnapshot;
  const observation = normalizeMerakiClientSnapshot(config, snapshot, "2026-12-07T12:00:00.000Z");

  assert.ok(observation);
  assert.equal(observation.connectionType, "wired");
  assert.equal(observation.apId, "Q000-0000-0002");
  assert.equal(observation.observedVlan, undefined);
  assert.equal(observation.credentialGroup, undefined);
});

test("identity PSK secrets are stripped while the group name remains", () => {
  const cleaned = stripIdentityPskSecrets({
    groupPolicyId: "100",
    name: "MB100-EXAMPLE-A-MEMBER",
    passphrase: "do-not-keep-this-secret",
    password: "also-secret",
    pskGroup: "MB100-EXAMPLE-A-MEMBER"
  });

  assert.equal(cleaned.pskGroup, "MB100-EXAMPLE-A-MEMBER");
  assert.equal(cleaned.name, "MB100-EXAMPLE-A-MEMBER");
  assert.equal("passphrase" in cleaned, false);
  assert.equal("password" in cleaned, false);
  assert.equal(JSON.stringify(cleaned).includes("do-not-keep-this-secret"), false);
});

test("raw client payload does not keep a passphrase", () => {
  const observation = normalizeMerakiClientSnapshot(config, {
    mac: "02:00:00:00:00:14",
    passphrase: "do-not-keep-this-secret",
    pskGroup: "MB100-EXAMPLE-A-MEMBER",
    status: "Online"
  } as MerakiClientSnapshot, "2026-12-07T12:00:00.000Z");

  assert.ok(observation);
  assert.equal(JSON.stringify(observation).includes("do-not-keep-this-secret"), false);
  assert.equal(observation.credentialGroup, "MB100-EXAMPLE-A-MEMBER");
});

test("client list follows Link pagination and never calls identity PSKs", async () => {
  const pageOne = fixture("clients-page-1.json");
  const pageTwo = fixture("clients-page-2.json");
  const requested: string[] = [];
  const observations = await listMerakiObservations(client, { perPage: 2, timespanSeconds: 300 }, {
    fetchImpl: async (input) => {
      const url = String(input);
      requested.push(url);
      const page = requested.length === 1 ? pageOne : pageTwo;
      const headers = new Headers();
      if (requested.length === 1) {
        headers.set("link", '<https://api.meraki.com/api/v1/networks/example-network/clients?perPage=2&startingAfter=page-2>; rel="next"');
      }
      return new Response(JSON.stringify(page), { headers, status: 200 });
    },
    now: () => 1_700_000_000_000,
    rateWindow: [],
    sleep: async () => undefined
  });

  assert.equal(observations.length, 2);
  assert.equal(observations[0]?.observedVlan, "120");
  assert.equal(observations[0]?.credentialGroup, "MB100-EXAMPLE-A-MEMBER");
  assert.equal(observations[1]?.observedVlan, undefined);
  assert.equal(observations.every((observation) => observation.collectedAt === observations[0]?.collectedAt), true);
  assert.equal(requested.length, 2);
  assert.equal(requested.every((url) => url.includes("/clients")), true);
  assert.equal(requested.some((url) => url.toLowerCase().includes("identitypsk")), false);
});

test("429 honors Retry-After and stops after a bounded number of attempts", async () => {
  let calls = 0;
  const sleeps: number[] = [];
  await assert.rejects(
    () => listMerakiClientSnapshots(client, {}, {
      fetchImpl: async () => {
        calls += 1;
        return new Response(JSON.stringify({ errors: [client.apiKey] }), {
          headers: { "retry-after": "0" },
          status: 429
        });
      },
      maxAttempts: 3,
      now: () => 1_700_000_000_000,
      rateWindow: [],
      sleep: async (ms) => {
        sleeps.push(ms);
      }
    }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /Meraki API 429/);
      assert.equal(error.message.includes(client.apiKey), false);
      assert.match(error.message, /\[redacted\]/);
      return true;
    }
  );

  assert.equal(calls, 3);
  assert.ok(sleeps.includes(0));
});

test("429 then success returns the client page", async () => {
  let calls = 0;
  const rows = await listMerakiClientSnapshots(client, {}, {
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("slow down", {
          headers: { "retry-after": "0" },
          status: 429
        });
      }
      return new Response(JSON.stringify(fixture("clients-page-2.json")), { status: 200 });
    },
    now: () => 1_700_000_000_000,
    rateWindow: [],
    sleep: async () => undefined
  });

  assert.equal(calls, 2);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.mac, "02:00:00:00:00:22");
});

test("error bodies redact the API key and long tokens", () => {
  const redacted = redactApiError(`key ${client.apiKey} token abcdefghijklmnopqrstuvwxyz`, client.apiKey);
  assert.equal(redacted.includes(client.apiKey), false);
  assert.match(redacted, /\[redacted\]/);
  assert.equal(redacted.includes("abcdefghijklmnopqrstuvwxyz"), false);
});

test("requests inside a burst wait for the per-organization gap", async () => {
  let clock = 5_000;
  const sleeps: number[] = [];
  const stamps: number[] = [];
  const now = () => clock;
  const sleep = async (ms: number) => {
    sleeps.push(ms);
    clock += ms;
  };

  await paceMerakiRequest(stamps, now, sleep);
  await paceMerakiRequest(stamps, now, sleep);

  assert.deepEqual(sleeps, [100]);
  assert.equal(stamps[1] - stamps[0], 100);
});

test("env client reads the key only from the environment", () => {
  const meraki = getMerakiClientFromEnv({
    MERAKI_API_KEY: "env-key-not-for-git-000001",
    MERAKI_NETWORK_ID: "example-network",
    MERAKI_SITE_ID: " example-site ",
    NODE_ENV: "test"
  });

  assert.equal(meraki.config.networkId, "example-network");
  assert.equal(meraki.config.siteId, "example-site");
  assert.equal(meraki.apiKey, "env-key-not-for-git-000001");
});

test("demo and omada normalizers omit the new meraki fields", async () => {
  const demo = await demoNetworkProvider.listObservations();
  assert.ok(demo.length >= 6);
  for (const observation of demo) {
    assert.equal(observation.observedVlan, undefined);
    assert.equal(observation.credentialGroup, undefined);
    assert.equal(observation.collectedAt, undefined);
  }

  const omadaConfig: OmadaProviderConfig = {
    displayName: "Omada",
    id: "omada-shape",
    serviceTier: "essentials",
    siteId: "example-site",
    siteName: "Example Site",
    type: "omada"
  };
  const omada = normalizeOmadaClientSnapshot(omadaConfig, {
    apName: "Example AP-01",
    clientName: "example-laptop",
    downloadByte: 830_000_000,
    ipAddress: "192.0.2.44",
    lastSeen: 1787356800,
    mac: "02:aa:bb:cc:dd:44",
    ssid: "Guest WiFi",
    status: "CONNECTED",
    uploadByte: 125_000_000
  }, "2026-12-07T12:00:00.000Z");

  assert.ok(omada);
  assert.equal(omada.observedVlan, undefined);
  assert.equal(omada.credentialGroup, undefined);
  assert.equal(omada.mac, "02:aa:bb:cc:dd:44");
  assert.equal(omada.ip, "192.0.2.44");
  assert.equal(omada.ssid, "Guest WiFi");
});
