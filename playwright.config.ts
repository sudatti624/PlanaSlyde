import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 20_000,
  fullyParallel: true,
  workers: 4,
  use: { actionTimeout: 5_000, trace: "off" },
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
