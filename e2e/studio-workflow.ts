import type { Page } from "@playwright/test";
import { expect, type StudioFixture } from "./studio-fixture";

export const revisionId = "e2e-revision-1";
export const projectPath = "/projects/e2e-project-1";

export async function generatedDraft(
  page: Page,
  api: StudioFixture,
  orientation: "landscape" | "portrait" = "landscape",
) {
  await page.goto("/projects/new");
  await page.getByLabel("Project name").fill("Storyboard editing fixture");
  await page.getByLabel("Video topic").fill("How daily practice builds skills");
  await page.getByLabel("Target audience").fill("Beginners");
  await page.getByLabel("Target duration (seconds)").fill("15");
  await page.getByLabel("Aspect ratio").selectOption(orientation);
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page).toHaveURL(/\/projects\/e2e-project-1$/);
  const panel = page.getByRole("region", { name: "Creative generation" });
  await panel
    .getByRole("button", { name: "Generate storyboard", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Cancel generation" }),
  ).toBeEnabled();
  api.advanceGeneration(revisionId, "running");
  api.advanceGeneration(revisionId, "completed");
  const editor = page.getByRole("region", { name: "Storyboard editor" });
  await expect(editor.getByLabel("Storyboard title")).toHaveValue(
    "Practice builds skills",
  );
  await expect(editor).toContainText("Saved version 2");
  return editor;
}

export async function approvedDraft(
  page: Page,
  api: StudioFixture,
  orientation: "landscape" | "portrait" = "landscape",
) {
  const editor = await generatedDraft(page, api, orientation);
  await editor
    .getByRole("checkbox", { name: /I have reviewed this saved storyboard/ })
    .check();
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: /^Approve saved version/ }).click();
  const media = page.getByRole("region", { name: "Media preparation" });
  await expect(
    media.getByRole("button", { name: "Prepare narration and captions" }),
  ).toBeEnabled();
  return media;
}

export async function preparedDraft(
  page: Page,
  api: StudioFixture,
  orientation: "landscape" | "portrait" = "landscape",
) {
  const media = await approvedDraft(page, api, orientation);
  await media
    .getByRole("button", { name: "Prepare narration and captions" })
    .click();
  await expect(
    media.getByRole("button", { name: "Cancel preparation" }),
  ).toBeEnabled();
  api.advanceMedia(revisionId, "running");
  api.advanceMedia(revisionId, "completed");
  await expect(
    media.getByRole("heading", { name: "Prepared scene media" }),
  ).toBeVisible();
  const manifest = api.manifestSnapshot(
    api.revisionSnapshot(revisionId).manifestId!,
  );
  return { media, manifest };
}
