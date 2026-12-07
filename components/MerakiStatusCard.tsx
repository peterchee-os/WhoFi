import { useEffect, useState } from "react";
import { Activity, Check } from "lucide-react";

type MerakiCardStatus = {
  deviceCount?: number;
  lastError?: string;
  lastSuccessAt?: string;
  readiness?: "configured" | "error" | "missing_key" | "missing_network";
};

const readinessLabel: Record<NonNullable<MerakiCardStatus["readiness"]>, string> = {
  configured: "Configured",
  error: "Error",
  missing_key: "Missing key",
  missing_network: "Missing network ID"
};

export function MerakiStatusCard({
  onActivity,
  onNotice
}: {
  onActivity: (message: string) => void;
  onNotice: (notice: string) => void;
}) {
  const [status, setStatus] = useState<MerakiCardStatus>({});
  const [result, setResult] = useState("Not tested");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/providers/network/status")
      .then((response) => response.json())
      .then((payload) => {
        if (cancelled) return;
        const providers = Array.isArray(payload.providers) ? payload.providers : [];
        const meraki = providers.find((provider: { providerId?: string }) => provider.providerId === "meraki");
        setStatus(meraki ?? {});
        setLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runTest = async (path: string, label: string) => {
    setResult(label);
    try {
      const response = await fetch(path);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
      const count = typeof payload.count === "number" ? payload.count : 0;
      setResult(`${count} devices`);
      onNotice("Meraki test finished");
      onActivity(`Cisco Meraki ${label.toLowerCase()} returned ${count} devices`);
      if (path.endsWith("/test")) {
        setStatus((current) => ({
          ...current,
          deviceCount: count,
          lastError: undefined,
          lastSuccessAt: new Date().toISOString(),
          readiness: "configured"
        }));
      }
    } catch (error) {
      const message = redactClientText(error instanceof Error ? error.message : "Request failed");
      setResult(message);
      onNotice("Meraki test failed");
      onActivity(`Cisco Meraki test failed: ${message}`);
    }
  };

  const label = status.readiness ? readinessLabel[status.readiness] : loaded ? "Missing key" : "Checking";
  const fetchLine = status.lastSuccessAt
    ? `Last fetch: ${formatAge(status.lastSuccessAt)}${typeof status.deviceCount === "number" ? ` · ${status.deviceCount} devices` : ""}`
    : "Never fetched.";

  return (
    <div className="integration-item">
      <div className="integration-title">
        <div>
          <strong>Cisco Meraki</strong>
          <span>Network · Read-only client list · {label}</span>
          <span>{fetchLine}</span>
          {status.lastError ? <span>{status.lastError}</span> : null}
        </div>
        <span className={`integration-state ${status.readiness === "configured" ? "success" : status.readiness === "error" ? "error" : "idle"}`}>{result}</span>
      </div>
      <div className="integration-actions">
        <button className="text-button" onClick={() => runTest("/api/observations/meraki/shape", "Sample")} title="Test with sample data" type="button">
          <Check size={17} />
          Test with sample data
        </button>
        <button className="text-button" onClick={() => runTest("/api/observations/meraki/test", "Connection")} title="Test connection" type="button">
          <Activity size={17} />
          Test connection
        </button>
      </div>
    </div>
  );
}

function formatAge(value: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.round(minutes / 60)}h ago`;
}

function redactClientText(value: string) {
  return value.replace(/[A-Za-z0-9_-]{20,}/g, "[redacted]");
}
