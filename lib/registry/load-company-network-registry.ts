import { existsSync, readFileSync } from "node:fs";
import {
  emptyCompanyRegistry,
  indexCompanyRegistry,
  parseCompanyNetworkRegistry,
  type CompanyRegistryIndex
} from "./company-network-registry";

export function companyRegistryPath(env: NodeJS.ProcessEnv = process.env) {
  const configured = env.WHOFI_COMPANY_REGISTRY_PATH?.trim();
  return configured || ".whofi/company-network-registry.json";
}

export function loadCompanyNetworkRegistry(env: NodeJS.ProcessEnv = process.env): CompanyRegistryIndex {
  const path = companyRegistryPath(env);
  if (!existsSync(/* turbopackIgnore: true */ path)) return emptyCompanyRegistry();

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"));
  } catch {
    throw new Error("Company registry file is not valid JSON");
  }

  return indexCompanyRegistry(parseCompanyNetworkRegistry(parsed), false);
}
