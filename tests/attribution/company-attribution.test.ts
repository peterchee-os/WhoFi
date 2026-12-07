import assert from "node:assert/strict";
import test from "node:test";
import { attributeCompany, type CompanyMatchStatus } from "../../lib/attribution/company-attribution.ts";
import { demoDevices } from "../../lib/demo-data.ts";
import { attributeDemoCompany } from "../../lib/demo-company.ts";
import { indexCompanyRegistry, parseCompanyNetworkRegistry } from "../../lib/registry/company-network-registry.ts";

const at = new Date("2026-12-07T00:00:00.000Z");

test("demo devices cover every company match status", () => {
  const statuses = new Set(demoDevices.map((device) => device.companyAttribution?.status));
  const expected: CompanyMatchStatus[] = ["match", "vlan_only", "credential_only", "conflict", "unmapped", "unknown"];
  for (const status of expected) {
    assert.equal(statuses.has(status), true, status);
  }
});

test("attribution does not guess from a hostname", () => {
  const attribution = attributeDemoCompany({
    at,
    credentialGroup: undefined,
    vlan: undefined
  });
  assert.equal(attribution.status, "unknown");
  assert.equal(attribution.companyDisplay, undefined);
});

test("iPSK names match the registry entry, not a parsed company token", () => {
  const almost = attributeDemoCompany({
    at,
    credentialGroup: "MB100-EXAMPLE-A-GUEST",
    vlan: "120"
  });
  assert.equal(almost.status, "vlan_only");
  assert.equal(almost.companyDisplay, "Example A");

  const exact = attributeDemoCompany({
    at,
    credentialGroup: "MB100-EXAMPLE-A-MEMBER",
    vlan: "120"
  });
  assert.equal(exact.status, "match");
  assert.equal(exact.companyDisplay, "Example A");
});

test("conflict names both companies in the reason", () => {
  const attribution = attributeDemoCompany({
    at,
    credentialGroup: "MB100-EXAMPLE-A-MEMBER",
    vlan: "130"
  });
  assert.equal(attribution.status, "conflict");
  assert.equal(attribution.reason, "Password group says Example A, VLAN says Example B.");
});

test("a future registry entry is not active yet", () => {
  const index = indexCompanyRegistry(parseCompanyNetworkRegistry({
    entries: [
      {
        companyDisplay: "Example Tenant A",
        companyKey: "yardi-example-a",
        companyShort: "Example A",
        site: "example-site",
        validFrom: "2027-01-01",
        vlan: "120"
      }
    ]
  }));
  const attribution = attributeCompany({
    at,
    site: "example-site",
    vlan: "120"
  }, index);
  assert.equal(attribution.status, "unmapped");
});
