import type { Page } from "@playwright/test";
import { expect, test } from "./studio-fixture";

const revisionId = "e2e-revision-1";

async function createDraft(page: Page) {
  await page.goto("/projects/new");
  await page.getByLabel("Project name").fill("Generation lifecycle fixture");
  await page.getByLabel("Video topic").fill("How daily practice builds skills");
  await page.getByLabel("Target audience").fill("Beginners");
  await page.getByLabel("Target duration (seconds)").fill("15");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page).toHaveURL(/\/projects\/e2e-project-1$/);
  const panel = page.getByRole("region", { name: "Creative generation" });
  await expect(
    panel.getByRole("button", { name: "Generate storyboard", exact: true }),
  ).toBeEnabled();
  return panel;
}

test("generation survives stage navigation and reload, then publishes a storyboard", async ({
  page,
  api,
}) => {
  const panel = await createDraft(page);
  await panel
    .getByRole("button", { name: "Generate storyboard", exact: true })
    .click();
  await expect(
    panel.getByRole("status").filter({ hasText: /^Queued$/ }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Cancel generation" }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Generate storyboard", exact: true }),
  ).toHaveCount(0);
  expect(api.generationRequests).toBe(1);
  const jobId = api.revisionSnapshot(revisionId).generation?.id;
  expect(jobId).toBeTruthy();

  api.advanceGeneration(revisionId, "running");
  await expect(
    panel.getByRole("progressbar", { name: "Generation progress" }),
  ).toHaveAttribute("value", "40");
  const stages = page.getByRole("navigation", { name: "Production stages" });
  await stages.getByRole("button", { name: /^preview/i }).click();
  await expect(
    page.getByText(
      "Generate and approve a storyboard before preparing or previewing media.",
    ),
  ).toBeVisible();
  await stages.getByRole("button", { name: /^script/i }).click();
  await expect(
    panel.getByRole("status").filter({ hasText: /^Generating storyboard$/ }),
  ).toBeVisible();

  await page.reload();
  await expect(
    panel.getByRole("progressbar", { name: "Generation progress" }),
  ).toHaveAttribute("value", "40");
  expect(api.revisionSnapshot(revisionId).generation?.id).toBe(jobId);
  expect(api.generationRequests).toBe(1);
  api.advanceGeneration(revisionId, "completed");

  await expect(
    panel.getByRole("heading", { name: "Practice builds skills", exact: true }),
  ).toBeVisible();
  const editor = page.getByRole("region", { name: "Storyboard editor" });
  await expect(editor.getByLabel("Storyboard title")).toHaveValue(
    "Practice builds skills",
  );
  await expect(editor).toContainText("Saved version 2");
  await expect(
    panel.getByRole("progressbar", { name: "Generation progress" }),
  ).toHaveAttribute("value", "100");
  await page.reload();
  await expect(editor.getByLabel("Storyboard title")).toHaveValue(
    "Practice builds skills",
  );
  expect(api.revisionSnapshot(revisionId).editVersion).toBe(2);
  expect(api.generationRequests).toBe(1);
});

test("failed generation is recoverable with one explicit new submission", async ({
  page,
  api,
}) => {
  const panel = await createDraft(page);
  await panel
    .getByRole("button", { name: "Generate storyboard", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Cancel generation" }),
  ).toBeEnabled();
  api.advanceGeneration(revisionId, "running");
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "40");
  api.advanceGeneration(revisionId, "failed");
  await expect(panel.getByRole("alert")).toContainText("PERMANENT_FAILURE");
  const retry = panel.getByRole("button", { name: "Retry generation" });
  await expect(retry).toBeEnabled();
  expect(api.revisionSnapshot(revisionId).revision.storyboard).toBeUndefined();
  expect(api.revisionSnapshot(revisionId).editVersion).toBe(1);

  await page.reload();
  await expect(panel.getByRole("alert")).toContainText("PERMANENT_FAILURE");
  await expect(retry).toBeEnabled();
  expect(api.generationRequests).toBe(1);
  await retry.click();
  await expect(
    panel.getByRole("button", { name: "Cancel generation" }),
  ).toBeEnabled();
  expect(api.generationRequests).toBe(2);
  const jobs = api.generationHistory();
  expect(jobs.map((job) => job.stage.status)).toEqual(["failed", "queued"]);
  expect(jobs[0]!.stage.id).not.toBe(jobs[1]!.stage.id);
  api.advanceGeneration(revisionId, "running");
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "40");
  api.advanceGeneration(revisionId, "completed");
  await expect(
    page.getByRole("region", { name: "Storyboard editor" }),
  ).toBeVisible();
  expect(api.generationHistory().map((job) => job.stage.status)).toEqual([
    "failed",
    "completed",
  ]);
  expect(api.revisionSnapshot(revisionId).editVersion).toBe(2);
});

test("queued cancellation preserves an empty draft and enables retry", async ({
  page,
  api,
}) => {
  const panel = await createDraft(page);
  await panel
    .getByRole("button", { name: "Generate storyboard", exact: true })
    .click();
  await panel.getByRole("button", { name: "Cancel generation" }).click();
  await expect(
    panel.getByRole("button", { name: "Retry generation" }),
  ).toBeEnabled();
  expect(api.cancellationRequests).toBe(1);
  expect(api.generationHistory().map((job) => job.stage.status)).toEqual([
    "cancelled",
  ]);
  expect(api.revisionSnapshot(revisionId).revision.storyboard).toBeUndefined();
  await page.reload();
  await expect(
    panel.getByRole("button", { name: "Retry generation" }),
  ).toBeEnabled();
  expect(api.generationRequests).toBe(1);
});

test("running cancellation blocks retry until worker acknowledgement", async ({
  page,
  api,
}) => {
  const panel = await createDraft(page);
  await panel
    .getByRole("button", { name: "Generate storyboard", exact: true })
    .click();
  const cancel = panel.getByRole("button", { name: "Cancel generation" });
  const retry = panel.getByRole("button", { name: "Retry generation" });
  await expect(cancel).toBeEnabled();
  api.advanceGeneration(revisionId, "running");
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "40");
  await cancel.click();
  await expect(
    panel.getByText(
      "Cancellation is pending. The job remains active until acknowledged.",
    ),
  ).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(cancel).toHaveCount(0);
  expect(api.cancellationRequests).toBe(1);
  expect(api.revisionSnapshot(revisionId).generation?.status).toBe("running");

  await page.reload();
  await expect(
    panel.getByText(
      "Cancellation is pending. The job remains active until acknowledged.",
    ),
  ).toBeVisible();
  await expect(retry).toHaveCount(0);
  api.advanceGeneration(revisionId, "cancelled");
  await expect(retry).toBeEnabled();
  expect(api.revisionSnapshot(revisionId).generation?.status).toBe("cancelled");
  expect(api.revisionSnapshot(revisionId).revision.storyboard).toBeUndefined();
  expect(api.generationRequests).toBe(1);
});
