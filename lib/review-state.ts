import { randomUUID } from "node:crypto";
import { deviceKeyParts } from "./device-key";
import { stableJson } from "./store/json";

const profileTypes = new Set([
  "guest",
  "event_attendee",
  "drop_in",
  "customer",
  "staff",
  "vendor",
  "agent",
  "machine",
  "unknown"
]);
const profileLevels = new Set(["seen", "claimed", "verified", "linked", "operational"]);
const deviceStatuses = new Set(["unknown", "claimed", "staff_assigned", "managed", "agent_host", "revoked", "ignored"]);
const riskStates = new Set(["normal", "watch", "automation_like", "possible_bot", "known_agent", "needs_review"]);
const alertStatuses = new Set(["open", "acknowledged", "resolved"]);
const emailStatuses = new Set(["sent", "failed", "disabled", "rendered", "skipped"]);
const emailProviders = new Set(["disabled", "console", "resend"]);

export class ReviewStateInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewStateInputError";
  }
}

export type StoredActivity = {
  id: string;
  message: string;
  timestamp: string;
};

export type StoredEmailDelivery = {
  createdAt: string;
  error?: string;
  id: string;
  notificationType: string;
  provider: string;
  recipient: string;
  status: string;
};

export type StoredProfile = {
  displayName: string;
  email?: string;
  id: string;
  lastSeen?: string;
  organizationName?: string;
  profileLevel: string;
  profileType: string;
};

export type StoredNotificationSettings = {
  batchSettlingMinutes: number;
  criticalRecipients: string;
  digestRecipients: string;
  fromEmail: string;
  fromName: string;
  providerMode: string;
  replyToEmail: string;
  rules: Record<string, unknown>;
};

export type StoredReviewState = {
  activity: StoredActivity[];
  alertStatusOverrides: Record<string, string>;
  emailDeliveries: StoredEmailDelivery[];
  ignoredCompanyReviewIds: string[];
  ignoredProfileSuggestionIds: string[];
  importedProfiles: StoredProfile[];
  notificationSettings: StoredNotificationSettings;
  profileOverrides: Record<string, string>;
  riskOverrides: Record<string, string>;
  statusOverrides: Record<string, string>;
};

export type DeviceReviewRecord = {
  deviceKey: string;
  ledgerId: string;
  macDisplay: string;
  macHash: string;
  profileRef: string;
  providerId: string;
  revision: string;
  risk: string;
  source: string;
  status: string;
};

export type IgnoreRecord = {
  itemKey: string;
  kind: "profile_suggestion" | "company_review";
  revision: string;
};

export type ProfileRecord = StoredProfile & {
  revision: string;
};

export type AlertRecord = {
  externalRef: string;
  revision: string;
  status: string;
};

export type ActivityRecord = StoredActivity & {
  revision: string;
};

export type EmailRecord = StoredEmailDelivery & {
  revision: string;
};

export type NotificationRecord = StoredNotificationSettings & {
  revision: string;
};

export type ReviewRecords = {
  activity: ActivityRecord[];
  alerts: AlertRecord[];
  devices: DeviceReviewRecord[];
  emails: EmailRecord[];
  ignores: IgnoreRecord[];
  notification: NotificationRecord | null;
  profiles: ProfileRecord[];
};

export type ReviewSnapshot = {
  records: ReviewRecords;
  revisions: Record<string, string>;
  state: StoredReviewState;
};

export function emptyReviewRecords(): ReviewRecords {
  return {
    activity: [],
    alerts: [],
    devices: [],
    emails: [],
    ignores: [],
    notification: null,
    profiles: []
  };
}

export function defaultStoredNotificationSettings(): StoredNotificationSettings {
  return {
    batchSettlingMinutes: 30,
    criticalRecipients: "",
    digestRecipients: "",
    fromEmail: "",
    fromName: "WhoFi",
    providerMode: "console",
    replyToEmail: "",
    rules: {}
  };
}

export function emptyStoredReviewState(): StoredReviewState {
  return {
    activity: [],
    alertStatusOverrides: {},
    emailDeliveries: [],
    ignoredCompanyReviewIds: [],
    ignoredProfileSuggestionIds: [],
    importedProfiles: [],
    notificationSettings: defaultStoredNotificationSettings(),
    profileOverrides: {},
    riskOverrides: {},
    statusOverrides: {}
  };
}

