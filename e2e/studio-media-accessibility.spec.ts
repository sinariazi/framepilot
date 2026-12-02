import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./studio-fixture";
import { approvedDraft, preparedDraft, revisionId } from "./studio-workflow";

async function activate(page: Page, target: Locator) {
  await expect(target).toBeEnabled();
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
}

test("keyboard media preparation and subtitle focus recovery", async ({
  page,
  api,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const media = await approvedDraft(page, api);
  await activate(
    page,
    media.getByRole("button", {
      name: "Prepare narration and captions",
      exact: true,
    }),
  );
  await expect(
    media.getByRole("button", { name: "Cancel preparation" }),
  ).toBeEnabled();
  api.advanceMedia(revisionId, "running");
  api.advanceMedia(revisionId, "completed");
  const open = media.getByRole("button", { name: "Edit subtitles only" });
  await expect(open).toBeEnabled();
  const before = api.revisionSnapshot(revisionId);
  const manifest = api.manifestSnapshot(before.manifestId!);
  const editor = media.getByRole("group", { name: "Edit on-screen subtitles" });
  const cues = editor.locator("textarea[data-cue-id]");
  const stages = page.getByRole("navigation", { name: "Production stages" });
  const previewStage = stages.getByRole("button", { name: /^preview/i });

  await activate(page, open);
  await expect(cues.first()).toBeFocused();
  await expect(previewStage).toBeDisabled();
  await activate(
    page,
    editor.getByRole("button", { name: "Split cue", exact: true }).first(),
  );
  await expect(cues).toHaveCount(2);
  await expect(cues.nth(1)).toBeFocused();
  await activate(
    page,
    editor.getByRole("button", { name: "Delete cue", exact: true }).nth(1),
  );
  await expect(cues).toHaveCount(1);
  await expect(cues.first()).toBeFocused();

  await activate(
    page,
    editor.getByRole("button", { name: "Add cue in gap", exact: true }),
  );
  await expect(cues).toHaveCount(2);
  await expect(cues.first()).toBeFocused();
  await expect(cues.first()).toHaveValue("");
  await expect(
    editor.getByRole("button", { name: "Save subtitles only", exact: true }),
  ).toBeDisabled();
  await activate(
    page,
    editor.getByRole("button", { name: "Discard edits", exact: true }),
  );
  await expect(open).toBeFocused();
  await expect(previewStage).toBeEnabled();
  expect(api.captionEdits).toHaveLength(0);
  expect(api.revisionSnapshot(revisionId)).toEqual(before);

  await activate(page, open);
  await expect(cues.first()).toBeFocused();
  await expect(cues.first()).toHaveValue("Fixture caption 1");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("Keyboard-corrected subtitle");
  await activate(
    page,
    editor.getByRole("button", { name: "Save subtitles only", exact: true }),
  );
  const status = media.getByText(
    "Subtitles saved. Updated prepared snapshot loaded.",
    { exact: true },
  );
  await expect(status).toBeFocused();
  await expect(open).toBeEnabled();
  await expect(previewStage).toBeEnabled();
  const saved = api.revisionSnapshot(revisionId);
  expect(saved.manifestId).not.toBe(manifest.id);
  expect(saved.revision).toEqual(before.revision);
  expect(saved.editVersion).toBe(before.editVersion);
  expect(api.captionEdits).toHaveLength(1);
  const updated = api.manifestSnapshot(saved.manifestId!);
  expect(updated.assets).toEqual(manifest.assets);
  expect(updated.scenes[1]).toEqual(manifest.scenes[1]);
  expect(updated.scenes[0]).toEqual({
    ...manifest.scenes[0],
    captions: [
      {
        ...manifest.scenes[0]!.captions[0],
        text: "Keyboard-corrected subtitle",
      },
    ],
  });
  expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
});

test("keyboard preview slider, timeline clips and disclosure", async ({
  page,
  api,
}) => {
  const { manifest } = await preparedDraft(page, api, "portrait");
  const stages = page.getByRole("navigation", { name: "Production stages" });
  await activate(page, stages.getByRole("button", { name: /^preview/i }));
  const preview = page.getByRole("region", { name: "Video preview" });
  const slider = preview.getByRole("slider", {
    name: "Timeline position",
    exact: true,
  });
  await expect(slider).toHaveValue("0");
  await expect(stages.getByRole("button", { name: /^preview/i })).toBeFocused();
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    "00:00.000 of 00:15.000, frame 0, scene 1 of 2",
  );
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("1");
  await expect(slider).toBeFocused();
  await page.keyboard.press("End");
  await expect(slider).toHaveValue("449");
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    /frame 449, scene 2 of 2$/,
  );
  await page.keyboard.press("Home");
  await expect(slider).toHaveValue("0");
  const timeline = preview.getByRole("region", {
    name: "Measured production timeline",
  });
  const scene = timeline
    .getByRole("group", { name: "scenes" })
    .getByRole("button", { name: /^Scene 2 ·/ });
  await activate(page, scene);
  await expect(slider).toHaveValue("225");
  await expect(scene).toBeFocused();
  await expect(scene).toHaveAttribute("aria-current", "step");
  const cue = timeline
    .getByRole("group", { name: "captions" })
    .getByRole("button", { name: /^Fixture caption 2 ·/ });
  await activate(page, cue);
  await expect(slider).toHaveValue("255");
  const disclosure = preview.getByRole("button", { name: "Close preview" });
  await activate(page, disclosure);
  const reopen = preview.getByRole("button", { name: "Open video preview" });
  await expect(reopen).toBeFocused();
  await expect(reopen).toHaveAttribute("aria-expanded", "false");
  await expect(slider).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(slider).toHaveValue("255");
  await expect(disclosure).toBeFocused();

  // Disabling Remotion's automatic play-button focus must not remove
  // keyboard playback via the Studio's native Play/Pause button.
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(slider).toHaveValue("0");
  const play = preview.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled();
  await play.focus();
  await page.keyboard.press("Space");
  const pause = preview.getByRole("button", { name: "Pause", exact: true });
  await expect(pause).toBeFocused();
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(0);
  await page.keyboard.press("Space");
  await expect(play).toBeFocused();
  expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
});

