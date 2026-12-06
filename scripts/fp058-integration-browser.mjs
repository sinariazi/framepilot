import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const out = await realpath(process.env.FP058_TARGET ?? "");
assert.match(basename(out), /^fp058-integration-[a-zA-Z0-9_-]+$/);
const origin = "http://127.0.0.1:3101";
const cases = JSON.parse(await readFile(join(out, "cases.json"), "utf8"));
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const record of cases) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      serviceWorkers: "block",
    });
    try {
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
      const snapshot = JSON.parse(
        await readFile(join(out, record.name + "-before-browser.json"), "utf8"),
      );
      const manifest = snapshot.manifest;
      const events =
        manifest.scenes[0].choreography.objectAnimation.plan.events;
      await page.goto(origin + "/projects/" + record.projectId);
      const stages = page.getByRole("navigation", {
        name: "Production stages",
      });
      await stages.getByRole("button", { name: /^preview/i }).click();
      const preview = page.getByRole("region", { name: "Video preview" });
      const stage = preview.locator(".video-preview-stage");
      const position = preview.getByRole("slider", {
        name: "Timeline position",
      });
      const packet = stage.locator("[data-object-packet]");
      for (const event of events) {
        if (event.type !== "packet") continue;
        await position.fill(
          String(Math.floor((event.startFrame + event.endFrame - 1) / 2)),
        );
        await expect(packet).toHaveCount(1);
        await expect(packet).toHaveAttribute(
          "data-packet-edge",
          event.from + ":" + event.to,
        );
      }
      const first = events[0];
      const frame = Math.floor((first.startFrame + first.endFrame - 1) / 2);
      await position.fill(String(frame));
      await expect(packet).toHaveAttribute(
        "data-packet-edge",
        first.from + ":" + first.to,
      );
      await stage.screenshot({ path: join(out, record.name + "-preview.png") });
      await stages.getByRole("button", { name: /^media/i }).click();
      const media = page.getByRole("region", { name: "Media preparation" });
      await media
        .getByRole("button", { name: "Edit subtitles and choreography" })
        .click();
      const editor = media.getByRole("group", {
        name: "Edit subtitles and choreography",
      });
      const save = editor.getByRole("button", {
        name: "Save subtitles and choreography",
      });
      await editor.getByRole("button", { name: "Add action" }).click();
      await expect(save).toBeEnabled();
      await editor
        .getByLabel("End (ms)", { exact: true })
        .first()
        .fill("999999");
      await expect(save).toBeDisabled();
      await editor
        .getByLabel("End (ms)", { exact: true })
        .first()
        .fill(String(manifest.scenes[0].captions[0].endMs));
      await expect(save).toBeEnabled();
      await editor.screenshot({ path: join(out, record.name + "-editor.png") });
      await save.click();
      await expect(
        media.getByRole("button", { name: "Edit subtitles and choreography" }),
      ).toBeEnabled();
      await page.reload();
      await stages.getByRole("button", { name: /^media/i }).click();
      await media
        .getByRole("button", { name: "Edit subtitles and choreography" })
        .click();
      await expect(
        editor.getByRole("button", { name: "Remove action" }),
      ).toHaveCount(events.length + 1);
      await editor.getByRole("button", { name: "Discard edits" }).click();
      await stages.getByRole("button", { name: /^preview/i }).click();
      await position.fill(String(frame));
      await expect(packet).toHaveAttribute(
        "data-packet-edge",
        first.from + ":" + first.to,
      );
      assert.deepEqual(errors, []);
      results.push({
        name: record.name,
        packetSeeks: events.length,
        editReloaded: true,
      });
    } finally {
      await context.close();
    }
  }
  await writeFile(
    join(out, "browser-report.json"),
    JSON.stringify({ passed: true, actualHttpApi: true, results }, null, 2) +
      "\n",
    { flag: "wx" },
  );
} finally {
  await browser.close();
}
