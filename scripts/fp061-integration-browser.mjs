import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const out = await realpath(process.env.FP061_TARGET ?? "");
assert.match(basename(out), /^fp061-integration-[a-zA-Z0-9_-]+$/);
const project = JSON.parse(await readFile(join(out, "project.json"), "utf8"));
const port = process.env.FP061_STUDIO_PORT ?? "3101";
assert.match(port, /^\d{4,5}$/);
const origin = "http://127.0.0.1:" + port;
const mode = process.argv[2];
assert(["submit", "verify"].includes(mode));
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(origin + "/")
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.name));
  await page.goto(origin + "/projects/" + project.projectId);
  const panel = page.getByRole("region", { name: "Creative generation" });
  if (mode === "submit") {
    const selector = panel.getByRole("combobox", {
      name: "Generation provider",
    });
    await expect(selector).toHaveValue("ollama");
    const generate = panel.getByRole("button", {
      name: "Generate storyboard",
      exact: true,
    });
    await expect(generate).toBeEnabled();
    await selector.selectOption("vercel-ai-gateway");
    await expect(generate).toBeDisabled();
    await panel.getByLabel("Hosted model").selectOption("openai/gpt-5-mini");
    await panel
      .getByLabel("Date prices verified (UTC)")
      .fill(new Date().toISOString().slice(0, 10));
    await panel.getByLabel("Input USD per million tokens").fill("0.25");
    await panel.getByLabel("Output USD per million tokens").fill("2");
    const budget = panel.getByLabel(/Maximum estimated reservation/);
    await budget.fill("0.10");
    await panel
      .getByRole("checkbox", { name: /I verified current prices/ })
      .check();
    await expect(generate).toBeEnabled();
    // Changing the budget must revoke the earlier authorization.
    await budget.fill("0.11");
    await expect(generate).toBeDisabled();
    await budget.fill("0.10");
    await panel
      .getByRole("checkbox", { name: /I verified current prices/ })
      .check();
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().endsWith("/revisions/" + project.revisionId + "/jobs"),
      ),
      generate.click(),
    ]);
    assert.equal(response.status(), 202);
    await expect(
      panel.getByText(/Submitted provider:.*openai\/gpt-5-mini/),
    ).toBeVisible();
    await page.reload();
    await expect(
      panel.getByText(/Submitted provider:.*openai\/gpt-5-mini/),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Cancel generation" }),
    ).toBeVisible();
  } else {
    await expect(
      panel.getByRole("status").filter({ hasText: "Storyboard ready" }),
    ).toBeVisible();
    await expect(
      panel.getByText("HTTP requests", { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByText(/Submitted provider:.*openai\/gpt-5-mini/),
    ).toBeVisible();
    await expect(panel.locator(".scene-list .scene-card")).toHaveCount(3);
  }
  assert.deepEqual(errors, []);
  await panel.screenshot({ path: join(out, "studio-" + mode + ".png") });
  await writeFile(
    join(out, "browser-" + mode + ".json"),
    JSON.stringify(
      {
        passed: true,
        mode,
        actualStudio: true,
        errors,
      },
      null,
      2,
    ) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  await context.close();
} finally {
  await browser.close();
}
