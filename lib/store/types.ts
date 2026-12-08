import type { CompanyRegistryEntry } from "../registry/company-network-registry";
import type { ReviewRecords, ReviewSnapshot, StoredReviewState } from "../review-state";
import type { SnapshotCaptureRecord, SnapshotHistoryEntry, SnapshotReviewPolicy } from "../snapshot-history";

export type StorageBackendName = "file" | "memory" | "supabase";

export type SnapshotArchive = {
  captures: SnapshotCaptureRecord[];
  entries: SnapshotHistoryEntry[];
};

export type ReviewWriteResult =
  | { ok: true; snapshot: ReviewSnapshot }
  | { ok: false; snapshot: ReviewSnapshot; status: 409 };

export interface ReviewStateStore {
  read(): Promise<ReviewSnapshot>;
  write(state: StoredReviewState, expected: Record<string, string>): Promise<ReviewWriteResult>;
}

export interface SnapshotArchiveStore {
  read(): Promise<SnapshotArchive>;
  write(archive: SnapshotArchive): Promise<void>;
}

export interface ReviewPolicyStore {
  read(): Promise<SnapshotReviewPolicy>;
  write(policy: SnapshotReviewPolicy): Promise<void>;
}

export interface CompanyRegistryStore {
  read(): Promise<CompanyRegistryEntry[] | null>;
  write(entries: CompanyRegistryEntry[]): Promise<void>;
}

export type PurgeCounts = {
  captures: number;
  dryRun: boolean;
  entries: number;
  observations: number;
  sessions: number;
};

export type DeviceDeleteCounts = {
  activity: number;
  alerts: number;
  capturesTouched: number;
  devices: number;
  dryRun: boolean;
  observations: number;
  reviewRows: number;
  sessions: number;
};

export interface RetentionStore {
  deleteDevice(deviceId: string, dryRun: boolean): Promise<DeviceDeleteCounts>;
  purge(input: { dryRun: boolean; now: Date; observationDays: number; snapshotDays: number }): Promise<PurgeCounts>;
}

export type WhoFiStores = {
  backend: StorageBackendName;
  registry: CompanyRegistryStore;
  retention: RetentionStore;
  reviewPolicy: ReviewPolicyStore;
  reviewState: ReviewStateStore;
  snapshots: SnapshotArchiveStore;
};

export type StoredReviewRecords = ReviewRecords;
