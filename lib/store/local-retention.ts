import { readJsonFile, writeJsonFile } from "./atomic-file";
import { stableJson, stripDeviceFromValue } from "./json";
import type { DeviceDeleteCounts, PurgeCounts, RetentionStore, ReviewStateStore, SnapshotArchiveStore } from "./types";
import type { SnapshotCaptureRecord } from "../snapshot-history";

export function createLocalRetention(
  snapshots: SnapshotArchiveStore,
  reviewState: ReviewStateStore,
  activityPath?: string
): RetentionStore {
  return {
    async deleteDevice(deviceId, dryRun) {
      const archive = await snapshots.read();
      const mac = macFromDeviceId(deviceId);
      let capturesTouched = 0;
      const captures = archive.captures.map((capture) => {
        const next = stripDeviceFromValue(capture, deviceId, mac) as SnapshotCaptureRecord;
        if (stableJson(next) !== stableJson(capture)) capturesTouched += 1;
        return next;
      });
      const snapshot = await reviewState.read();
      const reviewRows = snapshot.records.devices.filter((device) =>
        device.ledgerId === deviceId || device.deviceKey === deviceId
      ).length;
      if (!dryRun) {
        if (capturesTouched > 0) await snapshots.write({ ...archive, captures });
        if (reviewRows > 0) {
          const state = {
            ...snapshot.state,
            profileOverrides: withoutKey(snapshot.state.profileOverrides, deviceId),
            riskOverrides: withoutKey(snapshot.state.riskOverrides, deviceId),
            statusOverrides: withoutKey(snapshot.state.statusOverrides, deviceId)
          };
          await reviewState.write(state, snapshot.revisions);
        }
        await appendActivity(activityPath, "device_delete", "Deleted stored data for one device");
      }
      return {
        activity: 0,
        alerts: 0,
        capturesTouched,
        devices: reviewRows > 0 ? 1 : 0,
        dryRun,
        observations: 0,
        reviewRows,
        sessions: 0
      } satisfies DeviceDeleteCounts;
    },
    async purge({ dryRun, now, snapshotDays }) {
      const archive = await snapshots.read();
      const snapshotCutoff = now.getTime() - snapshotDays * 24 * 60 * 60 * 1000;
      const captures = archive.captures.filter((capture) => Date.parse(capture.capturedAt) >= snapshotCutoff);
      const entries = archive.entries.filter((entry) => Date.parse(entry.observedAt) >= snapshotCutoff);
      const counts: PurgeCounts = {
        captures: archive.captures.length - captures.length,
        dryRun,
        entries: archive.entries.length - entries.length,
        observations: 0,
        sessions: 0
      };
      if (!dryRun && (counts.captures > 0 || counts.entries > 0)) {
        await snapshots.write({ captures, entries });
        await appendActivity(activityPath, "retention_purge", "Purged expired WhoFi rows");
      }
      return counts;
    }
  };
}

function withoutKey(values: Record<string, string>, deviceId: string) {
  const next = { ...values };
  delete next[deviceId];
  return next;
}

function macFromDeviceId(deviceId: string) {
  const match = deviceId.match(/((?:[0-9a-f]{2}:){5}[0-9a-f]{2})$/i);
  return match?.[1]?.toLowerCase() ?? "";
}

async function appendActivity(filePath: string | undefined, action: string, message: string) {
  if (!filePath) return;
  const current = await readJsonFile(filePath);
  const entries = Array.isArray(current) ? current : [];
  entries.push({ action, createdAt: new Date().toISOString(), message });
  await writeJsonFile(filePath, entries);
}
