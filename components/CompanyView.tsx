import { useState } from "react";
import { companyStatusLabel } from "@/components/CompanyBadge";
import { formatBytes, percent } from "@/lib/format";
import { summarizeCompanies } from "@/lib/company-summary";
import type { CompanyMatchStatus } from "@/lib/attribution/company-attribution";
import type { Device } from "@/lib/types";

export function CompanyView({
  devices,
  onSelectDevice,
  selectedDeviceId,
  showIdentifiers
}: {
  devices: Device[];
  onSelectDevice: (deviceId: string) => void;
  selectedDeviceId: string;
  showIdentifiers: boolean;
}) {
  const summaries = summarizeCompanies(devices);
  const [openId, setOpenId] = useState("");
  const maxBytes = Math.max(0, ...summaries.map((summary) => summary.totalBytes));

  return (
    <div className="panel company-view">
      <div className="panel-header">
        <div>
          <h3>Companies</h3>
          <p>{summaries.length} groups.</p>
        </div>
      </div>
      <div className="list">
        {summaries.map((summary) => {
          const open = openId === summary.id;
          return (
            <div className="company-group" key={summary.id}>
              <button
                aria-expanded={open}
                className="company-group-toggle"
                onClick={() => setOpenId(open ? "" : summary.id)}
                type="button"
              >
                <span>
                  <strong>{summary.label}</strong>
                  <span>{summary.devices.length} devices · {summary.onlineDevices} online · {formatStatusCounts(summary.statusCounts)}</span>
                </span>
                <span>{formatBytes(summary.totalBytes)}</span>
              </button>
              <div className="usage-bar" aria-label={`${summary.label} usage`}>
                <span style={{ width: `${percent(summary.totalBytes, maxBytes)}%` }} />
              </div>
              {open ? (
                <div className="company-device-list">
                  {summary.devices.map((device) => (
                    <button
                      className={selectedDeviceId === device.id ? "company-device selected" : "company-device"}
                      key={device.id}
                      onClick={() => onSelectDevice(device.id)}
                      type="button"
                    >
                      <strong>{device.hostname}</strong>
                      <span>{device.ssid}{device.companyAttribution?.vlan ? ` · VLAN ${device.companyAttribution.vlan}` : ""}</span>
                      {showIdentifiers ? <span>{device.mac} · {device.ip}</span> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function formatStatusCounts(counts: Partial<Record<CompanyMatchStatus, number>>) {
  const parts = (Object.entries(counts) as Array<[CompanyMatchStatus, number]>)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${count} ${companyStatusLabel(status).toLowerCase()}`);
  return parts.join(" · ") || "no status";
}
