import { expect, test } from "@playwright/test";

test("meraki stays disabled until live sources are on, and settings does not call Meraki on load", async ({ page }) => {
  const liveCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/observations/meraki/test")) liveCalls.push(request.url());
  });

  await page.setViewportSize({ height: 800, width: 1280 });
  await page.goto("/");
  const meraki = page.getByRole("button", { name: "Meraki", exact: true });
  await expect(meraki).toBeDisabled();
  await expect(meraki).toHaveAttribute("title", "Live snapshots disabled");
  await expect(page.locator(".source-switch").getByRole("button", { name: "Omada (CLI)" })).toHaveCount(0);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText("Missing key")).toBeVisible();
  await expect(page.getByRole("button", { name: "Omada (CLI)" })).toBeVisible();
  expect(liveCalls).toEqual([]);

  await page.getByRole("button", { name: "Test connection" }).click();
  await expect.poll(() => liveCalls.length).toBe(1);
  await expect(page.getByText("Meraki isn't set up: API key or network ID missing")).toBeVisible();
});

test("a meraki setup or fetch error replaces the ledger and hides secrets", async ({ page }) => {
  await page.route("**/api/providers/network/status", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      json: {
        providers: [
          {
            configured: false,
            displayName: "Omada",
            liveSnapshotsEnabled: true,
            liveSourceTokenRequired: false,
            missing: [],
            providerId: "omada",
            required: []
          },
          {
            configured: false,
            displayName: "Cisco Meraki",
            liveSnapshotsEnabled: true,
            missing: ["MERAKI_API_KEY", "MERAKI_NETWORK_ID"],
            providerId: "meraki",
            required: ["MERAKI_API_KEY", "MERAKI_NETWORK_ID"]
          }
        ]
      }
    });
  });

  await page.setViewportSize({ height: 800, width: 1280 });
  await page.goto("/");
  const meraki = page.getByRole("button", { name: "Meraki", exact: true });
  await expect(meraki).toBeEnabled();
  await expect(meraki).toHaveAttribute("title", "Meraki isn't set up: API key or network ID missing");

  await page.route("**/api/snapshot-history/capture**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      json: {
        error: "Meraki isn't set up: API key or network ID missing",
        source: "meraki"
      },
      status: 409
    });
  });
  await meraki.click();
  await expect(page.locator(".source-empty")).toContainText("Meraki isn't set up: API key or network ID missing");
  await page.getByRole("button", { name: "Open Settings" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Settings" })).toBeVisible();

  await page.goto("/");
  await page.route("**/api/snapshot-history/capture**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      json: {
        error: "Meraki API 502: test-key-should-never-leak-0001",
        source: "meraki"
      },
      status: 502
    });
  });
  await page.getByRole("button", { name: "Meraki", exact: true }).click();
  await expect(page.locator(".source-empty")).toContainText("[redacted]");
  await expect(page.locator("body")).not.toContainText("test-key-should-never-leak-0001");

  await page.route("**/api/snapshot-history/capture**", async (route) => {
    const now = new Date().toISOString();
    await route.fulfill({
      contentType: "application/json",
      json: {
        count: 1,
        devices: [
          {
            apName: "Example AP-01",
            burstScore: 1,
            companyAttribution: {
              companyDisplay: "Example A",
              credentialGroup: "MB100-EXAMPLE-A-MEMBER",
              reason: "Example A matches the password group and VLAN 120.",
              status: "match",
              vlan: "120"
            },
            firstSeen: now,
            hostname: "example-laptop",
            id: "meraki:example:02",
            ip: "192.0.2.21",
            lastSeen: now,
            location: "Example",
            mac: "02:00:00:00:00:11",
            riskState: "normal",
            rxBytes: 1000,
            ssid: "Member WiFi",
            status: "unknown",
            txBytes: 1000
          }
        ],
        observedAt: now,
        source: "meraki"
      }
    });
  });
  await page.getByRole("button", { name: "Meraki", exact: true }).click();
  await expect(page.getByRole("row", { name: /example-laptop/ })).toBeVisible();
  await expect(page.locator(".company-badge", { hasText: "Match" }).first()).toBeVisible();
});
