import { realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const root = realpathSync(process.cwd());
const target = realpathSync(process.env.FP036_TARGET ?? "");
const nonce = process.env.FP036_DATABASE_NONCE ?? "";
const url = new URL(process.env.DATABASE_URL ?? "");
const name = "fp036_" + nonce;
if (
  process.env.FP036_BROWSER_QUALIFICATION !== "1" ||
  process.env.FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT !== "1" ||
  !/^[a-f0-9]{16}$/.test(nonce) ||
  url.protocol !== "postgresql:" ||
  url.hostname !== "127.0.0.1" ||
  url.username !== name ||
  url.pathname !== "/" + name ||
  !/^[a-f0-9]{48}$/.test(url.password) ||
  Number(url.port) < 1024 ||
  url.port === "5433" ||
  url.search ||
  url.hash ||
  dirname(target) !== realpathSync(resolve(root, "tmp/fp036")) ||
  !/^publication-verification-[a-zA-Z0-9_-]+$/.test(basename(target)) ||
  process.env.FRAMEPILOT_DATA_DIR !== resolve(target, "data") ||
  process.env.OLLAMA_BASE_URL !== "http://127.0.0.1:1"
)
  throw new Error("Explicit isolated browser qualification required.");

const origin = "http://127.0.0.1:3102";
const compiled = process.env.FP036_COMPILED_QUALIFICATION === "1";

export default defineConfig({
  testDir: ".",
  testMatch: "**/fp036-live-browser.ts",
  workers: 1,
  retries: 0,
  timeout: compiled ? 300_000 : 180_000,
  expect: { timeout: 20_000 },
  reporter: "list",
  outputDir: resolve(target, "browser-results"),
  use: {
    baseURL: origin,
    serviceWorkers: "block",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  ...(compiled
    ? {}
    : {
        webServer: {
          command:
            "pnpm --filter @framepilot/studio exec next dev --hostname 127.0.0.1 --port 3102",
          cwd: root,
          url: origin + "/projects",
          reuseExistingServer: false,
          timeout: 120_000,
          env: {
            NEXT_TELEMETRY_DISABLED: "1",
          },
        },
      }),
});