test("keyboard render confirmation and verified export link order", async ({
  page,
  api,
}) => {
  const { manifest } = await preparedDraft(page, api);
  const stages = page.getByRole("navigation", { name: "Production stages" });
  await activate(page, stages.getByRole("button", { name: /^export/i }));
  const panel = page.getByRole("region", { name: "Render and download video" });
  const render = panel.getByRole("button", { name: "Render MP4", exact: true });
  page.once("dialog", (dialog) => dialog.dismiss());
  await activate(page, render);
  expect(api.renderRequests).toHaveLength(0);
  page.once("dialog", (dialog) => dialog.accept());
  await activate(page, render);
  await expect(
    panel.getByRole("button", { name: "Cancel render" }),
  ).toBeEnabled();
  api.advanceRender(revisionId, "running");
  api.advanceRender(revisionId, "completed");
  await expect(
    panel.getByRole("heading", { name: "Verified output" }),
  ).toBeVisible();
  const exportId = api.revisionSnapshot(revisionId).exportId!;
  const mp4 = panel.getByRole("link", { name: "Download MP4", exact: true });
  await mp4.focus();
  await expect(mp4).toBeFocused();
  await expect(mp4).toHaveCSS("outline-style", "solid");
  for (const [label, filename] of [
    ["SRT", "captions.srt"],
    ["VTT", "captions.vtt"],
  ] as const) {
    await page.keyboard.press("Tab");
    const link = panel.getByRole("link", {
      name: "Download " + label,
      exact: true,
    });
    await expect(link).toBeFocused();
    await expect(link).toHaveAttribute("download", filename);
    await expect(link).toHaveAttribute(
      "href",
      "/api/v1/exports/" + exportId + "/files/" + filename,
    );
  }
  expect(api.renderRequests).toEqual([
    { revisionId, expectedManifestId: manifest.id },
  ]);
  expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
});
