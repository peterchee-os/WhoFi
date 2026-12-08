import { resolveStorageBackend } from "./backend";
import { createFileStores } from "./file-stores";
import { createMemoryStores } from "./memory-stores";
import { createRemoteStores } from "./remote-stores";
import { createSupabaseTableIo } from "./table-io";
import type { WhoFiStores } from "./types";

let memoryStores: WhoFiStores | undefined;

export async function openStores(env: NodeJS.ProcessEnv = process.env): Promise<WhoFiStores> {
  const resolved = await resolveStorageBackend(env);
  if (resolved.backend === "memory") {
    memoryStores ??= createMemoryStores(env.WHOFI_DEVICE_KEY_SECRET ?? "");
    return memoryStores;
  }
  if (resolved.backend === "supabase") {
    return createRemoteStores(createSupabaseTableIo(env), env.WHOFI_DEVICE_KEY_SECRET ?? "");
  }
  return createFileStores(env);
}

export function resetMemoryStores() {
  memoryStores = undefined;
}

export { clearStorageBackendCache, resolveStorageBackend, storageMode } from "./backend";
export { createFileStores } from "./file-stores";
export { createMemoryStores } from "./memory-stores";
export { createRemoteStores } from "./remote-stores";
export { createPgTableIo, createSupabaseTableIo } from "./table-io";
export type { WhoFiStores } from "./types";
