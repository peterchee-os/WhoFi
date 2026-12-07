import { expect, test } from "@playwright/test";

const viewports = [
  { height: 800, width: 1280 },
  { height: 900, width: 1440 }
];

test.describe("company review and companies", () => {
  for (const viewport of viewports) {
    test(`reviews conflicts and hides identifiers at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/");
      const review = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Company review" }) });
      await expect(review.getByText("foundry-buildbox")).toBeVisible();
      await expect(review.getByText("ubuntu")).toBeVisible();
      await expect(page.locator(".metric-note")).toHaveText("2 company");

      await review.locator(".list-item").filter({ hasText: "foundry-buildbox" }).getByRole("button", { name: "Inspect" }).click();
      const inspector = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Inspect" }) });
      await expect(inspector.locator(".panel-header p")).toHaveText("foundry-buildbox");

      await review.locator(".list-item").filter({ hasText: "foundry-buildbox" }).getByRole("button", { name: "Ignore" }).click();
      await review.locator(".list-item").filter({ hasText: "ubuntu" }).getByRole("button", { name: "Ignore" }).click();
      await expect(review.getByText("Every device matches a company.")).toBeVisible();
      await page.reload();
      await expect(page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Company review" }) }).getByText("Every device matches a company.")).toBeVisible();

      await page.getByRole("button", { name: "Companies", exact: true }).click();
      const companyView = page.locator(".company-view");
      await expect(companyView.getByRole("button", { name: /Unmapped/ })).toBeVisible();
      await companyView.locator(".company-group-toggle").filter({ hasText: "Example A" }).filter({ hasNotText: "/" }).click();
      await expect(companyView.getByRole("button", { name: /lina-mbp/ })).toBeVisible();
      await expect(companyView).not.toContainText("02:11:22:33:44:10");
      await expect(page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Inspect" }) }).locator("dt", { hasText: "MAC" })).toHaveCount(0);
      const fit = await companyView.evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth
      }));
      expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth);
    });
  }
});