export function normalizeStoredReviewState(value: unknown): StoredReviewState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ReviewStateInputError("Review state must be an object");
  }
  const record = value as Record<string, unknown>;
  return {
    activity: readActivity(record.activity),
    alertStatusOverrides: readStringMap(record.alertStatusOverrides, "alert status", alertStatuses),
    emailDeliveries: readEmails(record.emailDeliveries),
    ignoredCompanyReviewIds: readStringList(record.ignoredCompanyReviewIds),
    ignoredProfileSuggestionIds: readStringList(record.ignoredProfileSuggestionIds),
    importedProfiles: readProfiles(record.importedProfiles),
    notificationSettings: readNotification(record.notificationSettings),
    profileOverrides: readStringMap(record.profileOverrides, "profile override"),
    riskOverrides: readStringMap(record.riskOverrides, "risk override", riskStates),
    statusOverrides: readStringMap(record.statusOverrides, "status override", deviceStatuses)
  };
}

export function reviewStateFromRecords(records: ReviewRecords): StoredReviewState {
  const profileOverrides: Record<string, string> = {};
  const riskOverrides: Record<string, string> = {};
  const statusOverrides: Record<string, string> = {};
  for (const device of records.devices) {
    if (device.profileRef) profileOverrides[device.ledgerId] = device.profileRef;
    if (device.risk) riskOverrides[device.ledgerId] = device.risk;
    if (device.status) statusOverrides[device.ledgerId] = device.status;
  }

  const alertStatusOverrides: Record<string, string> = {};
  for (const alert of records.alerts) alertStatusOverrides[alert.externalRef] = alert.status;

  return {
    activity: records.activity.map(({ id, message, timestamp }) => ({ id, message, timestamp })),
    alertStatusOverrides,
    emailDeliveries: records.emails.map(({ createdAt, error, id, notificationType, provider, recipient, status }) => ({
      createdAt,
      ...(error ? { error } : {}),
      id,
      notificationType,
      provider,
      recipient,
      status
    })),
    ignoredCompanyReviewIds: records.ignores.filter((item) => item.kind === "company_review").map((item) => item.itemKey),
    ignoredProfileSuggestionIds: records.ignores.filter((item) => item.kind === "profile_suggestion").map((item) => item.itemKey),
    importedProfiles: records.profiles.map(({ displayName, email, id, lastSeen, organizationName, profileLevel, profileType }) => ({
      displayName,
      ...(email ? { email } : {}),
      id,
      ...(lastSeen ? { lastSeen } : {}),
      ...(organizationName ? { organizationName } : {}),
      profileLevel,
      profileType
    })),
    notificationSettings: records.notification
      ? {
          batchSettlingMinutes: records.notification.batchSettlingMinutes,
          criticalRecipients: records.notification.criticalRecipients,
          digestRecipients: records.notification.digestRecipients,
          fromEmail: records.notification.fromEmail,
          fromName: records.notification.fromName,
          providerMode: records.notification.providerMode,
          replyToEmail: records.notification.replyToEmail,
          rules: records.notification.rules
        }
      : defaultStoredNotificationSettings(),
    profileOverrides,
    riskOverrides,
    statusOverrides
  };
}

export function revisionsFromRecords(records: ReviewRecords) {
  const revisions: Record<string, string> = {};
  for (const device of records.devices) revisions[`device:${device.ledgerId}`] = device.revision;
  for (const ignore of records.ignores) revisions[`ignore:${ignore.kind}:${ignore.itemKey}`] = ignore.revision;
  for (const profile of records.profiles) revisions[`profile:${profile.id}`] = profile.revision;
  for (const alert of records.alerts) revisions[`alert:${alert.externalRef}`] = alert.revision;
  for (const activity of records.activity) revisions[`activity:${activity.id}`] = activity.revision;
  for (const email of records.emails) revisions[`email:${email.id}`] = email.revision;
  if (records.notification) revisions.notification = records.notification.revision;
  return revisions;
}

export function snapshotFromRecords(records: ReviewRecords): ReviewSnapshot {
  return {
    records,
    revisions: revisionsFromRecords(records),
    state: reviewStateFromRecords(records)
  };
}

