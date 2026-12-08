import assert from "node:assert/strict";
import test from "node:test";
import { clearStorageBackendCache, resolveStorageBackend } from "../../lib/store/backend.ts";

const secretKey = "test-only-service-role-key";

test("auto uses the file backend when Supabase env is missing", async () => {
  clearStorageBackendCache();
  const resolved = await resolveStorageBackend({ WHOFI_STORAGE_BACKEND: "auto" });
  assert.equal(resolved.backend, "file");
  assert.equal(resolved.fallback, false);
});

test("auto falls back to file when Supabase is unreachable and redacts the key", async () => {
  clearStorageBackendCache();
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (message?: unknown) => {
    warnings.push(String(message));
  };
  try {
    const resolved = await resolveStorageBackend({
      SUPABASE_SERVICE_ROLE_KEY: secretKey,
      SUPABASE_URL: "http://127.0.0.1:9",
      WHOFI_DEVICE_KEY_SECRET: "test-only-device-key-secret",
      WHOFI_STORAGE_BACKEND: "auto"
    });
    assert.equal(resolved.backend, "file");
    assert.equal(resolved.fallback, true);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0]?.includes(secretKey), false);
    assert.match(warnings[0] ?? "", /unreachable/);
  } finally {
    console.warn = original;
    clearStorageBackendCache();
  }
});

test("explicit supabase mode reports missing configuration", async () => {
  clearStorageBackendCache();
  await assert.rejects(
    () => resolveStorageBackend({ WHOFI_STORAGE_BACKEND: "supabase" }),
    /Supabase is not configured/
  );
});
