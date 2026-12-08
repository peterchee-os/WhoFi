import {
  emptyReviewRecords,
  planReviewWrite,
  snapshotFromRecords,
  type ReviewRecords,
  type ReviewSnapshot,
  type StoredReviewState
} from "../review-state";
import type { ReviewStateStore } from "./types";

export function createReviewStateStore(options: {
  apply?: (payload: Record<string, unknown>) => Promise<boolean>;
  load: () => Promise<ReviewRecords>;
  save?: (records: ReviewRecords) => Promise<void>;
  secret?: string;
}): ReviewStateStore {
  return {
    async read() {
      return snapshotFromRecords(await options.load());
    },
    async write(state: StoredReviewState, expected: Record<string, string>) {
      const current = await options.load();
      const planned = planReviewWrite(current, state, expected, options.secret ?? "");
      if (!planned.ok) {
        return { ok: false, snapshot: snapshotFromRecords(current), status: 409 };
      }
      if (options.apply) {
        const accepted = await options.apply(planned.plan.payload);
        if (!accepted) {
          return { ok: false, snapshot: snapshotFromRecords(await options.load()), status: 409 };
        }
      }
      if (options.save) await options.save(planned.plan.records);
      return { ok: true, snapshot: snapshotFromRecords(planned.plan.records) };
    }
  };
}

export async function readReviewRecordsOrEmpty(load: () => Promise<ReviewRecords | undefined>) {
  return (await load()) ?? emptyReviewRecords();
}

export type { ReviewSnapshot };