export type ReviewWritePlan = {
  payload: Record<string, unknown>;
  records: ReviewRecords;
};

export function planReviewWrite(
  current: ReviewRecords,
  nextState: StoredReviewState,
  expected: Record<string, string>,
  secret: string
): { ok: true; plan: ReviewWritePlan } | { ok: false; plan?: undefined } {
  const nextDevices = deviceRecordsFromState(nextState, current, secret);
  const devices = diffRecords({
    current: current.devices,
    expected,
    id: (device) => device.ledgerId,
    next: nextDevices,
    publicKey: (ledgerId) => `device:${ledgerId}`,
    same: (left, right) => stableJson(deviceValue(left)) === stableJson(deviceValue(right)),
    withRevision: (device, revision) => ({ ...device, revision })
  });
  if (!devices) return { ok: false };

  const ignores = diffRecords({
    current: current.ignores,
    expected,
    id: (ignore) => `${ignore.kind}:${ignore.itemKey}`,
    next: ignoreRecordsFromState(nextState),
    publicKey: (id) => `ignore:${id}`,
    same: (left, right) => left.kind === right.kind && left.itemKey === right.itemKey,
    withRevision: (ignore, revision) => ({ ...ignore, revision })
  });
  if (!ignores) return { ok: false };

  const profiles = diffRecords({
    current: current.profiles,
    expected,
    id: (profile) => profile.id,
    next: nextState.importedProfiles.map((profile) => ({ ...profile, revision: "" })),
    publicKey: (id) => `profile:${id}`,
    same: (left, right) => stableJson(profileValue(left)) === stableJson(profileValue(right)),
    withRevision: (profile, revision) => ({ ...profile, revision })
  });
  if (!profiles) return { ok: false };

  const alerts = diffRecords({
    current: current.alerts,
    expected,
    id: (alert) => alert.externalRef,
    next: Object.entries(nextState.alertStatusOverrides).map(([externalRef, status]) => ({
      externalRef,
      revision: "",
      status
    })),
    publicKey: (id) => `alert:${id}`,
    same: (left, right) => left.status === right.status,
    withRevision: (alert, revision) => ({ ...alert, revision })
  });
  if (!alerts) return { ok: false };

  const activity = diffRecords({
    current: current.activity,
    expected,
    id: (item) => item.id,
    next: nextState.activity.map((item) => ({ ...item, revision: "" })),
    publicKey: (id) => `activity:${id}`,
    same: (left, right) => left.message === right.message && left.timestamp === right.timestamp,
    withRevision: (item, revision) => ({ ...item, revision })
  });
  if (!activity) return { ok: false };

  const emails = diffRecords({
    current: current.emails,
    expected,
    id: (item) => item.id,
    next: nextState.emailDeliveries.map((item) => ({ ...item, revision: "" })),
    publicKey: (id) => `email:${id}`,
    same: (left, right) => stableJson(emailValue(left)) === stableJson(emailValue(right)),
    withRevision: (item, revision) => ({ ...item, revision })
  });
  if (!emails) return { ok: false };

  const notification = diffNotification(current.notification, nextState.notificationSettings, expected);
  if (!notification) return { ok: false };

  const records: ReviewRecords = {
    activity: activity.records,
    alerts: alerts.records,
    devices: devices.records,
    emails: emails.records,
    ignores: ignores.records,
    notification: notification.record,
    profiles: profiles.records
  };

  return {
    ok: true,
    plan: {
      payload: {
        activityDeletes: activity.deletes.map((item) => ({ external_ref: item.id })),
        activityUpserts: activity.upserts.map((item) => ({
          actor: "",
          created_at: item.timestamp,
          external_ref: item.id,
          message: item.message,
          revision: item.revision
        })),
        alertDeletes: alerts.deletes.map((item) => ({ external_ref: item.externalRef })),
        alertUpserts: alerts.upserts.map((item) => ({
          external_ref: item.externalRef,
          revision: item.revision,
          status: item.status
        })),
        deviceDeletes: devices.deletes.map((item) => ({
          device_key: item.deviceKey,
          ledger_id: item.ledgerId
        })),
        deviceUpserts: devices.upserts.map((item) => ({
          device_key: item.deviceKey,
          ledger_id: item.ledgerId,
          mac_display: item.macDisplay,
          mac_hash: item.macHash,
          profile_ref: item.profileRef,
          provider_id: item.providerId,
          revision: item.revision,
          risk_override: item.risk,
          source: item.source,
          status_override: item.status
        })),
        emailDeletes: emails.deletes.map((item) => ({ idempotency_key: item.id })),
        emailUpserts: emails.upserts.map((item) => ({
          created_at: item.createdAt,
          error_message: item.error ?? "",
          idempotency_key: item.id,
          notification_type: item.notificationType,
          provider: item.provider,
          recipient_email: item.recipient,
          revision: item.revision,
          status: item.status
        })),
        expected,
        ignoreDeletes: ignores.deletes.map((item) => ({ item_key: item.itemKey, kind: item.kind })),
        ignoreUpserts: ignores.upserts.map((item) => ({
          item_key: item.itemKey,
          kind: item.kind,
          revision: item.revision
        })),
        ...(notification.upsert
          ? {
              notification: {
                batch_settling_minutes: notification.record?.batchSettlingMinutes ?? 30,
                critical_recipients: splitRecipients(notification.record?.criticalRecipients),
                digest_recipients: splitRecipients(notification.record?.digestRecipients),
                email_provider: notification.record?.providerMode ?? "console",
                from_email: notification.record?.fromEmail ?? "",
                from_name: notification.record?.fromName ?? "WhoFi",
                reply_to_email: notification.record?.replyToEmail ?? "",
                revision: notification.record?.revision ?? "",
                rules: notification.record?.rules ?? {}
              }
            }
          : {}),
        profileDeletes: profiles.deletes.map((item) => ({ external_ref: item.id })),
        profileUpserts: profiles.upserts.map((item) => ({
          display_name: item.displayName,
          email: item.email ?? "",
          external_ref: item.id,
          last_seen_at: item.lastSeen ?? "",
          organization_name: item.organizationName ?? "",
          profile_level: item.profileLevel,
          profile_type: item.profileType,
          revision: item.revision
        }))
      },
      records
    }
  };
}

