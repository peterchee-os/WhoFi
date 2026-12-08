import { createHmac } from "node:crypto";

const liveDeviceIdPattern = /^([^:]+):(.+):((?:[0-9a-f]{2}:){5}[0-9a-f]{2})$/i;

export type DeviceKeyParts = {
  deviceKey: string;
  ledgerId: string;
  macDisplay: string;
  macHash: string;
  providerId: string;
  source: string;
};

export function deviceKeyParts(ledgerId: string, secret: string): DeviceKeyParts {
  const trimmedSecret = secret.trim();
  if (!trimmedSecret) {
    throw new Error("WHOFI_DEVICE_KEY_SECRET is not configured");
  }

  const parsed = liveDeviceIdPattern.exec(ledgerId.trim());
  if (parsed) {
    const source = parsed[1] ?? "";
    const providerId = parsed[2] ?? "";
    const mac = (parsed[3] ?? "").toLowerCase();
    const macHash = hmac(mac, trimmedSecret);
    return {
      deviceKey: `${source}:${providerId}:${macHash}`,
      ledgerId: ledgerId.trim(),
      macDisplay: mac,
      macHash,
      providerId,
      source
    };
  }

  const macHash = hmac(ledgerId.trim(), trimmedSecret);
  return {
    deviceKey: `app:${macHash}`,
    ledgerId: ledgerId.trim(),
    macDisplay: "",
    macHash,
    providerId: "review",
    source: "app"
  };
}

function hmac(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}
