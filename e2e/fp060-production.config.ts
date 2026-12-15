import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const root = realpathSync(process.cwd());
assert.equal(
  process.env.FP060_LIVE_UI,
  "1",
  "Explicit private live UI test required",
);
const target = realpathSync(process.env.FP060_LIVE_TARGET ?? "");
assert.equal(dirname(target), realpathSync(resolve(root, "tmp")));
assert.match(basename(target), /^fp060-studio-live-[a-zA-Z0-9_-]+$/);
const origin = process.env.FP060_LIVE_ORIGIN ?? "http://127.0.0.1:3000";
const isolated = origin === "http://127.0.0.1:3100";
const automatic = process.env.FP060_LIVE_AUTO === "1";
const executionReview = process.env.FP060_ISOLATED_EXECUTION_REVIEW === "1";
const documentaryAuthor = process.env.FP060_LIVE_DOCUMENTARY_AUTHOR === "1";
assert.ok(
  !documentaryAuthor || (isolated && executionReview && !automatic),
  "Documentary authoring requires isolated Detailed review",
);
assert.ok(
  !executionReview || isolated,
  "Execution qualification must use the isolated origin",
);
assert.ok(
  origin === "http://127.0.0.1:3000" ||
    (isolated && (automatic || executionReview)),
  "Live acceptance requires the approved local Studio origin",
);
const executablePath = process.env.FP060_BROWSER_EXECUTABLE;

export default defineConfig({
  testDir: ".",
  testMatch:
    process.env.FP060_LIVE_AUTO === "1"
      ? "fp060-automatic-production.live.ts"
      : "fp060-production.live.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: (documentaryAuthor ? 90 : 45) * 60_000,
  expect: { timeout: 30_000 },
  reporter: "list",
  outputDir: resolve(target, "browser-results"),
  use: {
    baseURL: origin,
    serviceWorkers: "block",
    acceptDownloads: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Intentionally no webServer: test the running application, never replace it.
});
