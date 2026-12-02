import type { Locator } from "@playwright/test";
import { expect, test } from "./studio-fixture";
import { generatedDraft, revisionId, projectPath } from "./studio-workflow";

// A populated nested textarea can contribute its initial text to the label
// text used by Playwright. Scope to the narration label and its textarea,
// independently of the current narration value or the proposal instructions.
function narrationField(editor: Locator) {
  return editor
    .locator("label")
    .filter({ hasText: /^Narration/ })
    .locator("textarea");
}

// Nested option text may also participate in label matching.
function animationField(editor: Locator) {
  return editor
    .locator("label")
    .filter({ hasText: /^Animation/ })
    .locator("select");
}

test("scene edits survive stage navigation, declined refresh and saved reload", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const initial = api.revisionSnapshot(revisionId).revision.storyboard!;
  const narration = "Practice a small skill every day and track your progress.";
  await narrationField(editor).fill(narration);
  await editor
    .getByLabel("Headline", { exact: true })
    .fill("Build a daily habit");
  await animationField(editor).selectOption("typewriter");
  await expect(
    editor.getByText("Unsaved changes", { exact: true }),
  ).toBeVisible();
  await expect(
    editor.getByRole("button", { name: "Approve saved version 2" }),
  ).toBeDisabled();
  expect(api.storyboardSaves).toHaveLength(0);
  expect(api.revisionSnapshot(revisionId).revision.storyboard).toEqual(initial);

  const stages = page.getByRole("navigation", { name: "Production stages" });
  await stages.getByRole("button", { name: /^media/i }).click();
  await stages.getByRole("button", { name: /^script/i }).click();
  await expect(narrationField(editor)).toHaveValue(narration);
  let refreshPrompt = "";
  page.once("dialog", async (dialog) => {
    refreshPrompt = dialog.message();
    await dialog.dismiss();
  });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  expect(refreshPrompt).toBe("Discard unsaved storyboard edits?");
  await expect(editor.getByLabel("Headline", { exact: true })).toHaveValue(
    "Build a daily habit",
  );
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editor.getByRole("status").filter({ hasText: /^Saved version 3\.$/ }),
  ).toBeVisible();
  const saved = api.revisionSnapshot(revisionId);
  expect(saved.editVersion).toBe(3);
  expect(api.storyboardSaves).toHaveLength(1);
  expect(api.storyboardSaves[0]!.expectedVersion).toBe(2);
  expect(saved.revision.storyboard!.scenes[0]).toEqual({
    ...initial.scenes[0],
    narration,
    props: { headline: "Build a daily habit", animation: "typewriter" },
  });
  expect(saved.revision.storyboard!.scenes[1]).toEqual(initial.scenes[1]);
  await page.reload();
  await expect(narrationField(editor)).toHaveValue(narration);
  await expect(editor.getByLabel("Headline", { exact: true })).toHaveValue(
    "Build a daily habit",
  );
  await expect(animationField(editor)).toHaveValue("typewriter");
  await expect(
    editor.getByRole("button", { name: "Save changes" }),
  ).toBeDisabled();
});

