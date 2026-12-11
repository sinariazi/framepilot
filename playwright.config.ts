import { defineConfig, devices } from "@playwright/test";
import { E2E_ORIGIN } from "./e2e/origin";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  outputDir: "test-results",
  use: {
    baseURL: E2E_ORIGIN,
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command:
      "pnpm --filter @framepilot/studio exec next dev --hostname 127.0.0.1 --port 3101",
    url: E2E_ORIGIN + "/projects",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      // Fail closed if a browser request escapes the fixture. The runtime
      // merges explicit process environment values over workspace .env.
      DATABASE_URL: "",
      OLLAMA_BASE_URL: "http://127.0.0.1:1",
      // Explicit test-only model identity; never inherit a retired workspace model.
      OLLAMA_MODEL: "gemma4:12b",
      FRAMEPILOT_ALLOW_REMOTE_OLLAMA: "0",
      FRAMEPILOT_ALLOW_HOST_OLLAMA: "0",
      FRAMEPILOT_ENABLE_CHANNEL_AUTHORING: "0",
      FRAMEPILOT_CONTAINER_STUDIO: "0",
      FRAMEPILOT_DATA_DIR: "tmp/playwright-data",
      NEXT_TELEMETRY_DISABLED: "1",
      // Explicitly isolate optional provider flags from the workspace .env.
      FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY:
        process.env.FRAMEPILOT_E2E_MODULAR === "1" ? "1" : "0",
      FRAMEPILOT_ENABLE_HOSTED_GENERATION:
        process.env.FRAMEPILOT_E2E_MODULAR === "1" ? "1" : "0",
      FRAMEPILOT_ENABLE_CALIBRATED_PACING:
        process.env.FRAMEPILOT_E2E_MODULAR === "1" ? "1" : "0",
      AI_GATEWAY_API_KEY: "",
    },
  },
});
