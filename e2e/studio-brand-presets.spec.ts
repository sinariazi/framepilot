import { expect, test } from "./studio-fixture";
import { generatedDraft, projectPath, revisionId } from "./studio-workflow";

test("create and append preset versions, bind historical version and preserve approval", async ({
  page,
  api,
}, testInfo) => {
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
});
