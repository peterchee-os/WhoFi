import { existsSync, readFileSync } from "node:fs";
import { redactSecrets } from "../store/redact";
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

export async function loadCompanyNetworkRegistryResolved(env: NodeJS.ProcessEnv = process.env): Promise<CompanyRegistryIndex> {
  const { openStores, resolveStorageBackend } = await import("../store");
  const resolved = await resolveStorageBackend(env);
  if (resolved.backend !== "supabase") return loadCompanyNetworkRegistry(env);

  try {
    const entries = await (await openStores(env)).registry.read();
    if (!entries) return loadCompanyNetworkRegistry(env);
    return indexCompanyRegistry(parseCompanyNetworkRegistry({ entries }), false);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Company registry read failed";
    console.warn(`Company registry Supabase read failed: ${redactSecrets(message, env)}`);
    return loadCompanyNetworkRegistry(env);
  }
}
