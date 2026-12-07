import type { ConnectionType, NetworkObservation, NetworkProviderConfig } from "./types";

export type MerakiProviderConfig = NetworkProviderConfig & {
  type: "meraki";
  baseUrl?: string;
  organizationId?: string;
  networkId?: string;
  siteId?: string;
};

export type MerakiClientQuery = {
  perPage?: number;
  timespanSeconds?: number;
};

export type MerakiClient = {
  apiKey: string;
  config: MerakiProviderConfig;
};

export type MerakiClientSnapshot = {
  id?: string;
  mac?: string;
  ip?: string;
  description?: string;
  firstSeen?: number;
  lastSeen?: number;
  manufacturer?: string;
  os?: string;
  user?: string;
  vlan?: string | number;
  ssid?: string;
  status?: "Offline" | "Online" | string;
  usage?: {
    sent?: number;
    recv?: number;
  };
  recentDeviceMac?: string;
  recentDeviceName?: string;
  recentDeviceSerial?: string;
  recentDeviceConnection?: "Wired" | "Wireless" | string;
  notes?: string;
  pskGroup?: string;
};

export type MerakiFetchDeps = {
  fetchImpl?: typeof fetch;
  maxAttempts?: number;
  now?: () => number;
  rateWindow?: number[];
  sleep?: (ms: number) => Promise<void>;
};

const BURST_LIMIT = 30;
const BURST_WINDOW_MS = 2_000;
const MIN_GAP_MS = 100;
const DEFAULT_MAX_ATTEMPTS = 3;
const MAX_RETRY_AFTER_MS = 10_000;

const organizationWindows = new Map<string, number[]>();

export function normalizeMerakiClientSnapshot(
  config: MerakiProviderConfig,
  snapshot: MerakiClientSnapshot,
  collectedAt = new Date().toISOString()
): NetworkObservation | null {
  if (!snapshot.mac) return null;

  const observedVlan = readVlan(snapshot.vlan);
  const credentialGroup = readText(snapshot.pskGroup);
  const providerNetworkId = readText(config.networkId);
  const providerSiteId = readText(config.siteId);
  const apId = readText(snapshot.recentDeviceSerial) ?? readText(snapshot.recentDeviceMac);
  const connectionType = readConnectionType(snapshot.recentDeviceConnection);

  return {
    apName: snapshot.recentDeviceName ?? snapshot.recentDeviceSerial ?? snapshot.recentDeviceMac,
    eventType: snapshot.status === "Offline" ? "client_disconnected" : "client_seen",
    hostname: snapshot.description ?? snapshot.user,
    ip: snapshot.ip,
    location: config.networkId,
    mac: snapshot.mac,
    observedAt: normalizeObservedAt(snapshot.lastSeen, collectedAt),
    providerId: config.id,
    providerType: "meraki",
    raw: stripIdentityPskSecrets(snapshot),
    rxBytes: megabytesToBytes(snapshot.usage?.recv),
    ssid: snapshot.ssid,
    txBytes: megabytesToBytes(snapshot.usage?.sent),
    collectedAt,
    ...(observedVlan ? { observedVlan } : {}),
    ...(credentialGroup ? { credentialGroup } : {}),
    ...(providerNetworkId ? { providerNetworkId } : {}),
    ...(providerSiteId ? { providerSiteId } : {}),
    ...(apId ? { apId } : {}),
    ...(connectionType ? { connectionType } : {})
  };
}

export function stripIdentityPskSecrets<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripIdentityPskSecrets(item)) as T;
  }

  if (!value || typeof value !== "object") return value;

  const cleaned: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (isSecretField(key)) continue;
    cleaned[key] = stripIdentityPskSecrets(child);
  }

  return cleaned as T;
}

export async function listMerakiClientSnapshots(
  client: MerakiClient,
  query: MerakiClientQuery = {},
  deps: MerakiFetchDeps = {}
): Promise<MerakiClientSnapshot[]> {
  if (!client.config.networkId) {
    throw new Error("MERAKI_NETWORK_ID is required");
  }

  const perPage = String(query.perPage ?? 100);
  const timespan = String(query.timespanSeconds ?? 300);
  const url = new URL(`/api/v1/networks/${client.config.networkId}/clients`, client.config.baseUrl ?? "https://api.meraki.com");
  url.searchParams.set("perPage", perPage);
  url.searchParams.set("timespan", timespan);

  return fetchMerakiPages<MerakiClientSnapshot>(client, url, deps);
}

export async function listMerakiObservations(
  client: MerakiClient,
  query: MerakiClientQuery = {},
  deps: MerakiFetchDeps = {}
): Promise<NetworkObservation[]> {
  const collectedAt = new Date().toISOString();
  const snapshots = await listMerakiClientSnapshots(client, query, deps);
  return snapshots
    .map((snapshot) => normalizeMerakiClientSnapshot(client.config, snapshot, collectedAt))
    .filter((observation): observation is NetworkObservation => Boolean(observation));
}

