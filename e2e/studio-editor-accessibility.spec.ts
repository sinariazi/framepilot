import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./studio-fixture";
import { generatedDraft, revisionId } from "./studio-workflow";

async function activate(page: Page, target: Locator) {
  await expect(target).toBeEnabled();
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(
    "scene operation keyboard focus at width " + viewport.width,
    async ({ page, api }) => {
      await page.setViewportSize(viewport);
      const editor = await generatedDraft(page, api);
      const original = api.revisionSnapshot(revisionId).revision.storyboard!;
      expect(original.scenes).toHaveLength(2);
      const scenes = editor.getByRole("list", { name: "Storyboard scenes" });
      const sceneButtons = scenes.getByRole("button");
      const status = editor.locator(".editor-status");
      const selected = scenes.getByRole("button", { pressed: true });

      await activate(page, sceneButtons.nth(1));
      await expect(selected).toBeFocused();
      await expect(
        editor.getByRole("heading", { name: "Scene 2", exact: true }),
      ).toBeVisible();

      await activate(page, sceneButtons.first());
      await activate(
        page,
        editor.getByRole("button", { name: "Duplicate", exact: true }),
      );
      await expect(sceneButtons).toHaveCount(3);
      await expect(selected).toBeFocused();
      await expect(selected).toHaveText(/^2\./);
      await expect(status).toHaveText("Duplicated scene 2 of 3.");

      const down = editor.getByRole("button", {
        name: "Move down",
        exact: true,
      });
      await activate(page, down);
      await expect(down).toBeDisabled();
      await expect(selected).toBeFocused();
      await expect(selected).toHaveText(/^3\./);
      await expect(status).toHaveText("Moved scene to position 3 of 3.");

      const up = editor.getByRole("button", { name: "Move up", exact: true });
      await activate(page, up);
      await expect(selected).toBeFocused();
      await expect(selected).toHaveText(/^2\./);

      const remove = editor.getByRole("button", {
        name: "Delete",
        exact: true,
      });
      page.once("dialog", (dialog) => dialog.dismiss());
      await activate(page, remove);
      await expect(sceneButtons).toHaveCount(3);
      await expect(remove).toBeFocused();

      page.once("dialog", (dialog) => dialog.accept());
      await activate(page, remove);
      await expect(sceneButtons).toHaveCount(2);
      await expect(selected).toBeFocused();
      await expect(selected).toHaveText(/^2\./);
      await expect(status).toHaveText(
        "Deleted scene 2. Selected scene 2 of 2.",
      );

      await activate(
        page,
        editor.getByRole("button", { name: "Add scene", exact: true }),
      );
      await expect(sceneButtons).toHaveCount(3);
      await expect(selected).toBeFocused();
      await expect(selected).toHaveText(/^3\./);
      await expect(status).toHaveText("Added scene 3 of 3.");
      await expect(selected).toHaveCSS("outline-style", "solid");
      await expect(selected).toBeInViewport();

      page.once("dialog", (dialog) => dialog.accept());
      await activate(page, remove);
      await expect(sceneButtons).toHaveCount(2);
      await expect(selected).toBeFocused();
      await expect(selected).toHaveText(/^2\./);
      expect(api.storyboardSaves).toHaveLength(0);
      expect(api.revisionSnapshot(revisionId).revision.storyboard).toEqual(
        original,
      );
    },
  );
}

test("keyboard save, stage navigation and explicit approval", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const title = editor.getByLabel("Storyboard title");
  await title.focus();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" — reviewed");
  await expect(title).toHaveValue("Practice builds skills — reviewed");

  const stages = page.getByRole("navigation", { name: "Production stages" });
  const mediaStage = stages.getByRole("button", { name: /^media/i });
  const scriptStage = stages.getByRole("button", { name: /^script/i });
  await activate(page, mediaStage);
  await expect(mediaStage).toBeFocused();
  await expect(editor).toBeHidden();
  await activate(page, scriptStage);
  await expect(scriptStage).toBeFocused();
  await expect(title).toHaveValue("Practice builds skills — reviewed");

  await activate(page, editor.getByRole("button", { name: "Save changes" }));
  const status = editor.locator(".editor-status");
  await expect(status).toHaveText("Saved version 3.");
  await expect(status).toBeFocused();
  expect(api.storyboardSaves).toHaveLength(1);
  expect(api.revisionSnapshot(revisionId).revision.status).toBe("draft");

  const review = editor.getByRole("checkbox", {
    name: /I have reviewed this saved storyboard/,
  });
  const approve = editor.getByRole("button", {
    name: "Approve saved version 3",
  });
  await expect(approve).toBeDisabled();
  await review.focus();
  await page.keyboard.press("Space");
  await expect(review).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(approve).toBeFocused();
  page.once("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("Enter");
  await expect(mediaStage).toHaveAttribute("aria-current", "step");
  await expect(mediaStage).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Prepare narration and captions" }),
  ).toBeEnabled();
  expect(api.revisionSnapshot(revisionId).revision.status).toBe("approved");
});
