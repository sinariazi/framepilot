import { defineConfig } from "@playwright/test";
import { E2E_ORIGIN } from "./origin";

export default defineConfig({
  testDir: ".",
  testMatch: "external-editorial.browser.ts",
  workers: 1,
  timeout: 90000,
  use: {
    baseURL: E2E_ORIGIN,
    serviceWorkers: "block",
  },
  webServer: {
    cwd: process.cwd(),
    command:
      "cd apps/studio && node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port 3101",
    url: E2E_ORIGIN + "/projects/new/editorial",
    reuseExistingServer: false,
    timeout: 90000,
    env: {
      DATABASE_URL: "",
      OLLAMA_BASE_URL: "http://127.0.0.1:1",
      FRAMEPILOT_ENABLE_CREATOR_WORKFLOW: "1",
      FRAMEPILOT_ENABLE_EDITORIAL_PLANNING: "0",
      FRAMEPILOT_ENABLE_HOSTED_GENERATION: "0",
      FRAMEPILOT_ENABLE_HOSTED_RECOVERY: "0",
      AI_GATEWAY_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
