import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const out = await realpath(process.env.FP061_TARGET ?? "");
assert.match(basename(out), /^fp061-live-[a-zA-Z0-9_-]+$/);
const project = JSON.parse(await readFile(join(out, "project.json"), "utf8"));
const selection = JSON.parse(
  await readFile(join(out, "selection.json"), "utf8"),
);
const origin = "http://127.0.0.1:3101";
const mode = process.argv[2];
assert(["submit", "verify"].includes(mode));
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  let posts = 0;
  let rejected = false;
  await context.route("**/*", async (route) => {
    const req = route.request();
    if (!req.url().startsWith(origin + "/")) return route.abort();
    if (["GET", "HEAD"].includes(req.method())) return route.continue();
    if (
      mode !== "submit" ||
      req.method() !== "POST" ||
      req.url() !==
        origin + "/api/v1/revisions/" + project.revisionId + "/jobs" ||
      posts !== 0
    ) {
      rejected = true;
      return route.abort();
    }
    try {
      const body = req.postDataJSON();
      assert.equal(body.kind, "generate-storyboard");
      assert.deepEqual(body.generationSelection, selection);
    } catch {
      rejected = true;
      return route.abort();
    }
    posts++;
    return route.continue();
  });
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
    await panel
      .getByLabel("Input USD per million tokens")
      .fill(String(selection.rates.inputNanoUsd / 1000));
    await panel
      .getByLabel("Output USD per million tokens")
      .fill(String(selection.rates.outputNanoUsd / 1000));
    await panel
      .getByLabel("Maximum estimated reservation (USD, up to 1)")
      .fill("0.10");
    await expect(generate).toBeDisabled();
    await panel
      .getByRole("checkbox", { name: /I verified current prices/ })
      .check();
    await expect(generate).toBeEnabled();
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/revisions/" + project.revisionId + "/jobs"),
      ),
      generate.click(),
    ]);
    assert.equal(response.status(), 202);
    await expect(
      panel.getByText(/Submitted provider:.*alibaba\/qwen4-35b-a3b/),
    ).toBeVisible();
    await page.reload();
    await expect(
      panel.getByText(/Submitted provider:.*alibaba\/qwen4-35b-a3b/),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Cancel generation" }),
    ).toBeVisible();
    assert.equal(posts, 1);
  } else {
    const report = JSON.parse(
      await readFile(join(out, "terminal-state.json"), "utf8"),
    );
    await expect(
      panel.getByText(/Submitted provider:.*alibaba\/qwen4-35b-a3b/),
    ).toBeVisible();
    if (report.generation.status === "completed") {
      await expect(
        panel.getByRole("status").filter({ hasText: "Storyboard ready" }),
      ).toBeVisible();
      await expect(panel.locator(".scene-list .scene-card")).toHaveCount(
        report.revision.storyboard.scenes.length,
      );
    } else {
      await expect(
        panel.getByRole("status").filter({
          hasText:
            report.generation.status === "failed"
              ? "Generation failed"
              : "Generation cancelled",
        }),
      ).toBeVisible();
    }
    assert.equal(posts, 0);
  }
  assert.equal(rejected, false);
  assert.deepEqual(errors, []);
  await panel.screenshot({ path: join(out, "studio-" + mode + ".png") });
  await writeFile(
    join(out, "browser-" + mode + ".json"),
    JSON.stringify({ passed: true, mode, posts, errors }, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  await context.close();
} finally {
  await browser.close();
}
