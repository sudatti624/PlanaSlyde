import { defineConfig } from "@playwright/test";

/** CI machines draw without a GPU, which is many times slower. */
const slow = Boolean(process.env.CI);

export default defineConfig({
  testDir: "e2e",
  timeout: slow ? 120_000 : 20_000,
  expect: { timeout: slow ? 30_000 : 5_000 },
  fullyParallel: true,
  workers: slow ? 2 : 4,
  use: { actionTimeout: slow ? 30_000 : 5_000, trace: "off" },
  projects: [
    {
      name: "web",
      testMatch: /.*\.web\.spec\.ts/,
      // Edge ships with Windows and shares its engine with WebView2.
      use: { channel: "msedge", baseURL: "http://localhost:1420", viewport: { width: 1440, height: 900 }, locale: "ja-JP" },
    },
    { name: "desktop", testMatch: /.*\.desktop\.spec\.ts/, timeout: 60_000 },
  ],
  webServer: { command: "pnpm dev", url: "http://localhost:1420", reuseExistingServer: true },
});
