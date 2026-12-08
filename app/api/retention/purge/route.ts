import { NextRequest, NextResponse } from "next/server";
import { getAdminAuthStatus } from "@/lib/admin-auth";
import { purgeExpiredData } from "@/lib/retention/purge";
import { redactSecrets } from "@/lib/store/redact";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const adminStatus = getAdminAuthStatus(request);
  if (!adminStatus.authenticated) {
    return NextResponse.json(
      { error: "Admin authentication required" },
      { status: adminStatus.configured ? 401 : 503 }
    );
  }

  const body = await request.json().catch(() => ({})) as { dryRun?: unknown };
  const dryRun = body.dryRun !== false;
  try {
    const result = await purgeExpiredData(process.env, { dryRun });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Purge failed";
    console.warn(`Retention purge failed: ${redactSecrets(message)}`);
    return NextResponse.json({ error: "Purge failed" }, { status: 500 });
  }
}
