import assert from "node:assert/strict";
import test from "node:test";
import { attributeCompany } from "../../lib/attribution/company-attribution.ts";
import { indexCompanyRegistry, parseCompanyNetworkRegistry } from "../../lib/registry/company-network-registry.ts";
import { registryFromRows } from "../../lib/store/rows.ts";

const fileEntries = parseCompanyNetworkRegistry({
  entries: [
    {
      companyDisplay: "Example Tenant A",
      companyKey: "yardi-example-a",
      companyShort: "Example A",
      credentialGroup: "MB100-EXAMPLE-A-MEMBER",
      site: "example-site",
      validTo: "2020-01-01",
      vlan: "120"
    },
    {
      companyDisplay: "Example Tenant B",
      companyKey: "yardi-example-b",
      companyShort: "Example B",
      site: "example-site",
      vlan: "130"
    }
  ]
});

test("registry rows attribute companies the same way as file entries", () => {
  const rows = registryFromRows([
    {
      company_display: "Example Tenant A",
      company_key: "yardi-example-a",
      company_short: "Example A",
      credential_group: "MB100-EXAMPLE-A-MEMBER",
      site: "example-site",
      valid_to: "2020-01-01",
      vlan: "120"
    },
    {
      company_display: "Example Tenant B",
      company_key: "yardi-example-b",
      company_short: "Example B",
      site: "example-site",
      vlan: "130"
    }
  ]);
  const at = new Date("2026-12-07T00:00:00.000Z");
  const fromRows = indexCompanyRegistry(rows, false);
  const fromFile = indexCompanyRegistry(fileEntries, false);
  assert.equal(fromRows.lookupVlan("example-site", "120", at), undefined);
  assert.equal(
    attributeCompany({ site: "example-site", vlan: "130" }, fromRows).companyDisplay,
    attributeCompany({ site: "example-site", vlan: "130" }, fromFile).companyDisplay
  );
  assert.equal(attributeCompany({ site: "example-site", vlan: "130" }, fromRows).companyDisplay, "Example B");
});