test("scene duplication, reordering, deletion and insertion preserve original scenes", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const original = api.revisionSnapshot(revisionId).revision.storyboard!.scenes;
  await editor.getByRole("button", { name: "Duplicate", exact: true }).click();
  await editor.getByRole("button", { name: "Move down", exact: true }).click();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editor.getByRole("status").filter({ hasText: /^Saved version 3\.$/ }),
  ).toBeVisible();
  const duplicated =
    api.revisionSnapshot(revisionId).revision.storyboard!.scenes;
  expect(duplicated).toHaveLength(3);
  expect(duplicated.slice(0, 2)).toEqual(original);
  expect(duplicated[2]!.id).not.toBe(original[0]!.id);
  expect({ ...duplicated[2], id: original[0]!.id }).toEqual(original[0]);
  await page.reload();
  await expect(editor).toContainText("Saved version 3");
  await editor.getByRole("button", { name: /^3\. typography/ }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "Delete", exact: true }).click();
  await editor.getByRole("button", { name: /^1\. typography/ }).click();
  await editor.getByRole("button", { name: "Add scene", exact: true }).click();
  const narration = "Review your progress at the end of each week.";
  await narrationField(editor).fill(narration);
  await editor.getByLabel("Headline", { exact: true }).fill("Review progress");
  await editor.getByRole("button", { name: "Move down", exact: true }).click();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editor.getByRole("status").filter({ hasText: /^Saved version 4\.$/ }),
  ).toBeVisible();
  const saved = api.revisionSnapshot(revisionId).revision.storyboard!.scenes;
  expect(saved).toHaveLength(3);
  expect(saved.slice(0, 2)).toEqual(original);
  expect(saved[2]!.id).not.toBe(duplicated[2]!.id);
  expect(saved[2]!.narration).toBe(narration);
  expect(new Set(saved.map((scene) => scene.id)).size).toBe(3);
  expect(api.storyboardSaves.map((input) => input.expectedVersion)).toEqual([
    2, 3,
  ]);
  await page.reload();
  await editor.getByRole("button", { name: /^3\. typography/ }).click();
  await expect(narrationField(editor)).toHaveValue(narration);
  await expect(editor.getByLabel("Headline", { exact: true })).toHaveValue(
    "Review progress",
  );
});

test("a stale edit in a second tab is retained until explicit saved reload", async ({
  page,
  context,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const second = await context.newPage();
  await second.goto(projectPath);
  const otherEditor = second.getByRole("region", { name: "Storyboard editor" });
  await expect(otherEditor).toContainText("Saved version 2");
  await otherEditor
    .getByLabel("Storyboard title")
    .fill("Unsaved second-tab title");
  await editor.getByLabel("Storyboard title").fill("First-tab saved title");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editor.getByRole("status").filter({ hasText: /^Saved version 3\.$/ }),
  ).toBeVisible();
  await otherEditor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    otherEditor
      .getByRole("alert")
      .filter({ hasText: "Your local edits are retained" }),
  ).toBeVisible();
  await expect(otherEditor.getByLabel("Storyboard title")).toHaveValue(
    "Unsaved second-tab title",
  );
  await expect(
    otherEditor.getByRole("button", { name: "Save changes" }),
  ).toBeDisabled();
  expect(api.storyboardConflicts).toBe(1);
  expect(api.storyboardSaves.map((input) => input.expectedVersion)).toEqual([
    2, 2,
  ]);
  expect(api.revisionSnapshot(revisionId).revision.storyboard!.title).toBe(
    "First-tab saved title",
  );
  expect(api.revisionSnapshot(revisionId).editVersion).toBe(3);

  second.once("dialog", (dialog) => dialog.dismiss());
  await otherEditor
    .getByRole("button", { name: "Reload saved storyboard" })
    .click();
  await expect(otherEditor.getByLabel("Storyboard title")).toHaveValue(
    "Unsaved second-tab title",
  );
  second.once("dialog", (dialog) => dialog.accept());
  await otherEditor
    .getByRole("button", { name: "Reload saved storyboard" })
    .click();
  await expect(
    otherEditor
      .getByRole("status")
      .filter({ hasText: /^Saved storyboard reloaded\.$/ }),
  ).toBeVisible();
  await expect(otherEditor.getByLabel("Storyboard title")).toHaveValue(
    "First-tab saved title",
  );
  await otherEditor
    .getByLabel("Storyboard title")
    .fill("Recovered second-tab title");
  await otherEditor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    otherEditor.getByRole("status").filter({ hasText: /^Saved version 4\.$/ }),
  ).toBeVisible();
  expect(api.storyboardSaves.map((input) => input.expectedVersion)).toEqual([
    2, 2, 3,
  ]);
  expect(api.revisionSnapshot(revisionId).revision.storyboard!.title).toBe(
    "Recovered second-tab title",
  );
  await second.close();
});

