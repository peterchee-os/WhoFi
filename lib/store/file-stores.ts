import { join } from "node:path";
import {
  emptyReviewRecords,
  type ReviewRecords
} from "../review-state";
import {
  parseCompanyNetworkRegistry,
  type CompanyRegistryEntry
} from "../registry/company-network-registry";
import { companyRegistryPath, loadCompanyNetworkRegistry } from "../registry/load-company-network-registry";
import {
  defaultSnapshotReviewPolicy,
  normalizeSnapshotReviewPolicy,
  type SnapshotCaptureRecord,
  type SnapshotHistoryEntry,
  type SnapshotReviewPolicy
} from "../snapshot-history";
import { readJsonFile, writeJsonFile } from "./atomic-file";
import { stripRawFields } from "./json";
import { createReviewStateStore } from "./review-store";
import { createLocalRetention } from "./local-retention";
import type { SnapshotArchive, WhoFiStores } from "./types";

export function createFileStores(env: NodeJS.ProcessEnv = process.env): WhoFiStores {
  const snapshots = {
    async read(): Promise<SnapshotArchive> {
      const parsed = await readJsonFile(snapshotPath(env));
      if (!parsed) return { captures: [], entries: [] };
      const entries = Array.isArray(parsed) ? parsed : (parsed as { entries?: unknown }).entries;
      const captures = Array.isArray(parsed) ? [] : (parsed as { captures?: unknown }).captures;
      return {
        captures: Array.isArray(captures) ? captures.filter(isSnapshotCaptureRecord) : [],
        entries: Array.isArray(entries) ? entries.filter(isSnapshotHistoryEntry) : []
      };
    },
    async write(archive: SnapshotArchive) {
      await writeJsonFile(snapshotPath(env), stripRawFields(archive));
    }
  };
  const reviewPolicy = {
    async read(): Promise<SnapshotReviewPolicy> {
      const parsed = await readJsonFile(policyPath(env));
      if (!parsed) return defaultSnapshotReviewPolicy;
      return normalizeSnapshotReviewPolicy(parsed as Partial<SnapshotReviewPolicy>);
    },
    async write(policy: SnapshotReviewPolicy) {
      await writeJsonFile(policyPath(env), normalizeSnapshotReviewPolicy(policy));
    }
  };
  const registry = {
    async read(): Promise<CompanyRegistryEntry[] | null> {
      const index = loadCompanyNetworkRegistry(env);
      return index.missing ? null : index.entries;
    },
    async write(entries: CompanyRegistryEntry[]) {
      const parsed = parseCompanyNetworkRegistry({ entries });
      await writeJsonFile(companyRegistryPath(env), { entries: parsed });
    }
  };
  const reviewState = createReviewStateStore({
    load: async () => {
      const parsed = await readJsonFile(reviewPath(env));
      if (!parsed || typeof parsed !== "object" || !("records" in parsed)) return emptyReviewRecords();
      return (parsed as { records: ReviewRecords }).records;
    },
    save: async (records) => {
      await writeJsonFile(reviewPath(env), { records });
    },
    secret: env.WHOFI_DEVICE_KEY_SECRET ?? ""
  });
  return {
    backend: "file",
    registry,
    retention: createLocalRetention(snapshots, reviewState, activityPath(env)),
    reviewPolicy,
    reviewState,
    snapshots
  };
}

function snapshotPath(env: NodeJS.ProcessEnv) {
  return env.WHOFI_SNAPSHOT_HISTORY_PATH || join(process.cwd(), ".whofi", "snapshot-history.json");
}

function policyPath(env: NodeJS.ProcessEnv) {
  return env.WHOFI_SNAPSHOT_REVIEW_POLICY_PATH || join(process.cwd(), ".whofi", "snapshot-review-policy.json");
}

function reviewPath(env: NodeJS.ProcessEnv) {
  return env.WHOFI_REVIEW_STATE_PATH || join(process.cwd(), ".whofi", "review-state.json");
}

function activityPath(env: NodeJS.ProcessEnv) {
  return env.WHOFI_REVIEW_ACTIVITY_PATH || join(process.cwd(), ".whofi", "review-activity.json");
}

function isSnapshotHistoryEntry(value: unknown): value is SnapshotHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<SnapshotHistoryEntry>;
  return Boolean(
    entry.id &&
      entry.observedAt &&
      entry.source &&
      typeof entry.onlineDevices === "number" &&
      typeof entry.reviewSignals === "number" &&
      typeof entry.totalBytes === "number" &&
      typeof entry.unknownDevices === "number"
  );
}

function isSnapshotCaptureRecord(value: unknown): value is SnapshotCaptureRecord {
  if (!value || typeof value !== "object") return false;
  const capture = value as Partial<SnapshotCaptureRecord>;
  return Boolean(
    capture.id &&
      capture.capturedAt &&
      capture.deviceSnapshot &&
      capture.sessionSnapshot &&
      isSnapshotHistoryEntry(capture.summary)
  );
}
