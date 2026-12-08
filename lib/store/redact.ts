const secretEnvNames = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "WHOFI_DEVICE_KEY_SECRET",
  "WHOFI_ADMIN_PASSWORD",
  "WHOFI_ADMIN_SESSION_SECRET",
  "RESEND_API_KEY",
  "MERAKI_API_KEY",
  "OMADA_PASSWORD"
] as const;

export function redactSecrets(message: string, env: NodeJS.ProcessEnv = process.env) {
  let text = message;
  for (const name of secretEnvNames) {
    const secret = env[name]?.trim();
    if (secret && secret.length >= 4) {
      text = text.split(secret).join("[redacted]");
    }
  }
  return text
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/([0-9a-f]{2}:){5}[0-9a-f]{2}/gi, "[mac]");
}
