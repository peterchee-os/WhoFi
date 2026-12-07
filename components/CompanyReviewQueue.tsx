import { useState } from "react";
import { Building2 } from "lucide-react";
import { listCompanyReviewDevices } from "@/lib/company-review";
import type { Device } from "@/lib/types";

export function CompanyReviewQueue({
  devices,
  ignoredIds,
  onIgnore,
  onSelectDevice
}: {
  devices: Device[];
  ignoredIds: string[];
  onIgnore: (deviceId: string) => void;
  onSelectDevice: (deviceId: string) => void;
}) {
  const [showPartial, setShowPartial] = useState(false);
  const items = listCompanyReviewDevices(devices, ignoredIds, showPartial);

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h3>Company review</h3>
          <p>{items.length} {items.length === 1 ? "device needs" : "devices need"} a company check.</p>
        </div>
        <Building2 size={20} color="var(--teal-dark)" />
      </div>
      <div className="queue-filter-group compact">
        <button className={showPartial ? "active" : ""} onClick={() => setShowPartial((current) => !current)} type="button">
          Show partial matches
        </button>
      </div>
      {items.length === 0 ? (
        <div className="list-item">
          <strong>Every device matches a company.</strong>
        </div>
      ) : (
        <div className="list">
          {items.map((device) => (
            <div className="list-item" key={device.id}>
              <div className="list-title">
                <strong>{device.hostname}</strong>
              </div>
              <p>{device.companyAttribution?.reason}</p>
              <div className="panel-actions">
                <button className="text-button slim" onClick={() => onSelectDevice(device.id)} type="button">
                  Inspect
                </button>
                <button className="text-button slim" onClick={() => onIgnore(device.id)} type="button">
                  Ignore
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
