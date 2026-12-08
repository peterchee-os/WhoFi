import { redactSecrets } from "./redact";

export type StorageMode = "auto" | "file" | "memory" | "supabase";

const cache = new Map<string, ResolvedBackend>();

export type ResolvedBackend = {
  backend: "file" | "memory" | "supabase";
  fallback: boolean;
};

export function storageMode(env: NodeJS.ProcessEnv = process.env): StorageMode {
  const value = env.WHOFI_STORAGE_BACKEND?.trim() || "auto";
  if (value === "auto" || value === "file" || value === "memory" || value === "supabase") return value;
  return "auto";
}

export function supabaseEnvReady(env: NodeJS.ProcessEnv) {
  return Boolean(env.SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim() && env.WHOFI_DEVICE_KEY_SECRET?.trim());
}

export async function resolveStorageBackend(env: NodeJS.ProcessEnv = process.env): Promise<ResolvedBackend> {
  const mode = storageMode(env);
  const key = [
    mode,
    env.SUPABASE_URL?.trim() ?? "",
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ? "key" : "",
    env.WHOFI_DEVICE_KEY_SECRET?.trim() ? "secret" : ""
  ].join("|");
  const cached = cache.get(key);
  if (cached) return cached;

  const resolved = await resolveUncached(env, mode);
  cache.set(key, resolved);
  return resolved;
}

export function clearStorageBackendCache() {
  cache.clear();
}

async function resolveUncached(env: NodeJS.ProcessEnv, mode: StorageMode): Promise<ResolvedBackend> {
  if (mode === "file") return { backend: "file", fallback: false };
  if (mode === "memory") return { backend: "memory", fallback: false };
  if (!env.SUPABASE_URL?.trim() || !env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    if (mode === "supabase") throw new Error("Supabase is not configured");
    return { backend: "file", fallback: false };
  }
  if (!env.WHOFI_DEVICE_KEY_SECRET?.trim()) {
    const message = "WhoFi storage fell back to file: WHOFI_DEVICE_KEY_SECRET is not configured";
    if (mode === "supabase") throw new Error("WHOFI_DEVICE_KEY_SECRET is not configured");
    console.warn(redactSecrets(message, env));
    return { backend: "file", fallback: true };
  }
  if (mode === "auto") {
    const reachable = await probeSupabase(env);
    if (!reachable) {
      console.warn(redactSecrets("WhoFi storage fell back to file: Supabase is unreachable", env));
      return { backend: "file", fallback: true };
    }
  }
  return { backend: "supabase", fallback: false };
}

export async function probeSupabase(env: NodeJS.ProcessEnv) {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch(new URL("/rest/v1/", url), {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`
      },
      signal: controller.signal
    });
    return response.ok || response.status === 401 || response.status === 404;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Supabase probe failed";
    if (message.includes(key)) {
      console.warn(redactSecrets(message, env));
    }
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