function deviceRecordsFromState(state: StoredReviewState, current: ReviewRecords, secret: string) {
  const ids = [
    ...Object.keys(state.profileOverrides),
    ...Object.keys(state.statusOverrides),
    ...Object.keys(state.riskOverrides)
  ].filter((id, index, all) => all.indexOf(id) === index);
  const existing = new Map(current.devices.map((device) => [device.ledgerId, device]));
  const records: DeviceReviewRecord[] = [];
  for (const ledgerId of ids) {
    const profileRef = state.profileOverrides[ledgerId] ?? "";
    const status = state.statusOverrides[ledgerId] ?? "";
    const risk = state.riskOverrides[ledgerId] ?? "";
    if (!profileRef && !status && !risk) continue;
    const parts = secret.trim()
      ? deviceKeyParts(ledgerId, secret)
      : {
          deviceKey: `file:${ledgerId}`,
          ledgerId,
          macDisplay: "",
          macHash: "",
          providerId: "file",
          source: "file"
        };
    const previous = existing.get(ledgerId);
    records.push({
      deviceKey: parts.deviceKey,
      ledgerId,
      macDisplay: parts.macDisplay,
      macHash: parts.macHash,
      profileRef,
      providerId: parts.providerId,
      revision: previous?.revision ?? "",
      risk,
      source: parts.source,
      status
    });
  }
  return records;
}

function ignoreRecordsFromState(state: StoredReviewState): IgnoreRecord[] {
  return [
    ...state.ignoredProfileSuggestionIds.map((itemKey) => ({
      itemKey,
      kind: "profile_suggestion" as const,
      revision: ""
    })),
    ...state.ignoredCompanyReviewIds.map((itemKey) => ({
      itemKey,
      kind: "company_review" as const,
      revision: ""
    }))
  ];
}