export function getMerakiClientFromEnv(env: NodeJS.ProcessEnv = process.env): MerakiClient {
  const apiKey = env.MERAKI_API_KEY;
  const networkId = env.MERAKI_NETWORK_ID;
  if (!apiKey) throw new Error("MERAKI_API_KEY is required");
  if (!networkId) throw new Error("MERAKI_NETWORK_ID is required");

  return {
    apiKey,
    config: {
      baseUrl: env.MERAKI_API_BASE_URL,
      displayName: "Cisco Meraki",
      id: env.MERAKI_PROVIDER_ID ?? "meraki",
      networkId,
      organizationId: env.MERAKI_ORGANIZATION_ID,
      siteId: readText(env.MERAKI_SITE_ID),
      type: "meraki"
    }
  };
}

export async function paceMerakiRequest(
  stamps: number[],
  now: () => number,
  sleep: (ms: number) => Promise<void>
) {
  let current = now();
  const prune = (at: number) => {
    const cutoff = at - BURST_WINDOW_MS;
    while (stamps.length && stamps[0] <= cutoff) stamps.shift();
  };

  prune(current);
  let waitMs = 0;
  if (stamps.length >= BURST_LIMIT) {
    waitMs = stamps[0] + BURST_WINDOW_MS - current + 1;
  }

  const last = stamps[stamps.length - 1];
  if (last !== undefined) {
    waitMs = Math.max(waitMs, last + MIN_GAP_MS - current);
  }

  if (waitMs > 0) {
    await sleep(waitMs);
    current = now();
    prune(current);
  }

  stamps.push(current);
}

async function fetchMerakiPages<T>(client: MerakiClient, firstUrl: URL, deps: MerakiFetchDeps): Promise<T[]> {
  const rows: T[] = [];
  let nextUrl: string | undefined = firstUrl.toString();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? delay;
  const maxAttempts = deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const stamps = deps.rateWindow ?? windowFor(client);

  while (nextUrl) {
    const response = await fetchMerakiWithRetry(client, nextUrl, fetchImpl, now, sleep, maxAttempts, stamps);

    const payload = await response.json();
    if (!Array.isArray(payload)) {
      throw new Error("Meraki API returned an unexpected client payload");
    }

    rows.push(...payload as T[]);
    nextUrl = parseNextLink(response.headers.get("link"));
  }

  return rows;
}

async function fetchMerakiWithRetry(
  client: MerakiClient,
  url: string,
  fetchImpl: typeof fetch,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
  maxAttempts: number,
  stamps: number[]
) {
  let lastStatus = 0;
  let lastBody = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    await paceMerakiRequest(stamps, now, sleep);
    const response = await fetchImpl(url, {
      headers: {
        Accept: "application/json",
        "X-Cisco-Meraki-API-Key": client.apiKey
      },
      next: {
        revalidate: 0
      }
    });

    if (response.status === 429 && attempt < maxAttempts) {
      lastStatus = response.status;
      lastBody = await response.text();
      await sleep(retryAfterMs(response.headers.get("retry-after"), now()));
      continue;
    }

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Meraki API ${response.status}: ${redactApiError(body, client.apiKey)}`);
    }

    return response;
  }

  throw new Error(`Meraki API ${lastStatus || 429}: ${redactApiError(lastBody, client.apiKey)}`);
}

function windowFor(client: MerakiClient) {
  const key = client.config.organizationId || client.config.networkId || "default";
  const existing = organizationWindows.get(key);
  if (existing) return existing;
  const created: number[] = [];
  organizationWindows.set(key, created);
  return created;
}

function retryAfterMs(header: string | null, nowMs: number) {
  if (!header) return 1_000;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, seconds * 1_000));
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, date - nowMs));
  return 1_000;
}

function parseNextLink(linkHeader: string | null) {
  if (!linkHeader) return undefined;
  const links = linkHeader.split(",");
  const next = links.find((link) => link.includes('rel="next"') || link.includes("rel=next"));
  const match = next?.match(/<([^>]+)>/);
  return match?.[1];
}

export function redactApiError(value: string, apiKey?: string) {
  const withoutKey = apiKey && value.includes(apiKey) ? value.split(apiKey).join("[redacted]") : value;
  return withoutKey.replace(/[A-Za-z0-9_-]{20,}/g, "[redacted]");
}

function normalizeObservedAt(value: MerakiClientSnapshot["lastSeen"], fallback: string) {
  if (!value) return fallback;
  return new Date(value * 1000).toISOString();
}

function megabytesToBytes(value?: number) {
  if (!value) return 0;
  return Math.round(value * 1_000_000);
}

function readText(value?: string) {
  const text = value?.trim();
  return text ? text : undefined;
}

function readVlan(value: MerakiClientSnapshot["vlan"]) {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value === 0) return undefined;
    return String(value);
  }

  const text = value?.trim();
  if (!text || text === "0") return undefined;
  return text;
}

function readConnectionType(value?: string): ConnectionType | undefined {
  const text = value?.trim().toLowerCase();
  if (text === "wired") return "wired";
  if (text === "wireless") return "wireless";
  return undefined;
}

function isSecretField(key: string) {
  const normalized = key.toLowerCase().replace(/[_-]/g, "");
  return normalized === "passphrase"
    || normalized === "password"
    || normalized === "psk"
    || normalized === "apikey"
    || normalized.includes("passphrase")
    || normalized.includes("password");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
