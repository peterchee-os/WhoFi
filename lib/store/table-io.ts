import { createSupabaseServerClient } from "../db/supabase-server";
import { redactSecrets } from "./redact";

const tables = new Set([
  "activity_log",
  "alert",
  "company_registry_entry",
  "device",
  "device_review_state",
  "email_delivery",
  "network_observation",
  "notification_settings",
  "profile",
  "review_activity",
  "review_ignore",
  "snapshot_capture",
  "snapshot_history_entry",
  "snapshot_review_policy",
  "wifi_session"
]);

export type TableIo = {
  rpc(name: string, args: Record<string, unknown>): Promise<unknown>;
  select(table: string): Promise<Record<string, unknown>[]>;
};

export function createSupabaseTableIo(env: NodeJS.ProcessEnv = process.env): TableIo {
  const client = createSupabaseServerClient(env);
  return {
    async rpc(name, args) {
      const { data, error } = await client.rpc(name, args);
      if (error) throw new Error(redactSecrets(error.message, env));
      return data;
    },
    async select(table) {
      assertTable(table);
      const { data, error } = await client.from(table).select("*").limit(5000);
      if (error) throw new Error(redactSecrets(error.message, env));
      return (data ?? []) as Record<string, unknown>[];
    }
  };
}

export function createPgTableIo(query: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>): TableIo {
  return {
    async rpc(name, args) {
      if (name === "apply_review_state") {
        const rows = await query("select apply_review_state($1::jsonb) as result", [jsonParam(args.payload)]);
        return rows[0]?.result;
      }
      if (name === "replace_snapshot_archive") {
        const rows = await query("select replace_snapshot_archive($1::jsonb) as result", [jsonParam(args.payload)]);
        return rows[0]?.result;
      }
      if (name === "replace_snapshot_review_policy") {
        const rows = await query("select replace_snapshot_review_policy($1::jsonb) as result", [jsonParam(args.next_policy)]);
        return rows[0]?.result;
      }
      if (name === "replace_company_registry") {
        const rows = await query("select replace_company_registry($1::jsonb) as result", [jsonParam(args.entries)]);
        return rows[0]?.result;
      }
      if (name === "purge_expired_data") {
        const rows = await query(
          "select purge_expired_data($1::integer, $2::integer, $3::boolean) as result",
          [args.observation_days, args.snapshot_days, args.dry_run]
        );
        return rows[0]?.result;
      }
      if (name === "delete_device_data") {
        const rows = await query("select delete_device_data($1::text, $2::boolean) as result", [
          args.target_device_key,
          args.dry_run
        ]);
        return rows[0]?.result;
      }
      throw new Error("Unknown database function");
    },
    async select(table) {
      assertTable(table);
      return query(`select * from ${table}`);
    }
  };
}

function jsonParam(value: unknown) {
  return JSON.stringify(value ?? null);
}

function assertTable(table: string) {
  if (!tables.has(table)) throw new Error("Unknown table");
}
