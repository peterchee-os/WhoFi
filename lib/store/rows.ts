import type { CompanyRegistryEntry } from "../registry/company-network-registry";
import {
  emptyReviewRecords,
  type ActivityRecord,
  type AlertRecord,
  type DeviceReviewRecord,
  type EmailRecord,
  type IgnoreRecord,
  type NotificationRecord,
  type ProfileRecord,
  type ReviewRecords
} from "../review-state";
import type { SnapshotCaptureRecord, SnapshotHistoryEntry, SnapshotReviewPolicy } from "../snapshot-history";
import { stripRawFields } from "./json";
import type { SnapshotArchive } from "./types";

export function reviewRecordsFromRows(rows: {
  activity: Record<string, unknown>[];
  alerts: Record<string, unknown>[];
  devices: Record<string, unknown>[];
  emails: Record<string, unknown>[];
  ignores: Record<string, unknown>[];
  notifications: Record<string, unknown>[];
  profiles: Record<string, unknown>[];
}): ReviewRecords {
  const records = emptyReviewRecords();
  records.devices = rows.devices.map(deviceFromRow).filter((row) => row.ledgerId);
  records.ignores = rows.ignores.map(ignoreFromRow).filter((row): row is IgnoreRecord => Boolean(row));
  records.profiles = rows.profiles.filter((row) => text(row.external_ref)).map(profileFromRow);
  records.alerts = rows.alerts.filter((row) => text(row.external_ref)).map(alertFromRow);
  records.activity = rows.activity.filter((row) => text(row.external_ref)).map(activityFromRow);
  records.emails = rows.emails.map(emailFromRow).filter((row) => row.id);
  const notification = rows.notifications.find((row) => text(row.scope) === "global") ?? rows.notifications[0];
  records.notification = notification ? notificationFromRow(notification) : null;
  return records;
}

export function archiveFromRows(captures: Record<string, unknown>[], entries: Record<string, unknown>[]): SnapshotArchive {
  return {
    captures: captures.map(captureFromRow).filter((capture): capture is SnapshotCaptureRecord => Boolean(capture)),
    entries: entries.map(entryFromRow).filter((entry): entry is SnapshotHistoryEntry => Boolean(entry))
  };
}

export function archivePayload(archive: SnapshotArchive) {
  const stripped = stripRawFields(archive);
  return {
    captures: stripped.captures.map((capture) => ({
      capturedAt: capture.capturedAt,
      id: capture.id,
      payload: capture,
      reviewNote: capture.summary.reviewNote ?? "",
      reviewedAt: capture.summary.reviewedAt ?? "",
      source: capture.summary.source,
      summary: capture.summary
    })),
    entries: stripped.entries.map((entry) => ({
      id: entry.id,
      observedAt: entry.observedAt,
      onlineDevices: entry.onlineDevices,
      reviewNote: entry.reviewNote ?? "",
      reviewSignals: entry.reviewSignals,
      reviewedAt: entry.reviewedAt ?? "",
      source: entry.source,
      topAp: entry.topAp ?? "",
      topLocation: entry.topLocation ?? "",
      topSsid: entry.topSsid ?? "",
      totalBytes: entry.totalBytes,
      unknownDevices: entry.unknownDevices
    }))
  };
}

export function registryFromRows(rows: Record<string, unknown>[]): CompanyRegistryEntry[] {
  return rows.map((row) => ({
    companyDisplay: text(row.company_display),
    companyKey: text(row.company_key),
    companyShort: text(row.company_short),
    site: text(row.site),
    ...(text(row.provider) ? { provider: text(row.provider) } : {}),
    ...(text(row.credential_group) ? { credentialGroup: text(row.credential_group) } : {}),
    ...(text(row.vlan) ? { vlan: text(row.vlan) } : {}),
    ...(dateText(row.valid_from) ? { validFrom: dateText(row.valid_from) } : {}),
    validTo: row.valid_to == null || row.valid_to === "" ? null : dateText(row.valid_to)
  }));
}

function deviceFromRow(row: Record<string, unknown>): DeviceReviewRecord {
  return {
    deviceKey: text(row.device_key),
    ledgerId: text(row.ledger_id),
    macDisplay: text(row.mac_display),
    macHash: text(row.mac_hash),
    profileRef: text(row.profile_ref),
    providerId: text(row.provider_id),
    revision: text(row.revision),
    risk: text(row.risk_override),
    source: text(row.source),
    status: text(row.status_override)
  };
}

