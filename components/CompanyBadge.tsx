import type { CompanyMatchStatus } from "@/lib/attribution/company-attribution";

const labels: Record<CompanyMatchStatus, string> = {
  conflict: "Conflict",
  credential_only: "Password group only",
  match: "Match",
  unknown: "Unknown",
  unmapped: "Unmapped",
  vlan_only: "VLAN only"
};

const tones: Record<CompanyMatchStatus, string> = {
  conflict: "conflict",
  credential_only: "partial",
  match: "match",
  unknown: "neutral",
  unmapped: "neutral",
  vlan_only: "partial"
};

export function CompanyBadge({ status }: { status: CompanyMatchStatus }) {
  return <span className={`badge company-badge ${tones[status]}`}>{labels[status]}</span>;
}

export function companyStatusLabel(status: CompanyMatchStatus) {
  return labels[status];
}
