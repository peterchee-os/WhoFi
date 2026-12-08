export function stableJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

export function stripRawFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripRawFields(item)) as T;
  }
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (key === "raw") continue;
      next[key] = stripRawFields(child);
    }
    return next as T;
  }
  return value;
}

export function stripDeviceFromValue(value: unknown, deviceId: string, macDisplay = ""): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((item) => !isMatchingDevice(item, deviceId, macDisplay))
      .map((item) => stripDeviceFromValue(item, deviceId, macDisplay));
  }
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (key === "raw") continue;
      next[key] = stripDeviceFromValue(child, deviceId, macDisplay);
    }
    return next;
  }
  return value;
}

function isMatchingDevice(value: unknown, deviceId: string, macDisplay: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.id === "string" && record.id === deviceId) return true;
  if (macDisplay && typeof record.mac === "string" && record.mac.toLowerCase() === macDisplay.toLowerCase()) return true;
  return false;
}

export function containsRawField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => containsRawField(item));
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => key === "raw" || containsRawField(child));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sortValue(item));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, sortValue(child)])
  );
}
