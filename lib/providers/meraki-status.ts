export type MerakiFetchMemory = {
  deviceCount?: number;
  lastError?: string;
  lastSuccessAt?: string;
};

let memory: MerakiFetchMemory = {};

export function recordMerakiFetchSuccess(deviceCount: number, at = new Date().toISOString()) {
  memory = {
    deviceCount,
    lastSuccessAt: at
  };
}

export function recordMerakiFetchFailure(message: string) {
  memory = {
    ...memory,
    lastError: redactMerakiStatus(message)
  };
}

export function readMerakiFetchMemory(): MerakiFetchMemory {
  return { ...memory };
}

export function resetMerakiFetchMemory() {
  memory = {};
}

function redactMerakiStatus(value: string) {
  return value
    .replace(/[A-Za-z0-9_-]{20,}/g, "[redacted]")
    .replace(/([A-Fa-f0-9]{2}[:-]){5}[A-Fa-f0-9]{2}/g, "[mac]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]");
}
