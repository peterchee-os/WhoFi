import { NextRequest, NextResponse } from "next/server";
import {
  getLiveSourceAccessError,
  deviceSourceHttpStatus,
  loadDeviceSnapshot,
  readDeviceSource,
  redactDeviceSourceError
} from "@/lib/device-snapshots";
import { buildSessionSnapshot } from "@/lib/session-rollups";
import { getAdminAuthStatus } from "@/lib/admin-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const adminStatus = getAdminAuthStatus(request);
  if (!adminStatus.authenticated) {
    return NextResponse.json(
      {
        error: "Admin authentication required"
      },
      {
        status: adminStatus.configured ? 401 : 503
      }
    );
  }

  const source = readDeviceSource(request.nextUrl.searchParams.get("source"));
  const accessError = getLiveSourceAccessError(source, request.headers);

  if (accessError) {
    return NextResponse.json(
      {
        error: accessError.error,
        source
      },
      {
        status: accessError.status
      }
    );
  }

  try {
    const deviceSnapshot = await loadDeviceSnapshot(source);
    return NextResponse.json(buildSessionSnapshot(deviceSnapshot));
  } catch (error) {
    const message = error instanceof Error ? redactDeviceSourceError(error.message) : "Session snapshot failed";
    const status = deviceSourceHttpStatus(message);

    return NextResponse.json(
      {
        error: message,
        source
      },
      {
        status
      }
    );
  }
}
