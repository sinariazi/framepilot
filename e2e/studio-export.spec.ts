import type { Page, Locator } from "@playwright/test";
import { expect, test, type StudioFixture } from "./studio-fixture";
import { preparedDraft, projectPath, revisionId } from "./studio-workflow";
import { sha256 } from "./media-fixture";

async function openExport(page: Page) {
  await page
    .getByRole("navigation", { name: "Production stages" })
    .getByRole("button", { name: /^export/i })
    .click();
  const panel = page.getByRole("region", { name: "Render and download video" });
  await expect(
    panel.getByRole("button", { name: "Render MP4", exact: true }),
  ).toBeEnabled();
  return panel;
}

async function submit(page: Page, panel: Locator, retry = false) {
  page.once("dialog", (dialog) => dialog.accept());
  await panel
    .getByRole("button", {
      name: retry ? "Retry render" : "Render MP4",
      exact: true,
    })
    .click();
  await expect(
    panel.getByRole("button", { name: "Cancel render" }),
  ).toBeEnabled();
}

async function finishRender(api: StudioFixture, panel: Locator) {
  api.advanceRender(revisionId, "running");
  await expect(
    panel.getByRole("progressbar", { name: "Render progress" }),
  ).toHaveAttribute("value", "50");
  api.advanceRender(revisionId, "completed");
  await expect(
    panel.getByRole("heading", { name: "Verified output" }),
  ).toBeVisible();
  return api.revisionSnapshot(revisionId).exportId!;
}

async function expectDownloadControls(panel: Locator, exportId: string) {
  for (const [label, filename] of [
    ["MP4", "video.mp4"],
    ["SRT", "captions.srt"],
    ["VTT", "captions.vtt"],
  ] as const) {
    const link = panel.getByRole("link", {
      name: "Download " + label,
      exact: true,
    });
    await expect(link).toHaveAttribute(
      "href",
      "/api/v1/exports/" + exportId + "/files/" + filename,
    );
    await expect(link).toHaveAttribute("download", filename);
  }
}

