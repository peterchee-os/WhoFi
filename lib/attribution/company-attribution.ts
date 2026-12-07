import type {
  CompanyRegistryEntry,
  CompanyRegistryIndex
} from "../registry/company-network-registry";

export type CompanyMatchStatus =
  | "match"
  | "vlan_only"
  | "credential_only"
  | "conflict"
  | "unmapped"
  | "unknown";

export type CompanyAttribution = {
  status: CompanyMatchStatus;
  companyKey?: string;
  companyDisplay?: string;
  vlan?: string;
  credentialGroup?: string;
  reason: string;
};

export type CompanyAttributionInput = {
  site: string;
  credentialGroup?: string;
  vlan?: string;
  at?: Date;
};

export function attributeCompany(input: CompanyAttributionInput, index: CompanyRegistryIndex): CompanyAttribution {
  const at = input.at ?? new Date();
  const credentialGroup = clean(input.credentialGroup);
  const vlan = clean(input.vlan);
  const byGroup = credentialGroup ? index.lookupCredential(input.site, credentialGroup, at) : undefined;
  const byVlan = vlan ? index.lookupVlan(input.site, vlan, at) : undefined;

  if (!credentialGroup && !vlan) {
    return {
      reason: "No password group or VLAN reported.",
      status: "unknown"
    };
  }

  if (byGroup && byVlan && byGroup.companyKey !== byVlan.companyKey) {
    const groupName = shortName(byGroup);
    const vlanName = shortName(byVlan);
    return {
      companyDisplay: `${groupName} / ${vlanName}`,
      companyKey: byGroup.companyKey,
      credentialGroup,
      reason: `Password group says ${groupName}, VLAN says ${vlanName}.`,
      status: "conflict",
      vlan
    };
  }

  if (byGroup && byVlan) {
    const name = shortName(byGroup);
    return {
      companyDisplay: name,
      companyKey: byGroup.companyKey,
      credentialGroup,
      reason: `${name} matches the password group and VLAN ${vlan}.`,
      status: "match",
      vlan
    };
  }

  if (byVlan) {
    const name = shortName(byVlan);
    return {
      companyDisplay: name,
      companyKey: byVlan.companyKey,
      ...(credentialGroup ? { credentialGroup } : {}),
      reason: credentialGroup
        ? `VLAN ${vlan} maps to ${name}. Password group ${credentialGroup} is not in the registry.`
        : `VLAN ${vlan} maps to ${name}. No password group reported.`,
      status: "vlan_only",
      vlan
    };
  }

  if (byGroup) {
    const name = shortName(byGroup);
    return {
      companyDisplay: name,
      companyKey: byGroup.companyKey,
      credentialGroup,
      reason: vlan
        ? `Password group ${credentialGroup} maps to ${name}. VLAN ${vlan} is not in the registry.`
        : `Password group ${credentialGroup} maps to ${name}. No VLAN reported.`,
      status: "credential_only",
      ...(vlan ? { vlan } : {})
    };
  }

  return {
    ...(credentialGroup ? { credentialGroup } : {}),
    reason: "No registry entry for this password group or VLAN.",
    status: "unmapped",
    ...(vlan ? { vlan } : {})
  };
}

function shortName(entry: CompanyRegistryEntry) {
  return entry.companyShort || entry.companyDisplay;
}

function clean(value?: string) {
  const text = value?.trim();
  return text ? text : undefined;
}
