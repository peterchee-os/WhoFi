import { NextRequest, NextResponse } from "next/server";
import { getAdminAuthStatus } from "@/lib/admin-auth";
import { deviceSourceHttpStatus, merakiSetupMessage, redactDeviceSourceError } from "@/lib/device-snapshots";
import { getMerakiClientFromEnv, listMerakiObservations } from "@/lib/providers/meraki";
import { recordMerakiFetchFailure, recordMerakiFetchSuccess } from "@/lib/providers/meraki-status";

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

  const setupMessage = merakiSetupMessage();
  if (setupMessage) {
    recordMerakiFetchFailure(setupMessage);
    return NextResponse.json({ error: setupMessage }, { status: 409 });
  }

  try {
    const client = getMerakiClientFromEnv();
    const observations = await listMerakiObservations(client, {
      perPage: 100,
      timespanSeconds: 300
    });
    recordMerakiFetchSuccess(observations.length);

    return NextResponse.json({
      count: observations.length,
      provider: {
        displayName: client.config.displayName,
        id: client.config.id,
        networkId: client.config.networkId,
        organizationId: client.config.organizationId,
        type: client.config.type
      },
      status: "ok"
    });
  } catch (error) {
    const message = redactDeviceSourceError(error instanceof Error ? error.message : "Meraki test failed");
    recordMerakiFetchFailure(message);

    return NextResponse.json(
      {
        error: message
      },
      {
        status: deviceSourceHttpStatus(message)
      }
    );
  }
}
