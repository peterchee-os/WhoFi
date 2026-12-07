import type { CompanyMatchStatus } from "./attribution/company-attribution";
import type { Device } from "./types";

export type CompanySummary = {
  devices: Device[];
  id: string;
  label: string;
  onlineDevices: number;
  statusCounts: Partial<Record<CompanyMatchStatus, number>>;
  totalBytes: number;
};

export function summarizeCompanies(devices: Device[]): CompanySummary[] {
  const groups = new Map<string, Device[]>();
  for (const device of devices) {
    const label = companyGroupLabel(device);
    groups.set(label, [...(groups.get(label) ?? []), device]);
  }

  return Array.from(groups.entries())
    .map(([label, groupDevices]) => ({
      devices: groupDevices,
      id: label.toLowerCase(),
      label,
      onlineDevices: groupDevices.filter((device) => device.status !== "ignored").length,
      statusCounts: countStatuses(groupDevices),
      totalBytes: groupDevices.reduce((sum, device) => sum + device.rxBytes + device.txBytes, 0)
    }))
    .sort((left, right) => {
      const leftTail = tailRank(left.label);
      const rightTail = tailRank(right.label);
      if (leftTail !== rightTail) return leftTail - rightTail;
      return right.totalBytes - left.totalBytes;
    });
}

export function companyGroupLabel(device: Device) {
  const attribution = device.companyAttribution;
  if (!attribution || attribution.status === "unknown") return "Unknown";
  if (attribution.status === "unmapped") return "Unmapped";
  return attribution.companyDisplay || "Unknown";
}

function countStatuses(devices: Device[]) {
  const counts: Partial<Record<CompanyMatchStatus, number>> = {};
  for (const device of devices) {
    const status = device.companyAttribution?.status;
    if (!status) continue;
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

function tailRank(label: string) {
  if (label === "Unmapped") return 1;
  if (label === "Unknown") return 2;
  return 0;
}