test("approval review is blocked by unsaved or blank narration", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const review = editor.getByRole("checkbox", {
    name: /I have reviewed this saved storyboard/,
  });
  const approve = editor.getByRole("button", {
    name: /^Approve saved version/,
  });
  await expect(review).toBeEnabled();
  await expect(approve).toBeDisabled();
  await review.check();
  await expect(approve).toBeEnabled();
  await narrationField(editor).fill("");
  await expect(review).not.toBeChecked();
  await expect(review).toBeDisabled();
  await expect(approve).toBeDisabled();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editor.getByRole("status").filter({ hasText: /^Saved version 3\.$/ }),
  ).toBeVisible();
  await expect(
    editor.getByText("Resolve before approval", { exact: true }),
  ).toBeVisible();
  await expect(review).toBeDisabled();
  await expect(approve).toBeDisabled();
  expect(
    api.revisionSnapshot(revisionId).revision.storyboard!.scenes[0]!.narration,
  ).toBe("");
  await narrationField(editor).fill("Practice regularly to improve a skill.");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editor.getByRole("status").filter({ hasText: /^Saved version 4\.$/ }),
  ).toBeVisible();
  await expect(review).toBeEnabled();
  await expect(approve).toBeDisabled();
  await review.check();
  await expect(approve).toBeEnabled();
  expect(api.revisionSnapshot(revisionId).revision.status).toBe("draft");
});

test("editorial arithmetic findings follow draft edits and saved reload without changing narration", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const review = editor.getByRole("region", { name: "Approve storyboard" });
  const confirmation = review.getByRole("checkbox", {
    name: /I have reviewed this saved storyboard/,
  });
  const approve = review.getByRole("button", {
    name: /^Approve saved version/,
  });
  const wrong =
    "An initial deposit of 1000 euros grows to 1500.00 euros after 5 years at 10% annual compound interest, with no further deposits, withdrawals, fees or taxes.";
  const corrected = wrong.replace("1500.00", "1610.51");
  const before = api.revisionSnapshot(revisionId);
  await narrationField(editor).fill(wrong);
  await expect(review).toContainText("Findings reflect the unsaved draft.");
  await expect(review).toContainText("Possible arithmetic inconsistency");
  await expect(review).toContainText("1610.51 euros, not 1500.00 euros");
  await expect(approve).toBeDisabled();
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
  expect(api.storyboardSaves).toHaveLength(0);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toContainText("Saved version 3");
  await page.reload();
  await expect(narrationField(editor)).toHaveValue(wrong);
  await expect(review).toContainText("Findings reflect the saved storyboard.");
  await expect(review).toContainText("Possible arithmetic inconsistency");
  await expect(review).toContainText(
    "technical approval is not publication approval",
  );
  await expect(approve).toBeDisabled();
  // Advisories do not change the existing technical approval contract.
  await confirmation.check();
  await expect(approve).toBeEnabled();
  expect(api.approvalRequests).toHaveLength(0);
  await narrationField(editor).fill(corrected);
  await expect(confirmation).not.toBeChecked();
  await expect(approve).toBeDisabled();
  await expect(review).not.toContainText("Possible arithmetic inconsistency");
  await expect(review).toContainText(
    "The supported compound-interest calculation gives 1610.51 euros",
  );
  await expect(review).toContainText(
    "does not verify the assumptions, real returns, or any other claim",
  );
  expect(
    api.revisionSnapshot(revisionId).revision.storyboard!.scenes[0]!.narration,
  ).toBe(wrong);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toContainText("Saved version 4");
  await page.reload();
  await expect(narrationField(editor)).toHaveValue(corrected);
  await expect(review).toContainText(
    "The supported compound-interest calculation gives 1610.51 euros",
  );
  await expect(approve).toBeDisabled();
  expect(
    api.revisionSnapshot(revisionId).revision.storyboard!.scenes[0]!.narration,
  ).toBe(corrected);
  expect(api.storyboardSaves).toHaveLength(2);
  expect(api.approvalRequests).toHaveLength(0);
});