function ignoreFromRow(row: Record<string, unknown>): IgnoreRecord | undefined {
  const kind = text(row.kind);
  if (kind !== "profile_suggestion" && kind !== "company_review") return undefined;
  return {
    itemKey: text(row.item_key),
    kind,
    revision: text(row.revision)
  };
}

function profileFromRow(row: Record<string, unknown>): ProfileRecord {
  const email = text(row.email);
  const organizationName = text(row.organization_name);
  const lastSeen = isoText(row.last_seen_at);
  return {
    displayName: text(row.display_name),
    ...(email ? { email } : {}),
    id: text(row.external_ref),
    ...(lastSeen ? { lastSeen } : {}),
    ...(organizationName ? { organizationName } : {}),
    profileLevel: text(row.profile_level) || "seen",
    profileType: text(row.profile_type),
    revision: text(row.revision)
  };
}

function alertFromRow(row: Record<string, unknown>): AlertRecord {
  return {
    externalRef: text(row.external_ref),
    revision: text(row.revision),
    status: text(row.status)
  };
}

function activityFromRow(row: Record<string, unknown>): ActivityRecord {
  return {
    id: text(row.external_ref),
    message: text(row.message),
    revision: text(row.revision),
    timestamp: isoText(row.created_at)
  };
}

function emailFromRow(row: Record<string, unknown>): EmailRecord {
  const error = text(row.error_message);
  return {
    createdAt: isoText(row.created_at),
    ...(error ? { error } : {}),
    id: text(row.idempotency_key),
    notificationType: text(row.notification_type),
    provider: text(row.provider),
    recipient: text(row.recipient_email),
    revision: text(row.revision),
    status: text(row.status)
  };
}

function notificationFromRow(row: Record<string, unknown>): NotificationRecord {
  const rules = row.rules;
  return {
    batchSettlingMinutes: numberValue(row.batch_settling_minutes, 30),
    criticalRecipients: recipientText(row.critical_recipients),
    digestRecipients: recipientText(row.digest_recipients),
    fromEmail: text(row.from_email),
    fromName: text(row.from_name) || "WhoFi",
    providerMode: text(row.email_provider) || "disabled",
    replyToEmail: text(row.reply_to_email),
    revision: text(row.revision),
    rules: rules && typeof rules === "object" && !Array.isArray(rules) ? rules as Record<string, unknown> : {}
  };
}

function captureFromRow(row: Record<string, unknown>): SnapshotCaptureRecord | undefined {
  const payload = row.payload;
  if (!payload || typeof payload !== "object") return undefined;
  const capture = payload as Partial<SnapshotCaptureRecord>;
  if (!capture.id || !capture.capturedAt || !capture.deviceSnapshot || !capture.sessionSnapshot || !capture.summary) {
    return undefined;
  }
  return capture as SnapshotCaptureRecord;
}

function entryFromRow(row: Record<string, unknown>): SnapshotHistoryEntry | undefined {
  const id = text(row.id);
  const observedAt = isoText(row.observed_at);
  const source = text(row.source);
  if (!id || !observedAt || !source) return undefined;
  const reviewNote = text(row.review_note);
  const reviewedAt = isoText(row.reviewed_at);
  const topAp = text(row.top_ap);
  const topLocation = text(row.top_location);
  const topSsid = text(row.top_ssid);
  return {
    id,
    observedAt,
    onlineDevices: numberValue(row.online_devices, 0),
    ...(reviewNote ? { reviewNote } : {}),
    reviewSignals: numberValue(row.review_signals, 0),
    ...(reviewedAt ? { reviewedAt } : {}),
    source: source as SnapshotHistoryEntry["source"],
    ...(topAp ? { topAp } : {}),
    ...(topLocation ? { topLocation } : {}),
    ...(topSsid ? { topSsid } : {}),
    totalBytes: numberValue(row.total_bytes, 0),
    unknownDevices: numberValue(row.unknown_devices, 0)
  };
}

export function policyFromRow(row: Record<string, unknown> | undefined): SnapshotReviewPolicy | undefined {
  const policy = row?.policy;
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) return undefined;
  return policy as SnapshotReviewPolicy;
}

function recipientText(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => text(item)).filter(Boolean).join(", ");
  return text(value);
}

function text(value: unknown) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function dateText(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const raw = text(value);
  return raw ? raw.slice(0, 10) : "";
}

function isoText(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  const raw = text(value);
  if (!raw) return "";
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? raw : new Date(parsed).toISOString();
}

function numberValue(value: unknown, fallback: number) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}
