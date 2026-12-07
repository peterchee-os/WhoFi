import { attributeCompany, type CompanyAttribution } from "./attribution/company-attribution";
import { indexCompanyRegistry, type CompanyRegistryEntry } from "./registry/company-network-registry";

export const demoSiteId = "demo";

export const demoCompanyEntries: CompanyRegistryEntry[] = [
  {
    companyDisplay: "Example Tenant A",
    companyKey: "yardi-example-a",
    companyShort: "Example A",
    credentialGroup: "MB100-EXAMPLE-A-MEMBER",
    provider: "demo",
    site: demoSiteId,
    validFrom: "2026-01-01",
    validTo: null,
    vlan: "120"
  },
  {
    companyDisplay: "Example Tenant B",
    companyKey: "yardi-example-b",
    companyShort: "Example B",
    credentialGroup: "MB200-EXAMPLE-B-MEMBER",
    provider: "demo",
    site: demoSiteId,
    validFrom: "2026-01-01",
    validTo: null,
    vlan: "130"
  },
  {
    companyDisplay: "Example Staff",
    companyKey: "yardi-example-staff",
    companyShort: "Example Staff",
    provider: "demo",
    site: demoSiteId,
    validFrom: "2026-01-01",
    validTo: null,
    vlan: "140"
  },
  {
    companyDisplay: "Example Tenant C",
    companyKey: "yardi-example-c",
    companyShort: "Example C",
    credentialGroup: "MB300-EXAMPLE-C-GUEST",
    provider: "demo",
    site: demoSiteId,
    validFrom: "2026-01-01",
    validTo: null
  }
];

const demoCompanyIndex = indexCompanyRegistry(demoCompanyEntries);

export function attributeDemoCompany(input: {
  credentialGroup?: string;
  vlan?: string;
  at?: Date;
}): CompanyAttribution {
  return attributeCompany({
    at: input.at,
    credentialGroup: input.credentialGroup,
    site: demoSiteId,
    vlan: input.vlan
  }, demoCompanyIndex);
}
