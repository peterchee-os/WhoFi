import type { CompanyMatchStatus } from "./attribution/company-attribution";
import type { Device } from "./types";

const reviewRank: Record<CompanyMatchStatus, number> = {
  conflict: 0,
  credential_only: 3,
  match: 4,
  unknown: 5,
  unmapped: 1,
  vlan_only: 2
};

const partialStatuses = new Set<CompanyMatchStatus>(["credential_only", "vlan_only"]);

export function listCompanyReviewDevices(devices: Device[], ignoredIds: string[], includePartial = false) {
  const ignored = new Set(ignoredIds);
  return devices
    .filter((device) => {
      const status = device.companyAttribution?.status;
      if (!status || ignored.has(device.id) || status === "match") return false;
      if (status === "unknown") return false;
      if (partialStatuses.has(status)) return includePartial;
      return status === "conflict" || status === "unmapped";
    })
    .sort((left, right) => reviewRank[left.companyAttribution?.status ?? "unknown"] - reviewRank[right.companyAttribution?.status ?? "unknown"]);
}

export function countCompanyReviewDevices(devices: Device[], ignoredIds: string[]) {
  return listCompanyReviewDevices(devices, ignoredIds, false).length;
}
