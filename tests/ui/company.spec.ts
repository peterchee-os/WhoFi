import { expect, test } from "@playwright/test";

const viewports = [
  { height: 800, width: 1280 },
  { height: 900, width: 1440 }
];

test.describe("company ledger", () => {
  for (const viewport of viewports) {
    test(`shows badges, filters, and the password group at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await page.getByRole("button", { name: "Devices", exact: true }).click();

      for (const label of ["Match", "VLAN only", "Password group only", "Conflict", "Unmapped", "Unknown"]) {
        await expect(page.locator(".company-badge", { hasText: label }).first()).toBeVisible();
      }

      const scroller = page.locator(".ledger-scroll").first();
      const fit = await scroller.evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth
      }));
      expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth);

      await page.getByLabel("Status").selectOption("conflict");
      await expect(page.getByText("1 current clients.")).toBeVisible();
      await expect(page.getByRole("row", { name: /foundry-buildbox/ })).toBeVisible();
      await expect(page.getByRole("row", { name: /lina-mbp/ })).toHaveCount(0);
      await expect(page).toHaveURL(/status=conflict/);

      await page.getByRole("button", { name: "Clear filters" }).click();
      await expect(page.getByText("6 current clients.")).toBeVisible();
      await expect(page).not.toHaveURL(/status=/);

      await page.getByLabel("Company").selectOption("Example B");
      await page.getByLabel("Network").selectOption("Guest WiFi");
      await expect(page.getByRole("row", { name: /river-iphone/ })).toBeVisible();
      await expect(page.getByRole("row")).toHaveCount(2);
      await expect(page).toHaveURL(/company=Example\+B/);
      await expect(page).toHaveURL(/network=Guest(\+|%20)WiFi/);

      await page.getByRole("button", { name: "Clear filters" }).click();
      await page.getByRole("row", { name: /lina-mbp/ }).click();
      const inspector = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Inspect" }) });
      await expect(inspector.getByText("MB100-EXAMPLE-A-MEMBER")).toBeVisible();
      await expect(inspector.getByText("Example A", { exact: true })).toBeVisible();
      await expect(inspector.locator("dt", { hasText: /^Password$/ })).toHaveCount(0);
      await expect(inspector).not.toContainText("passphrase");
    });
  }
});
