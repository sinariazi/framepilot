import type { Locator } from "@playwright/test";
import { expect, test, type StudioFixture } from "./studio-fixture";
import { generatedDraft, revisionId } from "./studio-workflow";

function proposalPanel(editor: Locator) {
  return editor.getByRole("region", { name: "AI scene proposals" });
}

async function requestProposal(editor: Locator, api: StudioFixture) {
  const panel = proposalPanel(editor);
  await panel
    .getByText("No regeneration requests for this revision.", { exact: true })
    .waitFor();
  await panel
    .locator("label")
    .filter({ hasText: /^Instructions for / })
    .locator("textarea")
    .fill("Make the narration concise and use a clearer headline.");
  await panel.getByRole("button", { name: "Generate replacement" }).click();
  await expect(
    panel.getByRole("button", { name: "Cancel regeneration" }),
  ).toBeEnabled();
  const entry = api.proposalHistory(revisionId)[0]!;
  expect(entry.job.status).toBe("queued");
  return entry.job.id;
}

async function publishProposal(
  panel: Locator,
  api: StudioFixture,
  jobId: string,
) {
  api.advanceProposal(jobId, "running");
  await expect(
    panel.getByRole("progressbar", { name: "Regeneration progress" }),
  ).toHaveAttribute("value", "40");
  api.advanceProposal(jobId, "completed");
  await expect(
    panel.getByRole("heading", { name: "Proposed replacement" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Accept replacement" }),
  ).toBeEnabled();
}

test("scene proposal survives reload and explicit acceptance changes only the selected scene", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const before = api.revisionSnapshot(revisionId);
  await editor.getByRole("button", { name: /^2\. typography/ }).click();
  const panel = proposalPanel(editor);
  const jobId = await requestProposal(editor, api);
  await publishProposal(panel, api, jobId);
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
  expect(api.proposalHistory(revisionId)[0]!.request.sceneId).toBe("next");
  await page.reload();
  await expect(
    panel.getByRole("heading", { name: "Original scene" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("heading", { name: "Proposed replacement" }),
  ).toBeVisible();
  const pending = api.proposalHistory(revisionId)[0]!.proposal!;
  await expect(
    panel.getByText(pending.original.narration, { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText(pending.proposed.narration, { exact: true }),
  ).toBeVisible();
  const accept = panel.getByRole("button", { name: "Accept replacement" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await accept.click();
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
  page.once("dialog", (dialog) => dialog.accept());
  await accept.click();
  await expect(
    panel.getByText("Accepted in version 3.", { exact: true }),
  ).toBeVisible();
  const saved = api.revisionSnapshot(revisionId);
  expect(saved.editVersion).toBe(3);
  expect(saved.revision.storyboard!.scenes).toEqual([
    before.revision.storyboard!.scenes[0],
    pending.proposed,
  ]);
  expect(api.proposalHistory(revisionId)[0]!.proposal!.decision).toBe(
    "accepted",
  );
  expect(api.storyboardSaves).toHaveLength(0);
  await page.reload();
  await editor.getByRole("button", { name: /^2\. typography/ }).click();
  await expect(
    editor
      .locator("label")
      .filter({ hasText: /^Narration/ })
      .locator("textarea"),
  ).toHaveValue(pending.proposed.narration);
  await expect(editor).toContainText("Saved version 3");
  await expect(
    panel.getByRole("button", { name: "Accept replacement" }),
  ).toHaveCount(0);
});

test("rejecting a proposal preserves saved storyboard and records the decision", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const before = api.revisionSnapshot(revisionId);
  const panel = proposalPanel(editor);
  await publishProposal(panel, api, await requestProposal(editor, api));
  await panel.getByRole("button", { name: "Reject proposal" }).click();
  await expect(
    panel.getByText("Proposal rejected. Storyboard unchanged.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
  expect(api.proposalHistory(revisionId)[0]!.proposal!.decision).toBe(
    "rejected",
  );
  await page.reload();
  await expect(
    panel.getByRole("heading", { name: "Proposed replacement" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Reject proposal" }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Accept replacement" }),
  ).toHaveCount(0);
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
});

test("an intervening saved edit makes a pending proposal stale", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const panel = proposalPanel(editor);
  await publishProposal(panel, api, await requestProposal(editor, api));
  await editor.getByLabel("Storyboard title").fill("Updated after proposal");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editor.getByRole("status").filter({ hasText: /^Saved version 3\.$/ }),
  ).toBeVisible();
  await expect(panel.getByRole("alert")).toContainText(
    "This proposal belongs to an older saved version",
  );
  await expect(
    panel.getByRole("button", { name: "Accept replacement" }),
  ).toBeDisabled();
  const before = api.revisionSnapshot(revisionId);
  await page.reload();
  await expect(
    panel.getByRole("button", { name: "Accept replacement" }),
  ).toBeDisabled();
  await panel.getByRole("button", { name: "Reject proposal" }).click();
  await expect(
    panel.getByText("Proposal rejected. Storyboard unchanged.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
  expect(api.proposalHistory(revisionId)[0]!.proposal!.decision).toBe(
    "rejected",
  );
});

test("approval requires resolved proposals and forking preserves immutable parent", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const panel = proposalPanel(editor);
  const before = api.revisionSnapshot(revisionId);
  const jobId = await requestProposal(editor, api);
  const review = editor.getByRole("checkbox", {
    name: /I have reviewed this saved storyboard/,
  });
  const approve = editor.getByRole("button", {
    name: /^Approve saved version/,
  });
  await review.check();
  await approve.click();
  await expect(
    editor.getByRole("alert").filter({
      hasText: "Cancel or finish active scene regeneration before approval.",
    }),
  ).toBeVisible();
  expect(api.approvalRequests).toHaveLength(0);
  await publishProposal(panel, api, jobId);
  await approve.click();
  await expect(
    editor.getByRole("alert").filter({
      hasText: "Accept or reject current-version proposals before approval.",
    }),
  ).toBeVisible();
  expect(api.approvalRequests).toHaveLength(0);
  await panel.getByRole("button", { name: "Reject proposal" }).click();
  await expect(
    panel.getByText("Proposal rejected. Storyboard unchanged.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(approve).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await approve.click();
  const stages = page.getByRole("navigation", { name: "Production stages" });
  await expect(stages.getByRole("button", { name: /^media/i })).toHaveAttribute(
    "aria-current",
    "step",
  );
  await expect(
    page.getByRole("heading", { name: "Media preparation" }),
  ).toBeVisible();
  expect(api.approvalRequests).toEqual([2]);
  const approved = api.revisionSnapshot(revisionId);
  expect(approved.revision.status).toBe("approved");
  expect(approved.editVersion).toBe(3);
  expect(approved.revision.storyboard).toEqual(before.revision.storyboard);
  await page.reload();
  await stages.getByRole("button", { name: /^script/i }).click();
  await expect(editor).toHaveCount(0);
  await expect(
    page.getByText("Approved narration · read-only", { exact: true }),
  ).toBeVisible();
  const fork = page.getByRole("button", {
    name: "Edit script in new revision",
  });
  page.once("dialog", (dialog) => dialog.accept());
  await fork.click();
  await expect(editor.getByLabel("Storyboard title")).toHaveValue(
    approved.revision.storyboard!.title,
  );
  await expect(editor).toContainText("Saved version 1");
  const childId = "e2e-project-1-revision-2";
  const child = api.revisionSnapshot(childId);
  expect(child.sourceRevisionId).toBe(revisionId);
  expect(child.revision.storyboard).toEqual(approved.revision.storyboard);
  expect(child.revision.status).toBe("draft");
  expect(child.generation).toBeNull();
  expect(child.manifestId).toBeNull();
  expect(api.forkRequests).toBe(1);
  await editor.getByLabel("Storyboard title").fill("Edited child draft");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editor.getByRole("status").filter({ hasText: /^Saved version 2\.$/ }),
  ).toBeVisible();
  expect(api.revisionSnapshot(childId).revision.storyboard!.title).toBe(
    "Edited child draft",
  );
  expect(api.revisionSnapshot(revisionId)).toEqual(approved);
  await page.reload();
  await expect(editor.getByLabel("Storyboard title")).toHaveValue(
    "Edited child draft",
  );
  expect(api.revisionSnapshot(revisionId)).toEqual(approved);
});

test("failed narration correction guidance survives reload without changing the saved draft", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const panel = proposalPanel(editor);
  const before = api.revisionSnapshot(revisionId);
  const jobId = api.seedFailedCorrection(revisionId);
  await panel.getByRole("button", { name: "Refresh proposals" }).click();
  const failure = panel.getByRole("alert").filter({
    hasText: "Narration correction failed (HANDLER_FAILED)",
  });
  await expect(failure).toBeVisible();
  await expect(failure).toContainText(jobId);
  await expect(failure).toContainText("does not identify whether");
  await failure
    .getByText("Diagnose the correction failure", { exact: true })
    .click();
  await expect(failure).toContainText("Rejected narration.rewrite.attempt");
  await expect(failure).toContainText("MODEL_NOT_FOUND");
  await expect(failure).toContainText("edit narration manually");
  await expect(
    panel.getByRole("button", { name: "Accept narration correction" }),
  ).toHaveCount(0);
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
  await page.reload();
  await expect(failure).toBeVisible();
  await expect(failure).toContainText(jobId);
  expect(api.proposalHistory(revisionId)).toHaveLength(1);
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
});

test("editorial comparison flags the same wrong calculation in both proposal versions", async ({
  page,
  api,
}) => {
  const editor = await generatedDraft(page, api);
  const panel = proposalPanel(editor);
  const wrong =
    "An initial deposit of 1000 euros grows to 1500.00 euros after 5 years at 10% annual compound interest, with no further deposits, withdrawals, fees or taxes.";
  await editor
    .locator("label")
    .filter({ hasText: /^Narration/ })
    .locator("textarea")
    .fill(wrong);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toContainText("Saved version 3");
  const before = api.revisionSnapshot(revisionId);
  const jobId = await requestProposal(editor, api);
  api.advanceProposal(jobId, "running");
  await expect(
    panel.getByRole("progressbar", { name: "Regeneration progress" }),
  ).toHaveAttribute("value", "40");
  api.advanceProposal(jobId, "completed", wrong);
  const originalWarning = panel.getByText(
    /^Original: Possible arithmetic inconsistency/,
  );
  const proposedWarning = panel.getByText(
    /^Proposed: Possible arithmetic inconsistency/,
  );
  await expect(originalWarning).toContainText(
    "1610.51 euros, not 1500.00 euros",
  );
  await expect(proposedWarning).toContainText(
    "1610.51 euros, not 1500.00 euros",
  );
  await expect(panel).toContainText("Even unchanged claims may be incorrect");
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
  await page.reload();
  await expect(originalWarning).toBeVisible();
  await expect(proposedWarning).toBeVisible();
  await panel.getByRole("button", { name: "Reject proposal" }).click();
  await expect(
    panel.getByText("Proposal rejected. Storyboard unchanged.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(api.revisionSnapshot(revisionId)).toEqual(before);
  expect(api.proposalHistory(revisionId)[0]!.proposal!.decision).toBe(
    "rejected",
  );
  expect(api.storyboardSaves).toHaveLength(1);
});
