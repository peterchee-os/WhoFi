import { defaultSnapshotReviewPolicy, normalizeSnapshotReviewPolicy, type SnapshotReviewPolicy } from "../snapshot-history";
import type { CompanyRegistryEntry } from "../registry/company-network-registry";
import { parseCompanyNetworkRegistry } from "../registry/company-network-registry";
import { deviceKeyParts } from "../device-key";
import { createReviewStateStore } from "./review-store";
import {
  archiveFromRows,
  archivePayload,
  policyFromRow,
  registryFromRows,
  reviewRecordsFromRows
} from "./rows";
import type { TableIo } from "./table-io";
import type { DeviceDeleteCounts, PurgeCounts, WhoFiStores } from "./types";

export function createRemoteStores(io: TableIo, secret: string): WhoFiStores {
  const reviewState = createReviewStateStore({
    apply: async (payload) => {
      const result = await io.rpc("apply_review_state", { payload });
      return Boolean(result && typeof result === "object" && "ok" in result && result.ok === true);
    },
    load: async () => reviewRecordsFromRows({
      activity: await io.select("activity_log"),
      alerts: await io.select("alert"),
      devices: await io.select("device_review_state"),
      emails: await io.select("email_delivery"),
      ignores: await io.select("review_ignore"),
      notifications: await io.select("notification_settings"),
      profiles: await io.select("profile")
    }),
    secret
  });

  return {
    backend: "supabase",
    registry: {
      async read() {
        return registryFromRows(await io.select("company_registry_entry"));
      },
      async write(entries: CompanyRegistryEntry[]) {
        const parsed = parseCompanyNetworkRegistry({ entries });
        const result = await io.rpc("replace_company_registry", { entries: parsed });
        if (!result || typeof result !== "object" || !("ok" in result) || result.ok !== true) {
          throw new Error("Company registry rejected a secret field");
        }
      }
    },
    retention: {
      async deleteDevice(deviceId, dryRun) {
        const deviceKey = deviceStorageKey(deviceId, secret);
        const result = await io.rpc("delete_device_data", {
          dry_run: dryRun,
          target_device_key: deviceKey
        });
        return deleteCounts(result, dryRun);
      },
      async purge({ dryRun, observationDays, snapshotDays }) {
        const result = await io.rpc("purge_expired_data", {
          dry_run: dryRun,
          observation_days: observationDays,
          snapshot_days: snapshotDays
        });
        return purgeCounts(result, dryRun);
      }
    },
    reviewPolicy: {
      async read() {
        const rows = await io.select("snapshot_review_policy");
        const global = rows.find((row) => row.scope === "global") ?? rows[0];
        const stored = policyFromRow(global);
        return stored ? normalizeSnapshotReviewPolicy(stored) : defaultSnapshotReviewPolicy;
      },
      async write(policy: SnapshotReviewPolicy) {
        await io.rpc("replace_snapshot_review_policy", {
          next_policy: normalizeSnapshotReviewPolicy(policy)
        });
      }
    },
    reviewState,
    snapshots: {
      async read() {
        return archiveFromRows(await io.select("snapshot_capture"), await io.select("snapshot_history_entry"));
      },
      async write(archive) {
        const result = await io.rpc("replace_snapshot_archive", { payload: archivePayload(archive) });
        if (!result || typeof result !== "object" || !("ok" in result) || result.ok !== true) {
          throw new Error("Snapshot archive was rejected");
        }
      }
    }
  };
}

function deviceStorageKey(deviceId: string, secret: string) {
  if (/^[0-9a-f]{64}$/i.test(deviceId.split(":").at(-1) ?? "") && deviceId.includes(":")) {
    return deviceId;
  }
  return deviceKeyParts(deviceId, secret).deviceKey;
}

function purgeCounts(result: unknown, dryRun: boolean): PurgeCounts {
  const record = result && typeof result === "object" ? result as Record<string, unknown> : {};
  return {
    captures: numberValue(record.captures),
    dryRun,
    entries: numberValue(record.entries),
    observations: numberValue(record.observations),
    sessions: numberValue(record.sessions)
  };
}

function deleteCounts(result: unknown, dryRun: boolean): DeviceDeleteCounts {
  const record = result && typeof result === "object" ? result as Record<string, unknown> : {};
  return {
    activity: numberValue(record.activity),
    alerts: numberValue(record.alerts),
    capturesTouched: numberValue(record.capturesTouched),
    devices: numberValue(record.devices),
    dryRun,
    observations: numberValue(record.observations),
    reviewRows: numberValue(record.reviewRows),
    sessions: numberValue(record.sessions)
  };
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
