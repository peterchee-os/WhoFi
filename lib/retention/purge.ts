import { openStores } from "../store";

const defaultObservationDays = 90;
const defaultSnapshotDays = 365;

export function retentionWindows(env: NodeJS.ProcessEnv = process.env) {
  return {
    observationDays: boundedDays(env.WHOFI_RETENTION_OBSERVATION_DAYS, defaultObservationDays),
    snapshotDays: boundedDays(env.WHOFI_RETENTION_SNAPSHOT_DAYS, defaultSnapshotDays)
  };
}

export async function purgeExpiredData(
  env: NodeJS.ProcessEnv = process.env,
  options: { dryRun?: boolean; now?: Date } = {}
) {
  const windows = retentionWindows(env);
  return (await openStores(env)).retention.purge({
    dryRun: options.dryRun !== false,
    now: options.now ?? new Date(),
    observationDays: windows.observationDays,
    snapshotDays: windows.snapshotDays
  });
}

export async function deleteStoredDevice(
  deviceId: string,
  env: NodeJS.ProcessEnv = process.env,
  options: { dryRun?: boolean } = {}
) {
  const trimmed = deviceId.trim();
  if (!trimmed) throw new Error("Device id is required");
  return (await openStores(env)).retention.deleteDevice(trimmed, options.dryRun !== false);
}

function boundedDays(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(3650, Math.floor(parsed));
}
