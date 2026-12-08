import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { redactSecrets } from "../store/redact";

export function assertServerRuntime() {
  if (typeof window !== "undefined") {
    throw new Error("Supabase storage is server-only");
  }
}

export function createSupabaseServerClient(env: NodeJS.ProcessEnv = process.env): SupabaseClient {
  assertServerRuntime();
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new Error("Supabase is not configured");
  }
  try {
    return createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Supabase client could not be created";
    throw new Error(redactSecrets(message, env));
  }
}
