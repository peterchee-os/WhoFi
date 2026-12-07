import { NextResponse } from "next/server";
import {
  normalizeMerakiClientSnapshot,
  type MerakiProviderConfig
} from "@/lib/providers/meraki";

const config: MerakiProviderConfig = {
  displayName: "Cisco Meraki",
  id: "meraki-shape",
  networkId: "example-network",
  type: "meraki"
};

export async function GET() {
  const observation = normalizeMerakiClientSnapshot(config, {
    description: "example-laptop",
    ip: "192.0.2.90",
    lastSeen: 1787356800,
    mac: "02:11:22:33:44:90",
    pskGroup: "MB100-EXAMPLE-A-MEMBER",
    recentDeviceConnection: "Wireless",
    recentDeviceName: "Example AP-01",
    recentDeviceSerial: "Q000-0000-0001",
    ssid: "Guest WiFi",
    status: "Online",
    usage: {
      recv: 420,
      sent: 95
    },
    vlan: "120"
  }, "2026-12-07T00:00:00.000Z");

  return NextResponse.json({
    observations: observation ? [observation] : [],
    provider: config
  });
}
