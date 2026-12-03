import { expect, test } from "./studio-fixture";
import { preparedDraft, revisionId } from "./studio-workflow";

test("attaches, previews and removes a registered illustration", async ({
  page,
  api,
}) => {
  api.illustrationEditsEnabled = true;
  const asset = api.registerIllustrationFixture();
  const { media, manifest: original } = await preparedDraft(page, api);
  await media.getByLabel("Registered illustration asset ID").fill(asset.id);
  await media.getByRole("button", { name: "Inspect illustration" }).click();
  const attach = media.getByRole("button", {
    name: "Attach illustration",
    exact: true,
  });
  await expect(attach).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await attach.click();
  await expect(
    media.getByRole("button", { name: "Remove illustration" }),
  ).toBeEnabled();
  const bound = api.manifestSnapshot(
    api.revisionSnapshot(revisionId).manifestId!,
  );
  expect(bound.scenes[0]?.illustration?.assetId).toBe(asset.id);
  expect(api.manifestSnapshot(original.id)).toEqual(original);
  expect(bound.scenes[0]?.captions).toEqual(original.scenes[0]?.captions);
  expect(bound.scenes[0]?.audioAssetId).toBe(original.scenes[0]?.audioAssetId);
  const stages = page.getByRole("navigation", { name: "Production stages" });
  await stages.getByRole("button", { name: /^preview/i }).click();
  await expect(
    page
      .getByRole("region", { name: "Video preview" })
      .getByRole("img", { name: "AI-generated illustration" }),
  ).toBeVisible();
  await stages.getByRole("button", { name: /^media/i }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await media.getByRole("button", { name: "Remove illustration" }).click();
  await expect(
    media.getByText(
      "Original typography is used until a verified image is attached.",
    ),
  ).toBeVisible();
  const restored = api.manifestSnapshot(
    api.revisionSnapshot(revisionId).manifestId!,
  );
  expect(restored).toEqual({ ...original, id: restored.id });
  expect(api.manifestSnapshot(bound.id)).toEqual(bound);
  expect(api.illustrationEdits).toHaveLength(2);
  expect(api.renderRequests).toHaveLength(0);
});

test("discovers registered illustrations without copying asset IDs", async ({
  page,
  api,
}) => {
  api.illustrationEditsEnabled = true;
  const asset = api.registerIllustrationFixture();
  const { media } = await preparedDraft(page, api);
  await media
    .getByRole("button", { name: "Browse registered illustrations" })
    .click();
  await media
    .getByLabel("Select registered illustration")
    .selectOption(asset.id);
  await media.getByRole("button", { name: "Inspect illustration" }).click();
  await expect(
    media.getByRole("img", { name: "Candidate illustration" }),
  ).toBeVisible();
  await expect(
    media.getByRole("button", { name: "Attach illustration", exact: true }),
  ).toBeEnabled();
  expect(api.illustrationEdits).toHaveLength(0);
});

test("keeps illustration controls hidden when the server feature is disabled", async ({
  page,
  api,
}) => {
  const { media } = await preparedDraft(page, api);
  await expect(
    media.getByRole("button", { name: "Edit subtitles only" }),
  ).toBeEnabled();
  await expect(
    media.getByLabel("Registered illustration asset ID"),
  ).toHaveCount(0);
  expect(api.illustrationEdits).toHaveLength(0);
});
