import type { Locator } from "@playwright/test";
import { expect, test } from "./studio-fixture";
import { approvedDraft, preparedDraft, revisionId } from "./studio-workflow";

function selectField(scope: Locator, label: RegExp) {
  return scope.locator("label").filter({ hasText: label }).locator("select");
}

test("media failure and retry recover saved settings and publish a frozen snapshot", async ({
  page,
  api,
}) => {
  const media = await approvedDraft(page, api);
  const approved = api.revisionSnapshot(revisionId).revision;
  await selectField(media, /^Voice/).selectOption("af_heart");
  const speed = media.getByRole("slider", { name: /^Speech speed/ });
  await speed.fill("1.15");
  await expect(speed).toHaveValue("1.15");
  await media
    .getByRole("button", { name: "Prepare narration and captions" })
    .click();
  await expect(
    media.getByRole("button", { name: "Cancel preparation" }),
  ).toBeEnabled();
  expect(api.mediaHistory(revisionId)[0]!.settings).toEqual({
    voiceId: "af_heart",
    speed: 1.15,
  });
  api.advanceMedia(revisionId, "running");
  const progress = media.getByRole("progressbar", {
    name: "Media preparation progress",
  });
  await expect(progress).toHaveAttribute("value", "40");
  await expect(media).toContainText(
    "1/2 scenes with stored caption checkpoints.",
  );
  await page.reload();
  await expect(progress).toHaveAttribute("value", "40");
  api.advanceMedia(revisionId, "failed");
  await expect(media.getByRole("alert")).toContainText("HANDLER_FAILED");
  await expect(
    media.getByRole("button", { name: "Retry media preparation" }),
  ).toBeEnabled();
  expect(api.revisionSnapshot(revisionId).manifestId).toBeNull();
  await page.reload();
  await expect(selectField(media, /^Voice/)).toHaveValue("af_heart");
  await expect(speed).toHaveValue("1.15");
  await media.getByRole("button", { name: "Retry media preparation" }).click();
  await expect(
    media.getByRole("button", { name: "Cancel preparation" }),
  ).toBeEnabled();
  const jobs = api.mediaHistory(revisionId);
  expect(jobs.map((job) => job.stage.status)).toEqual(["failed", "queued"]);
  expect(jobs[1]!.settings).toEqual(jobs[0]!.settings);
  expect(jobs[1]!.stage.id).not.toBe(jobs[0]!.stage.id);
  api.advanceMedia(revisionId, "running");
  await expect(progress).toHaveAttribute("value", "40");
  api.advanceMedia(revisionId, "completed");
  // After reload there is no explicit stage override: completion changes the
  // default stage from Media to Preview. Verify that transition before
  // returning to the media panel to inspect the prepared snapshot.
  const stages = page.getByRole("navigation", { name: "Production stages" });
  await expect(
    stages.getByRole("button", { name: /^preview/i }),
  ).toHaveAttribute("aria-current", "step");
  await stages.getByRole("button", { name: /^media/i }).click();
  await expect(
    media.getByRole("heading", { name: "Prepared scene media" }),
  ).toBeVisible();
  await expect(progress).toHaveAttribute("value", "100");
  const saved = api.revisionSnapshot(revisionId);
  expect(saved.revision).toEqual(approved);
  expect(saved.preparedScenes).toBe(2);
  const manifest = api.manifestSnapshot(saved.manifestId!);
  expect(manifest.scenes.map((entry) => entry.scene)).toEqual(
    approved.storyboard!.scenes,
  );
  expect(manifest.durationInFrames).toBe(450);
  await page.reload();
  await expect(
    stages.getByRole("button", { name: /^preview/i }),
  ).toHaveAttribute("aria-current", "step");
  await stages.getByRole("button", { name: /^media/i }).click();
  await expect(
    media.getByRole("heading", { name: "Prepared scene media" }),
  ).toBeVisible();
  await selectField(media, /^Inspect prepared scene/).selectOption("next");
  await expect(
    media.locator('audio[aria-label="Narration for scene 2"]'),
  ).toHaveAttribute(
    "src",
    "/api/v1/assets/" + manifest.scenes[1]!.audioAssetId + "/content",
  );
  await media.getByText("Review 1 subtitle cues", { exact: true }).click();
  await expect(
    media.getByRole("cell", { name: "Fixture caption 2" }),
  ).toBeVisible();
  expect(api.revisionSnapshot(revisionId).manifestId).toBe(manifest.id);
});

