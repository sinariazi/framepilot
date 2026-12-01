import type { Page } from "@playwright/test";
import { expect, type StudioFixture } from "./studio-fixture";

export const revisionId = "e2e-revision-1";
export const projectPath = "/projects/e2e-project-1";

export async function generatedDraft(page: Page, api: StudioFixture) {
  await page.goto("/projects/new");
  await page.getByLabel("Project name").fill("Storyboard editing fixture");
  await page.getByLabel("Video topic").fill("How daily practice builds skills");
  await page.getByLabel("Target audience").fill("Beginners");
  await page.getByLabel("Target duration (seconds)").fill("15");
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