test("render failure and retry preserve snapshot and publish export controls and sidecars", async ({
  page,
  api,
}) => {
  const { media, manifest } = await preparedDraft(page, api);
  const approved = api.revisionSnapshot(revisionId);
  const panel = await openExport(page);
  const render = panel.getByRole("button", { name: "Render MP4", exact: true });
  page.once("dialog", (dialog) => dialog.dismiss());
  await render.click();
  expect(api.renderRequests).toHaveLength(0);
  await submit(page, panel);
  expect(api.renderRequests).toEqual([
    { revisionId, expectedManifestId: manifest.id },
  ]);
  api.advanceRender(revisionId, "running");
  const progress = panel.getByRole("progressbar", { name: "Render progress" });
  await expect(progress).toHaveAttribute("value", "50");
  await page.reload();
  await expect(progress).toHaveAttribute("value", "50");
  api.advanceRender(revisionId, "failed");
  await expect(
    panel.getByRole("alert").filter({ hasText: "HANDLER_FAILED" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Retry render" }),
  ).toBeEnabled();
  expect(api.revisionSnapshot(revisionId).exportId).toBeNull();
  await panel.getByRole("button", { name: "Review media" }).click();
  await expect(
    media.getByRole("heading", { name: "Prepared scene media" }),
  ).toBeVisible();
  await expect(
    media.getByRole("button", { name: "Edit subtitles only" }),
  ).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Production stages" })
    .getByRole("button", { name: /^export/i })
    .click();
  await submit(page, panel, true);
  const entries = api.renderHistory(approved.revision.projectId);
  expect(entries.map((entry) => entry.job.status)).toEqual([
    "queued",
    "failed",
  ]);
  expect(entries[0]!.job.id).not.toBe(entries[1]!.job.id);
  expect(entries.every((entry) => entry.manifestId === manifest.id)).toBe(true);
  const exportId = await finishRender(api, panel);
  await expect(progress).toHaveAttribute("value", "100");
  await expectDownloadControls(panel, exportId);
  const saved = api.revisionSnapshot(revisionId);
  expect(saved.revision).toEqual(approved.revision);
  expect(saved.manifestId).toBe(manifest.id);
  expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
  expect(api.renderRequests).toHaveLength(2);
  await page.reload();
  await expectDownloadControls(panel, exportId);
  const history = page.getByRole("region", { name: "Render history" });
  const failed = history.getByRole("listitem").filter({
    has: page.getByRole("heading", {
      name: "Revision 1 · failed",
      exact: true,
    }),
  });
  await expect(failed).toContainText("Earlier submission · selected revision");
  await expect(failed.getByRole("link")).toHaveCount(0);
  expect(api.exportSnapshot(exportId).manifest).toEqual(manifest);
  // Fetch the actual link target from Chromium. A native attachment transfer
  // was canceled with route.fulfill in the initial run; real file downloads
  // are an explicit production acceptance requirement, not claimed here.
  for (const [label, filename, mimeType, secondCueTime] of [
    [
      "SRT",
      "captions.srt",
      "application/x-subrip",
      "00:00:08,500 --> 00:00:12,500",
    ],
    ["VTT", "captions.vtt", "text/vtt", "00:00:08.500 --> 00:00:12.500"],
  ] as const) {
    const link = panel.getByRole("link", {
      name: "Download " + label,
      exact: true,
    });
    const result = await link.evaluate(async (element) => {
      const response = await fetch((element as HTMLAnchorElement).href, {
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      return {
        status: response.status,
        disposition: response.headers.get("content-disposition"),
        contentType: response.headers.get("content-type"),
        contentLength: response.headers.get("content-length"),
        bytes: Array.from(new Uint8Array(await response.arrayBuffer())),
      };
    });
    expect(result.status).toBe(200);
    expect(result.disposition).toBe('attachment; filename="' + filename + '"');
    expect(result.contentType).toBe(mimeType);
    const bytes = Buffer.from(result.bytes);
    expect(bytes.toString("utf8")).toContain("Fixture caption 2");
    expect(bytes.toString("utf8")).toContain(secondCueTime);
    const fingerprint =
      api.exportSnapshot(exportId).artifacts!.files[filename]!;
    expect(result.contentLength).toBe(String(fingerprint.sizeBytes));
    expect(bytes.length).toBe(fingerprint.sizeBytes);
    expect(sha256(bytes)).toBe(fingerprint.sha256);
  }
});

test("render preflight refuses a snapshot replaced by subtitle editing in another tab", async ({
  page,
  context,
  api,
}) => {
  const { manifest } = await preparedDraft(page, api);
  const panel = await openExport(page);
  const other = await context.newPage();
  await other.goto(projectPath);
  const stages = other.getByRole("navigation", { name: "Production stages" });
  await stages.getByRole("button", { name: /^media/i }).click();
  const media = other.getByRole("region", { name: "Media preparation" });
  await media.getByRole("button", { name: "Edit subtitles only" }).click();
  const editor = media.getByRole("group", { name: "Edit on-screen subtitles" });
  await editor
    .locator("label")
    .filter({ hasText: /^Caption 1/ })
    .locator("textarea")
    .fill("Updated in the second tab");
  await editor.getByRole("button", { name: "Save subtitles only" }).click();
  await expect(
    media.getByRole("button", { name: "Edit subtitles only" }),
  ).toBeEnabled();
  const updated = api.revisionSnapshot(revisionId).manifestId!;
  expect(updated).not.toBe(manifest.id);
  await expect(panel.getByText(manifest.id, { exact: true })).toBeVisible();
  expect(api.renderRequests).toHaveLength(0);
  page.once("dialog", (dialog) => dialog.accept());
  await panel.getByRole("button", { name: "Render MP4", exact: true }).click();
  await expect(
    panel
      .getByRole("alert")
      .filter({ hasText: "The reviewed snapshot changed" }),
  ).toBeVisible();
  expect(api.renderRequests).toHaveLength(0);
  expect(api.revisionSnapshot(revisionId).render).toBeNull();
  expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
  await expect(panel.getByText(updated, { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Render MP4" })).toBeEnabled();
  expect(api.renderRequests).toHaveLength(0);
  expect(api.revisionSnapshot(revisionId).render).toBeNull();
  await other.close();
});

test("mismatched export response cannot expose current output controls", async ({
  page,
  api,
}) => {
  await preparedDraft(page, api);
  const panel = await openExport(page);
  await submit(page, panel);
  const exportId = await finishRender(api, panel);
  api.setExportIdentityMismatch(exportId, true);
  await page.reload();
  await expect(
    panel.getByText("Verified export metadata or identity unavailable.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(panel.getByRole("link", { name: /^Download / })).toHaveCount(0);
  await expect(
    panel.getByRole("heading", { name: "Verified output" }),
  ).toHaveCount(0);
  api.setExportIdentityMismatch(exportId, false);
  await panel.getByRole("button", { name: "Refresh export status" }).click();
  await expectDownloadControls(panel, exportId);
  expect(api.renderRequests).toHaveLength(1);
});

test("historical export remains accessible while editing a forked revision", async ({
  page,
  api,
}) => {
  const { manifest } = await preparedDraft(page, api);
  const panel = await openExport(page);
  await submit(page, panel);
  const exportId = await finishRender(api, panel);
  const parent = api.revisionSnapshot(revisionId);
  const stages = page.getByRole("navigation", { name: "Production stages" });
  await stages.getByRole("button", { name: /^script/i }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Edit script in new revision" })
    .click();
  const editor = page.getByRole("region", { name: "Storyboard editor" });
  await expect(editor).toContainText("Saved version 1");
  const childId = "e2e-project-1-revision-2";
  expect(api.revisionSnapshot(childId).exportId).toBeNull();
  await stages.getByRole("button", { name: /^export/i }).click();
  await expect(
    page.getByText("Select an approved revision to render a new export.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(panel).toHaveCount(0);
  const history = page.getByRole("region", { name: "Render history" });
  const previous = history.getByRole("listitem").filter({
    has: page.getByRole("heading", {
      name: "Revision 1 · completed",
      exact: true,
    }),
  });
  await expect(previous).toContainText("Other revision");
  await expect(
    previous.getByRole("link", { name: "MP4", exact: true }),
  ).toHaveAttribute("href", "/api/v1/exports/" + exportId + "/files/video.mp4");
  await previous
    .getByRole("button", { name: "Open revision in Export" })
    .click();
  await expectDownloadControls(panel, exportId);
  await expect(panel.getByRole("button", { name: "Render MP4" })).toHaveCount(
    0,
  );
  expect(api.revisionSnapshot(revisionId)).toEqual(parent);
  expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
  expect(api.renderRequests).toHaveLength(1);
  await page.reload();
  await expect(editor).toContainText("Saved version 1");
  expect(api.revisionSnapshot(childId).exportId).toBeNull();
});
