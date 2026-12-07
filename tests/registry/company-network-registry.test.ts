import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadCompanyNetworkRegistry } from "../../lib/registry/load-company-network-registry.ts";
import {
  indexCompanyRegistry,
  parseCompanyNetworkRegistry
} from "../../lib/registry/company-network-registry.ts";

const example = JSON.parse(readFileSync(new URL("../../config/company-network-registry.example.json", import.meta.url), "utf8"));

test("example registry parses fictional companies", () => {
  const entries = parseCompanyNetworkRegistry(example);
  assert.equal(entries.length, 2);
  assert.equal(entries[0]?.companyShort, "Example A");
  assert.equal(entries[0]?.credentialGroup, "MB100-EXAMPLE-A-MEMBER");
  assert.equal(entries[0]?.vlan, "120");
});

test("registry rejects a secret field without echoing it", () => {
  assert.throws(
    () => parseCompanyNetworkRegistry({
      entries: [
        {
          companyDisplay: "Example Tenant A",
          companyKey: "yardi-example-a",
          companyShort: "Example A",
          passphrase: "do-not-store-this",
          site: "example-site",
          vlan: "120"
        }
      ]
    }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, "Company registry rejected a secret field");
      assert.equal(error.message.includes("do-not-store-this"), false);
      return true;
    }
  );
});

test("two entries for one VLAN are a registry error", () => {
  assert.throws(
    () => parseCompanyNetworkRegistry({
      entries: [
        {
          companyDisplay: "Example Tenant A",
          companyKey: "yardi-example-a",
          companyShort: "Example A",
          site: "example-site",
          vlan: "120"
        },
        {
          companyDisplay: "Example Tenant B",
          companyKey: "yardi-example-b",
          companyShort: "Example B",
          site: "example-site",
          vlan: "120"
        }
      ]
    }),
    /more than one entry for VLAN 120/
  );
});

test("expired registry entries are ignored", () => {
  const index = indexCompanyRegistry(parseCompanyNetworkRegistry({
    entries: [
      {
        companyDisplay: "Example Tenant A",
        companyKey: "yardi-example-a",
        companyShort: "Example A",
        site: "example-site",
        validTo: "2020-01-01",
        vlan: "120"
      }
    ]
  }));
  const at = new Date("2026-12-07T00:00:00.000Z");
  assert.equal(index.lookupVlan("example-site", "120", at), undefined);
});

test("missing registry file loads as empty", () => {
  const registry = loadCompanyNetworkRegistry({
    NODE_ENV: "test",
    WHOFI_COMPANY_REGISTRY_PATH: join(tmpdir(), "missing-whofi-registry.json")
  });
  assert.equal(registry.missing, true);
  assert.equal(registry.entries.length, 0);
});

test("loader reads a private registry path", () => {
  const dir = mkdtempSync(join(tmpdir(), "whofi-registry-"));
  const path = join(dir, "registry.json");
  writeFileSync(path, JSON.stringify(example));
  const registry = loadCompanyNetworkRegistry({
    NODE_ENV: "test",
    WHOFI_COMPANY_REGISTRY_PATH: path
  });
  assert.equal(registry.missing, false);
  assert.equal(registry.lookupCredential("example-site", "MB200-EXAMPLE-B-MEMBER", new Date("2026-12-07T00:00:00.000Z"))?.companyShort, "Example B");
});
