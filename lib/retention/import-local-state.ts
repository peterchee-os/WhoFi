import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { assertNoSecretFields } from "../registry/company-network-registry";
import { parseCompanyNetworkRegistry } from "../registry/company-network-registry";
import { normalizeStoredReviewState, type StoredReviewState } from "../review-state";
import { importSnapshotArchive, validateSnapshotArchiveImport } from "../snapshot-history-store";
import { openStores } from "../store";

export type LocalImportSummary = {
  bindings: number;
  captures: number;
  companyEntries: number;
  dryRun: boolean;
  entries: number;
  ignores: number;
  profiles: number;
};

export async function importLocalState(options: {
  confirm?: boolean;
  env?: NodeJS.ProcessEnv;
  packagePath?: string;
  whofiDir?: string;
}): Promise<LocalImportSummary> {
  const env = options.env ?? process.env;
  const directory = options.whofiDir || join(process.cwd(), ".whofi");
  const dryRun = options.confirm !== true;
  const snapshotFile = await readJsonOptional(join(directory, "snapshot-history.json"));
  const registryFile = await readJsonOptional(join(directory, "company-network-registry.json"));
  const packageFile = options.packagePath ? await readJsonOptional(options.packagePath) : undefined;
  for (const value of [snapshotFile, registryFile, packageFile]) {
    if (value !== undefined) assertNoSecretFields(value);
  }

  const registryEntries = registryFile === undefined ? [] : parseCompanyNetworkRegistry(registryFile);
  const reviewPackage = packageFile === undefined ? undefined : readOperatorPackage(packageFile);
  const archive = snapshotArchive(snapshotFile);
  const archiveSummary = await validateSnapshotArchiveImport(archive, env);
  const summary: LocalImportSummary = {
    bindings: reviewPackage ? Object.keys(reviewPackage.profileOverrides).length : 0,
    captures: archiveSummary.importableCaptures,
    companyEntries: registryEntries.length,
    dryRun,
    entries: archiveSummary.importableEntries,
    ignores: reviewPackage
      ? reviewPackage.ignoredCompanyReviewIds.length + reviewPackage.ignoredProfileSuggestionIds.length
      : 0,
    profiles: reviewPackage?.importedProfiles.length ?? 0
  };
  if (dryRun) return summary;

  const stores = await openStores(env);
  if (registryEntries.length > 0) await stores.registry.write(registryEntries);
  if (archive.captures.length > 0 || archive.entries.length > 0) {
    await importSnapshotArchive(archive, env);
  }
  if (reviewPackage) await mergeOperatorPackage(reviewPackage, env);
  return summary;
}

async function mergeOperatorPackage(reviewPackage: OperatorPackage, env: NodeJS.ProcessEnv) {
  const snapshot = await (await openStores(env)).reviewState.read();
  const next: StoredReviewState = {
    ...snapshot.state,
    ignoredCompanyReviewIds: unique([...snapshot.state.ignoredCompanyReviewIds, ...reviewPackage.ignoredCompanyReviewIds]),
    ignoredProfileSuggestionIds: unique([
      ...snapshot.state.ignoredProfileSuggestionIds,
      ...reviewPackage.ignoredProfileSuggestionIds
    ]),
    importedProfiles: mergeProfiles(snapshot.state.importedProfiles, reviewPackage.importedProfiles),
    profileOverrides: { ...snapshot.state.profileOverrides, ...reviewPackage.profileOverrides },
    riskOverrides: { ...snapshot.state.riskOverrides, ...reviewPackage.riskOverrides },
    statusOverrides: { ...snapshot.state.statusOverrides, ...reviewPackage.statusOverrides }
  };
  const result = await (await openStores(env)).reviewState.write(normalizeStoredReviewState(next), snapshot.revisions);
  if (!result.ok) throw new Error("Review state changed during import");
}

function mergeProfiles(current: StoredReviewState["importedProfiles"], incoming: StoredReviewState["importedProfiles"]) {
  const byId = new Map(current.map((profile) => [profile.id, profile]));
  for (const profile of incoming) byId.set(profile.id, profile);
  const profiles: StoredReviewState["importedProfiles"] = [];
  byId.forEach((profile) => profiles.push(profile));
  return profiles;
}

function unique(values: string[]) {
  return values.filter((value, index) => values.indexOf(value) === index);
}

type OperatorPackage = {
  ignoredCompanyReviewIds: string[];
  ignoredProfileSuggestionIds: string[];
  importedProfiles: StoredReviewState["importedProfiles"];
  profileOverrides: Record<string, string>;
  riskOverrides: Record<string, string>;
  statusOverrides: Record<string, string>;
};

function readOperatorPackage(value: unknown): OperatorPackage {
  const normalized = normalizeStoredReviewState({
    ...(value && typeof value === "object" ? value as object : {}),
    notificationSettings: undefined
  });
  return {
    ignoredCompanyReviewIds: normalized.ignoredCompanyReviewIds,
    ignoredProfileSuggestionIds: normalized.ignoredProfileSuggestionIds,
    importedProfiles: normalized.importedProfiles,
    profileOverrides: normalized.profileOverrides,
    riskOverrides: normalized.riskOverrides,
    statusOverrides: normalized.statusOverrides
  };
}

function snapshotArchive(value: unknown) {
  if (!value || typeof value !== "object") return { captures: [], entries: [] };
  if (Array.isArray(value)) return { captures: [], entries: value };
  const record = value as { captures?: unknown; entries?: unknown };
  return {
    captures: Array.isArray(record.captures) ? record.captures : [],
    entries: Array.isArray(record.entries) ? record.entries : []
  };
}

async function readJsonOptional(filePath: string) {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as unknown;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}
