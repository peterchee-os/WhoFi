import { expect, test } from "@playwright/test";

const viewports = [
  { height: 800, width: 1280 },
  { height: 900, width: 1440 }
];

test.describe("device ledger", () => {
  for (const viewport of viewports) {
    test(`fits and opens a row at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => {
        pageErrors.push(error.message);
      });

      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Device Ledger" })).toBeVisible();

      const iconHref = await page.locator('link[rel="icon"]').first().getAttribute("href");
      expect(iconHref).toBeTruthy();
      const iconResponse = await page.request.get(new URL(iconHref ?? "", page.url()).toString());
      expect(iconResponse.status()).toBe(200);

      for (const tab of ["Dashboard", "Devices"]) {
        await page.getByRole("button", { name: tab, exact: true }).click();
        const scroller = page.locator(".ledger-scroll").first();
        await expect(scroller).toBeVisible();
        const fit = await scroller.evaluate((element) => ({
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth
        }));
        expect(fit.scrollWidth, tab).toBeLessThanOrEqual(fit.clientWidth);
        await expect(scroller.getByText("Signal")).toBeVisible();
        await expect(scroller.locator(".row-chevron").first()).toBeVisible();
        const chevronBox = await scroller.locator(".row-chevron").first().boundingBox();
        expect(chevronBox).toBeTruthy();
        expect((chevronBox?.x ?? 0) + (chevronBox?.width ?? 0)).toBeLessThanOrEqual(viewport.width);
      }

      await page.getByRole("button", { name: "Devices", exact: true }).click();
      const lina = page.getByRole("row", { name: /lina-mbp/ });
      await lina.getByText("lina-mbp").click();
      const inspector = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Inspect" }) });
      await expect(inspector.locator(".panel-header p")).toHaveText("lina-mbp");
      await expect(lina).toHaveAttribute("aria-selected", "true");

      const runner = page.getByRole("row", { name: /build-runner-01/ });
      await lina.focus();
      await page.keyboard.press("Tab");
      await expect(runner).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(inspector.locator(".panel-header p")).toHaveText("build-runner-01");

      const ubuntu = page.getByRole("row", { name: /ubuntu/ });
      await ubuntu.focus();
      await page.keyboard.press("Space");
      await expect(inspector.locator(".panel-header p")).toHaveText("ubuntu");
      await expect(ubuntu).toHaveAttribute("aria-selected", "true");

      await inspector.getByRole("button", { name: "Assign", exact: true }).click();
      await expect(inspector.locator(".panel-header p")).toHaveText("ubuntu");
      await expect(ubuntu).toHaveAttribute("aria-selected", "true");

      expect(pageErrors).toEqual([]);
    });
  }
});
