import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const mode = process.env.FP060_CHANNEL_BROWSER_MODE;
const creator = process.env.FP060_CREATOR_BROWSER === "1";
assert.ok(mode === "disabled" || mode === "enabled");
const role = process.env.FP060_TEST_ROLE ?? "";
assert.match(role, /^fp060_[a-f0-9]{16}$/);
const db = new URL(process.env.FP060_TEST_DATABASE_URL ?? "");
assert.equal(db.protocol, "postgresql:");
assert.equal(db.hostname, "127.0.0.1");
assert.ok(Number(db.port) > 1024 && Number(db.port) !== 5433);
assert.equal(db.username, role);
assert.equal(db.pathname, "/" + role);
assert.match(db.password, /^[a-f0-9]{48}$/);
assert.equal(db.search + db.hash, "");
const root = realpathSync(process.cwd());
const output = realpathSync(process.env.FP060_CHANNEL_BROWSER_EVIDENCE ?? "");
assert.equal(dirname(output), realpathSync(resolve(root, "tmp")));
assert.match(basename(output), /^fp060-channel-browser-[A-Za-z0-9]+$/);
const origin = "http://127.0.0.1:3102";

export default defineConfig({
  testDir: ".",
  testMatch: creator
    ? "studio-creator-real.channel.ts"
    : "studio-channel-real.channel.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  outputDir: resolve(output, mode),
  use: {
    baseURL: origin,
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    cwd: root,
    command:
      "pnpm --filter @framepilot/studio exec next start --hostname 127.0.0.1 --port 3102",
    url: origin,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: db.toString(),
      OLLAMA_BASE_URL: "http://127.0.0.1:1",
      OLLAMA_MODEL: "gemma4:12b",
      FRAMEPILOT_DATA_DIR: resolve(output, "data"),
      FRAMEPILOT_ALLOW_REMOTE_OLLAMA: "0",
      FRAMEPILOT_ALLOW_HOST_OLLAMA: "0",
      FRAMEPILOT_ENABLE_CHANNEL_AUTHORING: mode === "enabled" ? "1" : "0",
      FRAMEPILOT_ENABLE_CREATOR_WORKFLOW:
        creator && mode === "enabled" ? "1" : "0",
      FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY: "0",
      FRAMEPILOT_ENABLE_HOSTED_GENERATION: "0",
      FRAMEPILOT_ENABLE_CALIBRATED_PACING: "0",
      FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT: "0",
      FRAMEPILOT_CONTAINER_STUDIO: "0",
      AI_GATEWAY_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