for (const orientation of ["landscape", "portrait"] as const) {
  test(
    "frozen " + orientation + " preview seeks and shares scene selection",
    async ({ page, api }) => {
      const { media, manifest } = await preparedDraft(page, api, orientation);
      const stages = page.getByRole("navigation", {
        name: "Production stages",
      });
      await stages.getByRole("button", { name: /^preview/i }).click();
      const preview = page.getByRole("region", { name: "Video preview" });
      const timeline = preview.getByRole("region", {
        name: "Measured production timeline",
      });
      const position = preview.getByRole("slider", {
        name: "Timeline position",
        exact: true,
      });
      await expect(preview.locator(".video-preview-stage")).toHaveAttribute(
        "data-orientation",
        orientation,
      );
      await expect(position).toHaveValue("0");
      await expect(position).toHaveAttribute("max", "449");
      const sceneTrack = timeline.getByRole("group", { name: "scenes" });
      const narrationTrack = timeline.getByRole("group", { name: "narration" });
      const captionTrack = timeline.getByRole("group", { name: "captions" });
      await expect(sceneTrack.getByRole("button")).toHaveCount(2);
      await expect(narrationTrack.getByRole("button")).toHaveCount(2);
      await expect(captionTrack.getByRole("button")).toHaveCount(2);
      const second = sceneTrack.getByRole("button", { name: /^Scene 2 ·/ });
      await second.click();
      await expect(position).toHaveValue("225");
      await expect(second).toHaveAttribute("aria-current", "step");
      await expect(selectField(preview, /^Current scene/)).toHaveValue("next");
      await captionTrack
        .getByRole("button", { name: /^Fixture caption 2 ·/ })
        .click();
      await expect(position).toHaveValue("255");
      await preview
        .getByRole("button", { name: "+1 frame", exact: true })
        .click();
      await expect(position).toHaveValue("256");
      await preview.getByRole("button", { name: "Close preview" }).click();
      await expect(position).toHaveCount(0);
      await preview.getByRole("button", { name: "Open video preview" }).click();
      await expect(position).toHaveValue("256");
      await stages.getByRole("button", { name: /^media/i }).click();
      await expect(selectField(media, /^Inspect prepared scene/)).toHaveValue(
        "next",
      );
      await stages.getByRole("button", { name: /^preview/i }).click();
      await expect(position).toHaveValue("256");
      await timeline
        .getByRole("button", { name: "Seek to 15.000 s", exact: true })
        .click();
      await expect(position).toHaveValue("449");
      await preview.getByRole("button", { name: "Start", exact: true }).click();
      await expect(position).toHaveValue("0");
      await expect(preview.getByRole("alert")).toHaveCount(0);
      expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
    },
  );
}

test("subtitle editing creates a new snapshot while preserving approved script and audio", async ({
  page,
  api,
}) => {
  const { media, manifest } = await preparedDraft(page, api);
  const before = api.revisionSnapshot(revisionId);
  const stages = page.getByRole("navigation", { name: "Production stages" });
  await media.getByRole("button", { name: "Edit subtitles only" }).click();
  const editor = media.getByRole("group", { name: "Edit on-screen subtitles" });
  const caption = editor
    .locator("label")
    .filter({ hasText: /^Caption 1/ })
    .locator("textarea");
  const save = editor.getByRole("button", { name: "Save subtitles only" });
  await caption.fill("Corrected fixture subtitle");
  await expect(
    stages.getByRole("button", { name: /^preview/i }),
  ).toBeDisabled();
  await expect(selectField(media, /^Inspect prepared scene/)).toBeDisabled();
  await editor.getByLabel("End (ms)", { exact: true }).fill("999999");
  await expect(save).toBeDisabled();
  await editor.getByRole("button", { name: "Discard edits" }).click();
  await expect(stages.getByRole("button", { name: /^preview/i })).toBeEnabled();
  expect(api.captionEdits).toHaveLength(0);
  expect(api.revisionSnapshot(revisionId)).toEqual(before);

  await media.getByRole("button", { name: "Edit subtitles only" }).click();
  await caption.fill("Corrected fixture subtitle");
  await save.click();
  await expect(stages.getByRole("button", { name: /^preview/i })).toBeEnabled();
  await expect(
    media.getByRole("button", { name: "Edit subtitles only" }),
  ).toBeEnabled();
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
        text: "Corrected fixture subtitle",
      },
    ],
  });
  expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
  await page.reload();
  await stages.getByRole("button", { name: /^media/i }).click();
  await media.getByText("Review 1 subtitle cues", { exact: true }).click();
  await expect(
    media.getByRole("cell", { name: "Corrected fixture subtitle" }),
  ).toBeVisible();
});