function diffRecords<T extends { revision: string }>(options: {
  current: T[];
  expected: Record<string, string>;
  id: (item: T) => string;
  next: T[];
  publicKey: (id: string) => string;
  same: (left: T, right: T) => boolean;
  withRevision: (item: T, revision: string) => T;
}): { deletes: T[]; records: T[]; upserts: T[] } | undefined {
  const currentById = new Map(options.current.map((item) => [options.id(item), item]));
  const nextIds = new Set<string>();
  const records: T[] = [];
  const upserts: T[] = [];

  for (const item of options.next) {
    const id = options.id(item);
    if (nextIds.has(id)) continue;
    nextIds.add(id);
    const publicKey = options.publicKey(id);
    const existing = currentById.get(id);
    if (existing && options.same(existing, item)) {
      records.push(existing);
      continue;
    }
    const expected = options.expected[publicKey];
    if (!existing) {
      if (expected !== undefined) return undefined;
    } else if (expected !== existing.revision) {
      return undefined;
    }
    const updated = options.withRevision(item, randomUUID());
    records.push(updated);
    upserts.push(updated);
  }

  const deletes: T[] = [];
  for (const existing of options.current) {
    const id = options.id(existing);
    if (nextIds.has(id)) continue;
    const publicKey = options.publicKey(id);
    if (!(publicKey in options.expected)) {
      records.push(existing);
      continue;
    }
    if (options.expected[publicKey] !== existing.revision) return undefined;
    deletes.push(existing);
  }

  return { deletes, records, upserts };
}

function diffNotification(
  current: NotificationRecord | null,
  next: StoredNotificationSettings,
  expected: Record<string, string>
): { record: NotificationRecord | null; upsert: boolean } | undefined {
  const nextValue = notificationValue(next);
  if (current && stableJson(notificationValue(current)) === stableJson(nextValue)) {
    return { record: current, upsert: false };
  }
  const expectedRevision = expected.notification;
  if (!current) {
    if (expectedRevision !== undefined) return undefined;
  } else if (expectedRevision !== current.revision) {
    return undefined;
  }
  return {
    record: { ...next, revision: randomUUID() },
    upsert: true
  };
}

function deviceValue(device: DeviceReviewRecord) {
  return {
    profileRef: device.profileRef,
    risk: device.risk,
    status: device.status
  };
}

function profileValue(profile: StoredProfile) {
  return {
    displayName: profile.displayName,
    email: profile.email ?? "",
    lastSeen: profile.lastSeen ?? "",
    organizationName: profile.organizationName ?? "",
    profileLevel: profile.profileLevel,
    profileType: profile.profileType
  };
}

function emailValue(email: StoredEmailDelivery) {
  return {
    createdAt: email.createdAt,
    error: email.error ?? "",
    notificationType: email.notificationType,
    provider: email.provider,
    recipient: email.recipient,
    status: email.status
  };
}

function notificationValue(settings: StoredNotificationSettings) {
  return {
    batchSettlingMinutes: settings.batchSettlingMinutes,
    criticalRecipients: settings.criticalRecipients,
    digestRecipients: settings.digestRecipients,
    fromEmail: settings.fromEmail,
    fromName: settings.fromName,
    providerMode: settings.providerMode,
    replyToEmail: settings.replyToEmail,
    rules: settings.rules
  };
}

function splitRecipients(value: string | undefined) {
  return (value ?? "").split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
}

function readActivity(value: unknown): StoredActivity[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ReviewStateInputError("Activity must be a list");
  return value.map((item, index) => {
    if (!item || typeof item !== "object") throw new ReviewStateInputError(`Activity ${index + 1} is invalid`);
    const record = item as Record<string, unknown>;
    const id = readId(record.id, `Activity ${index + 1}`);
    const message = readRequired(record.message, `Activity ${index + 1} message`);
    const timestamp = readRequired(record.timestamp, `Activity ${index + 1} timestamp`);
    return { id, message, timestamp };
  });
}

function readEmails(value: unknown): StoredEmailDelivery[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ReviewStateInputError("Email deliveries must be a list");
  return value.map((item, index) => {
    if (!item || typeof item !== "object") throw new ReviewStateInputError(`Email delivery ${index + 1} is invalid`);
    const record = item as Record<string, unknown>;
    const status = readRequired(record.status, `Email delivery ${index + 1} status`);
    const provider = readRequired(record.provider, `Email delivery ${index + 1} provider`);
    if (!emailStatuses.has(status)) throw new ReviewStateInputError(`Email delivery ${index + 1} status is invalid`);
    if (!emailProviders.has(provider)) throw new ReviewStateInputError(`Email delivery ${index + 1} provider is invalid`);
    const error = readOptional(record.error);
    return {
      createdAt: readRequired(record.createdAt, `Email delivery ${index + 1} time`),
      ...(error ? { error } : {}),
      id: readId(record.id, `Email delivery ${index + 1}`),
      notificationType: readRequired(record.notificationType, `Email delivery ${index + 1} type`),
      provider,
      recipient: readRequired(record.recipient, `Email delivery ${index + 1} recipient`),
      status
    };
  });
}

