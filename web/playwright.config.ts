import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 9 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3077",
    screenshot: "only-on-failure",
    actionTimeout: 45_000,
    trace: "retain-on-failure",
    viewport: { width: 1280, height: 900 },
  },
  outputDir: "e2e/.results",
});
