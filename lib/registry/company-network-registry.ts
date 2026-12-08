export type CompanyRegistryEntry = {
  site: string;
  provider?: string;
  credentialGroup?: string;
  vlan?: string;
  companyKey: string;
  companyDisplay: string;
  companyShort: string;
  validFrom?: string;
  validTo?: string | null;
};

export type CompanyRegistryIndex = {
  entries: CompanyRegistryEntry[];
  missing: boolean;
  lookupCredential: (site: string, credentialGroup: string, at: Date) => CompanyRegistryEntry | undefined;
  lookupVlan: (site: string, vlan: string, at: Date) => CompanyRegistryEntry | undefined;
};

export function parseCompanyNetworkRegistry(value: unknown): CompanyRegistryEntry[] {
  assertNoSecrets(value);
  if (!value || typeof value !== "object" || Array.isArray(value) || !("entries" in value) || !Array.isArray(value.entries)) {
    throw new Error("Company registry must be an object with an entries array");
  }

  const entries = value.entries.map(readEntry);
  assertUnique(entries, "vlan");
  assertUnique(entries, "credentialGroup");
  return entries;
}

export function indexCompanyRegistry(entries: CompanyRegistryEntry[], missing = false): CompanyRegistryIndex {
  return {
    entries,
    lookupCredential(site, credentialGroup, at) {
      return findActive(entries, site, "credentialGroup", credentialGroup, at);
    },
    lookupVlan(site, vlan, at) {
      return findActive(entries, site, "vlan", vlan, at);
    },
    missing
  };
}

export function emptyCompanyRegistry(): CompanyRegistryIndex {
  return indexCompanyRegistry([], true);
}

function readEntry(value: unknown, index: number): CompanyRegistryEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Company registry entry ${index + 1} is not an object`);
  }

  const record = value as Record<string, unknown>;
  const site = readRequiredText(record.site, `entry ${index + 1} site`);
  const companyKey = readRequiredText(record.companyKey, `entry ${index + 1} companyKey`);
  const companyDisplay = readRequiredText(record.companyDisplay ?? record.companyShort, `entry ${index + 1} companyDisplay`);
  const companyShort = readRequiredText(record.companyShort ?? record.companyDisplay, `entry ${index + 1} companyShort`);
  const credentialGroup = readOptionalText(record.credentialGroup);
  const vlan = readVlan(record.vlan);
  if (!credentialGroup && !vlan) {
    throw new Error(`Company registry entry ${index + 1} needs a VLAN or password group`);
  }

  return {
    companyDisplay,
    companyKey,
    companyShort,
    site,
    ...(readOptionalText(record.provider) ? { provider: readOptionalText(record.provider) } : {}),
    ...(credentialGroup ? { credentialGroup } : {}),
    ...(vlan ? { vlan } : {}),
    ...(readOptionalText(record.validFrom) ? { validFrom: readOptionalText(record.validFrom) } : {}),
    validTo: record.validTo === null ? null : readOptionalText(record.validTo) ?? null
  };
}

function findActive(
  entries: CompanyRegistryEntry[],
  site: string,
  field: "credentialGroup" | "vlan",
  expected: string,
  at: Date
) {
  const matches = entries.filter((entry) => entry.site === site && entry[field] === expected && isActive(entry, at));
  return matches[0];
}

function assertUnique(entries: CompanyRegistryEntry[], field: "credentialGroup" | "vlan") {
  const seen = new Set<string>();
  for (const entry of entries) {
    const value = entry[field];
    if (!value) continue;
    const key = `${entry.site}\n${value}`;
    if (seen.has(key)) {
      const label = field === "vlan" ? `VLAN ${value}` : `password group ${value}`;
      throw new Error(`Company registry has more than one entry for ${label} at ${entry.site}`);
    }
    seen.add(key);
  }
}

function isActive(entry: CompanyRegistryEntry, at: Date) {
  const day = at.toISOString().slice(0, 10);
  if (entry.validFrom && entry.validFrom > day) return false;
  if (entry.validTo && entry.validTo < day) return false;
  return true;
}

export function assertNoSecretFields(value: unknown) {
  assertNoSecrets(value);
}

function assertNoSecrets(value: unknown) {
  if (Array.isArray(value)) {
    value.forEach(assertNoSecrets);
    return;
  }
  if (!value || typeof value !== "object") return;

  for (const [key, child] of Object.entries(value)) {
    const normalized = key.toLowerCase().replace(/[_-]/g, "");
    if (
      normalized === "passphrase"
      || normalized === "password"
      || normalized === "psk"
      || normalized === "apikey"
      || normalized.includes("passphrase")
      || normalized.includes("password")
    ) {
      throw new Error("Company registry rejected a secret field");
    }
    assertNoSecrets(child);
  }
}

function readRequiredText(value: unknown, label: string) {
  const text = readOptionalText(value);
  if (!text) throw new Error(`Company registry ${label} is required`);
  return text;
}

function readOptionalText(value: unknown) {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text || undefined;
}

function readVlan(value: unknown) {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value === 0) return undefined;
    return String(value);
  }
  const text = readOptionalText(value);
  if (!text || text === "0") return undefined;
  return text;
}
