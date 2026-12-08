import { emptyReviewRecords, type ReviewRecords } from "../review-state";
import type { CompanyRegistryEntry } from "../registry/company-network-registry";
import { defaultSnapshotReviewPolicy, normalizeSnapshotReviewPolicy, type SnapshotReviewPolicy } from "../snapshot-history";
import { stripRawFields } from "./json";
import { createLocalRetention } from "./local-retention";
import { createReviewStateStore } from "./review-store";
import type { SnapshotArchive, WhoFiStores } from "./types";

export function createMemoryStores(secret = ""): WhoFiStores {
  let records: ReviewRecords = emptyReviewRecords();
  let archive: SnapshotArchive = { captures: [], entries: [] };
  let policy: SnapshotReviewPolicy = defaultSnapshotReviewPolicy;
  let registry: CompanyRegistryEntry[] | null = null;
  const snapshots = {
    async read() {
      return structuredClone(archive);
    },
    async write(next: SnapshotArchive) {
      archive = stripRawFields(structuredClone(next));
    }
  };
  const reviewState = createReviewStateStore({
    load: async () => structuredClone(records),
    save: async (next) => {
      records = structuredClone(next);
    },
    secret
  });
  return {
    backend: "memory",
    registry: {
      async read() {
        return registry ? structuredClone(registry) : null;
      },
      async write(entries: CompanyRegistryEntry[]) {
        registry = structuredClone(entries);
      }
    },
    retention: createLocalRetention(snapshots, reviewState),
    reviewPolicy: {
      async read() {
        return policy;
      },
      async write(next: SnapshotReviewPolicy) {
        policy = normalizeSnapshotReviewPolicy(next);
      }
    },
    reviewState,
    snapshots
  };
}
