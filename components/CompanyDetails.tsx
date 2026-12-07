import { CompanyBadge } from "@/components/CompanyBadge";
import { formatRelativeTime } from "@/lib/format";
import type { Device } from "@/lib/types";

export function CompanyDetails({ device }: { device: Device }) {
  const attribution = device.companyAttribution;
  if (!attribution) return null;

  return (
    <div className="company-block">
      <div className="list-title">
        <strong>{attribution.companyDisplay ?? "No company"}</strong>
        <CompanyBadge status={attribution.status} />
      </div>
      <dl className="kv-list">
        <div>
          <dt>VLAN</dt>
          <dd>{attribution.vlan ?? "—"}</dd>
        </div>
        <div>
          <dt>Password group</dt>
          <dd>{attribution.credentialGroup ?? "—"}</dd>
        </div>
        <div>
          <dt>Fetched</dt>
          <dd suppressHydrationWarning>{device.collectedAt ? formatRelativeTime(device.collectedAt) : "—"}</dd>
        </div>
      </dl>
      <p className="company-reason">{attribution.reason}</p>
    </div>
  );
}
