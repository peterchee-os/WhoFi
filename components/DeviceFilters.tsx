import type { ReactNode } from "react";
import { companyStatusLabel } from "@/components/CompanyBadge";
import type { CompanyMatchStatus } from "@/lib/attribution/company-attribution";
import type { Device } from "@/lib/types";

export type DeviceFilterState = {
  company: string;
  network: string;
  status: string;
  vlan: string;
};

export const emptyDeviceFilters: DeviceFilterState = {
  company: "all",
  network: "all",
  status: "all",
  vlan: "all"
};

const statusOrder: CompanyMatchStatus[] = [
  "match",
  "vlan_only",
  "credential_only",
  "conflict",
  "unmapped",
  "unknown"
];

export function matchesDeviceFilters(device: Device, filters: DeviceFilterState, query: string, extra: Array<string | undefined> = []) {
  const company = device.companyAttribution?.companyDisplay ?? "";
  const vlan = device.companyAttribution?.vlan ?? device.observedVlan ?? "";
  const status = device.companyAttribution?.status ?? "";
  if (filters.company !== "all" && company !== filters.company) return false;
  if (filters.vlan !== "all" && vlan !== filters.vlan) return false;
  if (filters.network !== "all" && device.ssid !== filters.network) return false;
  if (filters.status !== "all" && status !== filters.status) return false;
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;

  return [
    device.hostname,
    device.mac,
    device.ip,
    device.ssid,
    device.apName,
    device.status,
    device.riskState,
    company,
    vlan,
    device.credentialGroup,
    status,
    ...extra
  ]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(normalizedQuery));
}

export function DeviceFilters({
  compact = false,
  devices,
  filters,
  onChange
}: {
  compact?: boolean;
  devices: Device[];
  filters: DeviceFilterState;
  onChange: (filters: DeviceFilterState) => void;
}) {
  const companies = unique(devices.map((device) => device.companyAttribution?.companyDisplay).filter((value): value is string => Boolean(value)));
  const vlans = unique(devices.map((device) => device.companyAttribution?.vlan ?? device.observedVlan).filter((value): value is string => Boolean(value)));
  const networks = unique(devices.map((device) => device.ssid).filter(Boolean));
  const chips = [
    filters.company !== "all" ? { key: "company" as const, label: filters.company } : undefined,
    filters.vlan !== "all" ? { key: "vlan" as const, label: `VLAN ${filters.vlan}` } : undefined,
    filters.network !== "all" ? { key: "network" as const, label: filters.network } : undefined,
    filters.status !== "all" ? { key: "status" as const, label: companyStatusLabel(filters.status as CompanyMatchStatus) } : undefined
  ].filter((chip): chip is { key: keyof DeviceFilterState; label: string } => Boolean(chip));

  return (
    <div className={compact ? "filter-panel compact" : "filter-panel"}>
      <div className="filter-bar">
        <FilterSelect label="Company" onChange={(company) => onChange({ ...filters, company })} value={filters.company}>
          <option value="all">All companies</option>
          {companies.map((company) => <option key={company} value={company}>{company}</option>)}
        </FilterSelect>
        <FilterSelect label="VLAN" onChange={(vlan) => onChange({ ...filters, vlan })} value={filters.vlan}>
          <option value="all">All VLANs</option>
          {vlans.map((vlan) => <option key={vlan} value={vlan}>{vlan}</option>)}
        </FilterSelect>
        <FilterSelect label="Network" onChange={(network) => onChange({ ...filters, network })} value={filters.network}>
          <option value="all">All networks</option>
          {networks.map((network) => <option key={network} value={network}>{network}</option>)}
        </FilterSelect>
        <FilterSelect label="Status" onChange={(status) => onChange({ ...filters, status })} value={filters.status}>
          <option value="all">All statuses</option>
          {statusOrder.map((status) => <option key={status} value={status}>{companyStatusLabel(status)}</option>)}
        </FilterSelect>
      </div>
      {chips.length ? (
        <div className="filter-chips" aria-label="Active filters">
          {chips.map((chip) => (
            <button
              className="filter-chip"
              key={chip.key}
              onClick={() => onChange({ ...filters, [chip.key]: "all" })}
              type="button"
            >
              {chip.label}
              <span aria-hidden="true">×</span>
            </button>
          ))}
          <button className="text-button slim" onClick={() => onChange(emptyDeviceFilters)} type="button">
            Clear filters
          </button>
        </div>
      ) : null}
    </div>
  );
}

function FilterSelect({
  children,
  label,
  onChange,
  value
}: {
  children: ReactNode;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="select-field filter-field">
      <span>{label}</span>
      <select aria-label={label} onChange={(event) => onChange(event.target.value)} value={value}>
        {children}
      </select>
    </label>
  );
}

function unique(values: string[]) {
  return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
}
