import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const out = await realpath(process.env.FP059_TARGET ?? "");
assert.match(basename(out), /^fp059-hosted-micro-integration-[a-zA-Z0-9_-]+$/);
const project = JSON.parse(await readFile(join(out, "project.json"), "utf8"));
const port = process.env.FP059_STUDIO_PORT ?? "3101";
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
    const pacing = panel.getByRole("checkbox", {
      name: /Use measured documentary pacing/,
    });
    await expect(pacing).not.toBeChecked();
    await selector.selectOption("vercel-ai-gateway");
    await panel.getByLabel("Hosted model").selectOption("openai/gpt-5-mini");
    await panel
      .getByLabel("Date prices verified (UTC)")
      .fill(new Date().toISOString().slice(0, 10));
    await panel.getByLabel("Input USD per million tokens").fill("0.25");
    await panel.getByLabel("Output USD per million tokens").fill("2");
    await panel.getByLabel(/Maximum estimated reservation/).fill("2.50");
    const consent = panel.getByRole("checkbox", {
      name: /I verified current prices/,
    });
    await consent.check();
    await expect(generate).toBeEnabled();
    await pacing.check();
    await expect(consent).not.toBeChecked();
    await expect(generate).toBeDisabled();
    const micro = panel.getByRole("checkbox", {
      name: /Use recoverable micro documentary engine/,
    });
    await expect(micro).not.toBeChecked();
    await consent.check();
    await micro.check();
    await expect(consent).not.toBeChecked();
    await expect(generate).toBeDisabled();
    const recovery = panel.getByRole("checkbox", {
      name: /Allow up to three total attempts under the original budget/,
    });
    await expect(recovery).not.toBeChecked();
    await consent.check();
    await recovery.check();
    await expect(consent).not.toBeChecked();
    await expect(generate).toBeDisabled();
    await selector.selectOption("ollama");
    await selector.selectOption("vercel-ai-gateway");
    await expect(recovery).not.toBeChecked();
    await expect(consent).not.toBeChecked();
    await expect(pacing).toBeChecked();
    await expect(micro).toBeChecked();
    await recovery.check();
    await panel.getByLabel(/Maximum estimated reservation/).fill("2.51");
    await panel.getByLabel(/Maximum estimated reservation/).fill("2.50");
    await expect(consent).not.toBeChecked();
    await expect(generate).toBeDisabled();
    await consent.check();
    await expect(generate).toBeEnabled();
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().endsWith("/revisions/" + project.revisionId + "/jobs"),
      ),
      generate.click(),
    ]);
    assert.equal(response.status(), 202);
    const request = response.request().postDataJSON();
    assert.equal(request.kind, "generate-storyboard");
    assert.deepEqual(request.generationSelection, {
      provider: "vercel-ai-gateway",
      documentaryEngine: "micro-documentary-v1",
      recoverSettledAttempts: true,
      model: "openai/gpt-5-mini",
      upstream: "gateway-default",
      authorized: true,
      budgetNanoUsd: 2_500_000_000,
      rates: {
        inputNanoUsd: 250,
        outputNanoUsd: 2000,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
    });
    assert.equal(request.pacingProfileId, "kokoro-af-sarah-en-us-1.0-fp059-v1");
    await expect(
      panel.getByText(/Submitted provider:.*gpt-5-mini.*2\.50/),
    ).toBeVisible();
    await expect(
      panel.getByText(
        /Submitted recovery: Up to three attempts under the original/,
      ),
    ).toBeVisible();
    await expect(
      panel.getByText(/Submitted engine: Recoverable micro documentary/),
    ).toBeVisible();
    await expect(
      panel.getByText(/Submitted pacing:.*162\.225 WPM/),
    ).toBeVisible();
    await page.reload();
    await expect(
      panel.getByText(/Submitted pacing:.*162\.225 WPM/),
    ).toBeVisible();
    await expect(
      panel.getByText(/Submitted provider:.*gpt-5-mini.*2\.50/),
    ).toBeVisible();
    await expect(
      panel.getByText(
        /Submitted recovery: Up to three attempts under the original/,
      ),
    ).toBeVisible();
    await expect(
      panel.getByText(/Submitted engine: Recoverable micro documentary/),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Cancel generation" }),
    ).toBeVisible();
  } else {
    await expect(
      panel.getByRole("status").filter({ hasText: "Storyboard ready" }),
    ).toBeVisible();
    await expect(
      panel.getByText("Computer systems", { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByText(/Submitted provider:.*gpt-5-mini.*2\.50/),
    ).toBeVisible();
    await expect(
      panel.getByText(
        /Submitted recovery: Up to three attempts under the original/,
      ),
    ).toBeVisible();
    await expect(
      panel.getByText(/Submitted engine: Recoverable micro documentary/),
    ).toBeVisible();
    await expect(
      panel.getByText(/Submitted pacing:.*162\.225 WPM/),
    ).toBeVisible();
    await expect(panel.locator(".scene-list .scene-card")).toHaveCount(64);
  }
  assert.deepEqual(errors, []);
  await page.screenshot({ path: join(out, "studio-" + mode + ".png") });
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
