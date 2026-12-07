import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

const viewports = [
  { height: 800, label: "1280x800", width: 1280 },
  { height: 900, label: "1440x900", width: 1440 }
];

const tabs = ["Dashboard", "Devices", "Companies", "Usage", "Profiles", "Alerts", "Settings"];

test.describe("demo screenshots", () => {
  for (const viewport of viewports) {
    test(`visits every tab at ${viewport.label}`, async ({ page }) => {
      const outputDir = path.join("test-results", "screenshots", viewport.label);
      await mkdir(outputDir, { recursive: true });
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => {
        pageErrors.push(error.message);
      });

      await page.setViewportSize({ height: viewport.height, width: viewport.width });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "WhoFi" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Device Ledger" })).toBeVisible();

      for (const tab of tabs) {
        await page.getByRole("button", { name: tab, exact: true }).click();
        await expect(page.getByRole("heading", { level: 2, name: tab === "Dashboard" ? "WiFi Identity Ledger" : tab })).toBeVisible();
        await page.screenshot({
          fullPage: true,
          path: path.join(outputDir, `${tab.toLowerCase()}.png`)
        });
      }

      expect(pageErrors).toEqual([]);
    });
  }
});
