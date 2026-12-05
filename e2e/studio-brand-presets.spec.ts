import { expect, test } from "./studio-fixture";
import { generatedDraft, projectPath, revisionId } from "./studio-workflow";

test("create and append preset versions, bind historical version and preserve approval", async ({
  page,
  api,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.goto("/brand-presets");
  const editor = page.getByRole("region", { name: "Brand preset editor" });
  await editor
    .getByLabel("Preset ID", { exact: true })
    .fill("documentary-test");
  await editor
    .getByLabel("Preset name", { exact: true })
    .fill("Documentary test");
  await editor
    .getByRole("combobox", { name: /^Character/ })
    .selectOption("guide");
  await editor
    .getByRole("button", { name: "Create preset", exact: true })
    .click();
  await expect(editor.getByRole("status")).toContainText("version 1.");
  await editor
    .getByLabel("Preset name", { exact: true })
    .fill("Documentary next");
  await editor.getByRole("button", { name: "Save new version" }).click();
  await expect(editor.getByRole("status")).toContainText("version 2.");
  await page
    .getByRole("combobox", { name: /^Saved preset/ })
    .selectOption("documentary-test");
  await page
    .getByRole("combobox", { name: /^Exact preset version/ })
    .selectOption("1");
  await expect(editor.getByLabel("Preset name", { exact: true })).toHaveValue(
    "Documentary test",
  );
  await page.screenshot({
    path: testInfo.outputPath("FP038-4b-preset-library.png"),
    fullPage: true,
  });

  const storyboard = await generatedDraft(page, api);
  const binding = page.getByRole("region", { name: "Revision brand preset" });
  await binding
    .getByRole("combobox", { name: /^Saved preset/ })
    .selectOption("documentary-test");
  await binding
    .getByRole("combobox", { name: /^Exact preset version/ })
    .selectOption("1");
  await storyboard.getByLabel("Storyboard title").fill("Unsaved title");
  await expect(
    binding.getByRole("button", { name: "Apply selected version" }),
  ).toBeDisabled();
  await storyboard
    .getByLabel("Storyboard title")
    .fill("Practice builds skills");
  await expect(
    binding.getByRole("button", { name: "Apply selected version" }),
  ).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await binding.getByRole("button", { name: "Apply selected version" }).click();
  await expect(binding).toContainText("Documentary test · version 1");
  await expect(storyboard).toContainText("Saved version 3");
  expect(api.brandApplications).toEqual([
    {
      revisionId,
      expectedVersion: 2,
      presetId: "documentary-test",
      presetVersion: 1,
    },
  ]);
  expect(api.revisionSnapshot(revisionId).theme.id).toBe("documentary-test");
  await page.reload();
  await expect(binding).toContainText("Documentary test · version 1");
  await expect(storyboard).toContainText("Saved version 3");
  await page.screenshot({
    path: testInfo.outputPath("FP038-4b-draft-binding.png"),
    fullPage: true,
  });
  await storyboard
    .getByRole("checkbox", { name: /I have reviewed this saved storyboard/ })
    .check();
  page.once("dialog", (dialog) => dialog.accept());
  await storyboard
    .getByRole("button", { name: "Approve saved version 3" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Branded production" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Prepare narration and captions" }),
  ).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Production stages" })
    .getByRole("button", { name: /^script/i })
    .click();
  await expect(binding).toContainText("Approved revision · read-only binding.");
  await expect(
    binding.getByRole("button", { name: "Apply selected version" }),
  ).toHaveCount(0);
  await expect(page).toHaveURL(projectPath);

  const stages = page.getByRole("navigation", { name: "Production stages" });
  await stages.getByRole("button", { name: /^media/i }).click();
  const production = page.getByRole("region", { name: "Branded production" });
  const prepare = production.getByRole("button", {
    name: "Prepare branded narration and captions",
  });
  const cancelMedia = production.getByRole("button", {
    name: "Cancel branded preparation",
  });
  await expect(prepare).toBeEnabled();
  await production.getByLabel("Narration voice").selectOption("af_heart");
  await production.getByLabel("Narration speed").fill("1.15");
  await prepare.click();
  await expect(cancelMedia).toBeEnabled();
  await expect(prepare).toBeDisabled();
  expect(api.brandMediaRequests[0]?.input.narrationSettings).toEqual({
    voiceId: "af_heart",
    speed: 1.15,
  });
  await cancelMedia.click();
  await expect(prepare).toBeEnabled();
  await prepare.click();
  await expect(cancelMedia).toBeEnabled();
  expect(api.brandMediaRequests).toHaveLength(2);
  api.advanceBrandMedia(revisionId);
  await expect(
    production.getByRole("button", { name: "Review prepared brand plan" }),
  ).toBeVisible();
  await expect(prepare).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath("FP038-4d1-prepared-media.png"),
    fullPage: true,
  });
  await production
    .getByRole("button", { name: "Review prepared brand plan" })
    .click();
  await expect(production).toContainText("Total branded duration");
  await expect(production).toContainText("Daily practice builds useful skills");
  await production.getByRole("button", { name: "Open branded export" }).click();
  const render = production.getByRole("button", {
    name: "Render branded video",
    exact: true,
  });
  const cancelRender = production.getByRole("button", {
    name: "Cancel branded render",
  });
  await expect(render).toBeEnabled();
  await production.getByLabel("Caption delivery").selectOption("sidecar");
  await render.click();
  await expect(cancelRender).toBeEnabled();
  await expect(render).toBeDisabled();
  await cancelRender.click();
  await expect(render).toBeEnabled();
  await render.click();
  await expect(cancelRender).toBeEnabled();
  expect(api.brandRenderRequests).toHaveLength(2);
  expect(api.brandRenderRequests[0]?.input).toEqual(
    api.brandRenderRequests[1]?.input,
  );
  expect(api.brandRenderRequests[1]?.input.captionMode).toBe("sidecar");
  api.advanceBrandRender(revisionId);
  const mp4 = production.getByRole("link", { name: "Download branded MP4" });
  await expect(mp4).toHaveAttribute(
    "href",
    /^\/api\/v1\/brand-exports\/[^/]+\/files\/video\.mp4$/,
  );
  await expect(
    production.getByRole("link", { name: "Download branded SRT" }),
  ).toBeVisible();
  await expect(production.locator("video track")).toHaveAttribute(
    "src",
    /\/brand-exports\/[^/]+\/files\/captions\.vtt$/,
  );
  await expect(render).toBeDisabled();
  await page.reload();
  await stages.getByRole("button", { name: /^export/i }).click();
  await expect(mp4).toBeVisible();
  await expect(render).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath("FP038-4d1-published-output.png"),
    fullPage: true,
  });
});