function readProfiles(value: unknown): StoredProfile[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ReviewStateInputError("Imported profiles must be a list");
  return value.map((item, index) => {
    if (!item || typeof item !== "object") throw new ReviewStateInputError(`Imported profile ${index + 1} is invalid`);
    const record = item as Record<string, unknown>;
    const profileType = readRequired(record.profileType, `Imported profile ${index + 1} type`);
    const profileLevel = readRequired(record.profileLevel, `Imported profile ${index + 1} level`);
    if (!profileTypes.has(profileType)) throw new ReviewStateInputError(`Imported profile ${index + 1} type is invalid`);
    if (!profileLevels.has(profileLevel)) throw new ReviewStateInputError(`Imported profile ${index + 1} level is invalid`);
    const email = readOptional(record.email);
    const lastSeen = readOptional(record.lastSeen);
    const organizationName = readOptional(record.organizationName);
    return {
      displayName: readRequired(record.displayName, `Imported profile ${index + 1} name`),
      ...(email ? { email } : {}),
      id: readId(record.id, `Imported profile ${index + 1}`),
      ...(lastSeen ? { lastSeen } : {}),
      ...(organizationName ? { organizationName } : {}),
      profileLevel,
      profileType
    };
  });
}

function readNotification(value: unknown): StoredNotificationSettings {
  if (value === undefined) return defaultStoredNotificationSettings();
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ReviewStateInputError("Notification settings must be an object");
  }
  const record = value as Record<string, unknown>;
  const providerMode = readOptional(record.providerMode) ?? "console";
  if (!emailProviders.has(providerMode)) throw new ReviewStateInputError("Notification provider is invalid");
  const minutes = record.batchSettlingMinutes;
  if (minutes !== undefined && (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0)) {
    throw new ReviewStateInputError("Notification settling minutes are invalid");
  }
  const rules = record.rules;
  if (rules !== undefined && (!rules || typeof rules !== "object" || Array.isArray(rules))) {
    throw new ReviewStateInputError("Notification rules must be an object");
  }
  return {
    batchSettlingMinutes: typeof minutes === "number" ? Math.floor(minutes) : 30,
    criticalRecipients: readOptional(record.criticalRecipients) ?? "",
    digestRecipients: readOptional(record.digestRecipients) ?? "",
    fromEmail: readOptional(record.fromEmail) ?? "",
    fromName: readOptional(record.fromName) ?? "WhoFi",
    providerMode,
    replyToEmail: readOptional(record.replyToEmail) ?? "",
    rules: (rules as Record<string, unknown> | undefined) ?? {}
  };
}

function readStringMap(value: unknown, label: string, allowed?: Set<string>) {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ReviewStateInputError(`${label} values must be an object`);
  }
  const entries: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined || item === null || item === "") continue;
    if (typeof item !== "string" || !item.trim()) throw new ReviewStateInputError(`${label} values must be text`);
    if (allowed && !allowed.has(item)) throw new ReviewStateInputError(`${label} value is invalid`);
    const id = key.trim();
    if (!id) continue;
    entries[id] = item.trim();
  }
  return entries;
}

function readStringList(value: unknown) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ReviewStateInputError("Ignore list must be a list");
  return value.map((item, index) => readId(item, `Ignore item ${index + 1}`));
}

function readId(value: unknown, label: string) {
  const text = readRequired(value, label);
  if (text.length > 300) throw new ReviewStateInputError(`${label} is too long`);
  return text;
}

function readRequired(value: unknown, label: string) {
  const text = readOptional(value);
  if (!text) throw new ReviewStateInputError(`${label} is required`);
  return text;
}

function readOptional(value: unknown) {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text || undefined;
}
