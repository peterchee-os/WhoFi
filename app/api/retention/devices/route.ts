import { NextRequest, NextResponse } from "next/server";
import { getAdminAuthStatus } from "@/lib/admin-auth";
import { deleteStoredDevice } from "@/lib/retention/purge";
import { redactSecrets } from "@/lib/store/redact";

export const runtime = "nodejs";

export async function DELETE(request: NextRequest) {
  const adminStatus = getAdminAuthStatus(request);
  if (!adminStatus.authenticated) {
    return NextResponse.json(
      { error: "Admin authentication required" },
      { status: adminStatus.configured ? 401 : 503 }
    );
  }

  const deviceId = request.nextUrl.searchParams.get("deviceKey")?.trim() ?? "";
  if (!deviceId) {
    return NextResponse.json({ error: "Device id is required" }, { status: 400 });
  }

  const dryRun = request.nextUrl.searchParams.get("dryRun") !== "false";
  try {
    const result = await deleteStoredDevice(deviceId, process.env, { dryRun });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Device delete failed";
    console.warn(`Device delete failed: ${redactSecrets(message)}`);
    return NextResponse.json({ error: "Device delete failed" }, { status: 500 });
  }
}
