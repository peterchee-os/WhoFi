import { defineConfig } from "@playwright/test";

const port = 3100;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  expect: {
    timeout: 10_000
  },
  fullyParallel: false,
  outputDir: "test-results/playwright",
  reporter: [["list"]],
  testDir: "tests/ui",
  timeout: 60_000,
  use: {
    baseURL,
    trace: "off"
  },
  webServer: {
    command: `npx next dev --port ${port}`,
    env: {
      ...process.env,
      NEXT_PUBLIC_WHOFI_MODE: "demo",
      WHOFI_ENABLE_LIVE_DEVICE_SOURCES: "false",
      WHOFI_REQUIRE_ADMIN_AUTH: "false"
    },
    reuseExistingServer: false,
    timeout: 120_000,
    url: baseURL
  },
  workers: 1
});
