import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

test("real Studio discovery, immutable publication, preview and Worker export", async ({
  page,
}) => {
  const target = process.env.FP036_TARGET!;
  const seed = JSON.parse(
    await readFile(resolve(target, "browser-seed.json"), "utf8"),
  ) as {
    projectId: string;
    revisionId: string;
    originalId: string;
    imageId: string;
    imageHash: string;
  };
  const path = "/api/v1/revisions/" + seed.revisionId;
  async function snapshot() {
    const response = await page.request.get(path + "/manifest");
    expect(response.status()).toBe(200);
    return (await response.json()).manifest;
  }
  const original = await snapshot();
  expect(original.id).toBe(seed.originalId);
  await page.goto("/projects/" + seed.projectId);
  const stages = page.getByRole("navigation", { name: "Production stages" });
  const media = page.getByRole("region", { name: "Media preparation" });
  const preview = page.getByRole("region", { name: "Video preview" });
  const showMedia = () =>
    stages.getByRole("button", { name: /^media/i }).click();
  const showPreview = () =>
    stages.getByRole("button", { name: /^preview/i }).click();
  async function attach() {
    await media
      .getByRole("button", {
        name: /^(Browse registered illustrations|Refresh illustrations)$/,
      })
      .click();
    await media
      .getByLabel("Select registered illustration")
      .selectOption(seed.imageId);
    await media.getByRole("button", { name: "Inspect illustration" }).click();
    const candidate = media.getByRole("img", {
      name: "Candidate illustration",
    });
    await expect(candidate).toBeVisible();
    await expect
      .poll(() =>
        candidate.evaluate((node: HTMLImageElement) => node.naturalWidth),
      )
      .toBe(512);
    const button = media.getByRole("button", {
      name: "Attach illustration",
      exact: true,
    });
    await expect(button).toBeEnabled();
    page.once("dialog", (dialog) => dialog.accept());
    const response = page.waitForResponse(
      (response) =>
        response.url().endsWith(path + "/illustration") &&
        response.request().method() === "POST",
    );
    await button.click();
    expect((await response).status()).toBe(201);
    await expect(
      media.getByRole("button", { name: "Remove illustration" }),
    ).toBeEnabled();
  }
  await showMedia();
  await expect(
    media.getByRole("heading", { name: "Prepared scene media" }),
  ).toBeVisible();
  await attach();
  const bound = await snapshot();
  expect(bound.id).not.toBe(original.id);
  expect(bound.scenes[0].illustration.assetId).toBe(seed.imageId);
  expect(bound.scenes[0].captions).toEqual(original.scenes[0].captions);
  expect(bound.scenes[0].audioAssetId).toBe(original.scenes[0].audioAssetId);
  await showPreview();
  const image = preview.getByRole("img", { name: "AI-generated illustration" });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBe(512);
  const bytes = await page.request.get(
    "/api/v1/assets/" + seed.imageId + "/illustration/" + seed.imageHash,
  );
  expect(bytes.status()).toBe(200);
  expect(sha(await bytes.body())).toBe(seed.imageHash);
  const position = preview.getByRole("slider", {
    name: "Timeline position",
    exact: true,
  });
  await expect(position).toHaveValue("0");
  await preview.getByRole("button", { name: "+1 frame", exact: true }).click();
  await expect(position).toHaveValue("1");
  await expect(image).toBeVisible();
  await preview
    .locator(".generation-actions")
    .getByRole("button", { name: "Play", exact: true })
    .click();
  await expect
    .poll(async () => Number(await position.inputValue()))
    .toBeGreaterThan(1);
  await preview.getByRole("button", { name: "Start", exact: true }).click();
  await expect(position).toHaveValue("0");
  await expect(preview.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: resolve(target, "illustrated-preview.png") });
  await showMedia();
  page.once("dialog", (dialog) => dialog.accept());
  await media.getByRole("button", { name: "Remove illustration" }).click();
  await expect(
    media.getByText(
      "Original typography is used until a verified image is attached.",
    ),
  ).toBeVisible();
  const removed = await snapshot();
  expect(removed.id).not.toBe(bound.id);
  expect(removed).toEqual({ ...original, id: removed.id });
  await attach();
  const final = await snapshot();
  expect(final.id).not.toBe(bound.id);
  expect(final.id).not.toBe(removed.id);
  expect(final).toEqual({ ...bound, id: final.id });
  await page.reload();
  await showPreview();
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBe(512);
  expect(await snapshot()).toEqual(final);
  await stages.getByRole("button", { name: /^export/i }).click();
  const render = page.getByRole("button", { name: "Render MP4", exact: true });
  await expect(render).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  const submission = page.waitForResponse(
    (response) =>
      response.url().endsWith(path + "/jobs") &&
      response.request().method() === "POST",
  );
  await render.click();
  const submitted = await submission;
  expect(submitted.status()).toBe(202);
  const { jobId } = await submitted.json();
  const compiled = process.env.FP036_COMPILED_QUALIFICATION === "1";
  if (compiled) {
    // The isolated supervisor runs the real candidate Worker and owns
    // reservation release. Never invoke a source Worker in this mode.
    await expect
      .poll(
        async () => {
          const response = await page.request.get(path);
          expect(response.status()).toBe(200);
          const state = await response.json();
          expect(state.render.id).toBe(jobId);
          if (state.render.status === "failed") throw Error("Render failed");
          return state.render.status;
        },
        { timeout: 180_000, intervals: [500, 1000, 2000] },
      )
      .toBe("completed");
  } else {
    try {
      await promisify(execFile)(
        "pnpm",
        [
          "--filter",
          "@framepilot/worker",
          "exec",
          "tsx",
          "src/illustration-workflow-smoke.ts",
          "browser-render",
        ],
        { timeout: 90_000, maxBuffer: 1024 * 1024 },
      );
    } catch {
      throw new Error("Isolated browser-submitted Worker render failed.");
    }
  }
  await page.getByRole("button", { name: "Refresh export status" }).click();
  await expect(
    page.getByRole("heading", { name: "Verified output" }),
  ).toBeVisible();
  const video = page.getByLabel("Rendered video", { exact: true });
  await expect
    .poll(() => video.evaluate((node: HTMLVideoElement) => node.videoWidth))
    .toBe(1920);
  const stateResponse = await page.request.get(path);
  expect(stateResponse.status()).toBe(200);
  const state = await stateResponse.json();
  expect(state.render.id).toBe(jobId);
  expect(state.render.status).toBe("completed");
  expect(state.render.attempt).toBe(1);
  const detailsResponse = await page.request.get(
    "/api/v1/exports/" + state.exportId,
  );
  expect(detailsResponse.status()).toBe(200);
  const details = await detailsResponse.json();
  expect(details.manifest).toEqual(final);
  const files = details.artifacts.files as Record<
    string,
    { sizeBytes: number; sha256: string }
  >;
  expect(Object.keys(files)).toHaveLength(8);
  for (const [file, fingerprint] of Object.entries(files)) {
    const response = await page.request.get(
      "/api/v1/exports/" + state.exportId + "/files/" + file,
    );
    expect(response.status()).toBe(200);
    const body = await response.body();
    expect(body.length).toBe(fingerprint.sizeBytes);
    expect(sha(body)).toBe(fingerprint.sha256);
    expect(body).toEqual(
      await readFile(resolve(target, "data/exports", state.exportId, file)),
    );
  }
  for (const [label, name] of [
    ["Download MP4", "video.mp4"],
    ["Download SRT", "captions.srt"],
    ["Download VTT", "captions.vtt"],
  ] as const) {
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: label }).click();
    const download = await pending;
    const destination = resolve(target, "browser-" + name);
    await download.saveAs(destination);
    expect(sha(await readFile(destination))).toBe(files[name]!.sha256);
  }
  await page.screenshot({ path: resolve(target, "verified-export.png") });
  await writeFile(
    resolve(target, "browser-outcome.json"),
    JSON.stringify(
      {
        passed: true,
        browserQualified: true,
        compiledCandidateMode: compiled,
        projectId: seed.projectId,
        revisionId: seed.revisionId,
        exportId: state.exportId,
        manifestId: final.id,
        renderJobId: jobId,
        verifiedSnapshots: 4,
        verifiedExportFiles: 8,
        renderAttempts: 1,
        additionalInference: false,
        deploymentAuthorized: false,
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
});
