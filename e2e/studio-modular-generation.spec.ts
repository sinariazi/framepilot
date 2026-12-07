import { expect, test } from "./studio-fixture";

const enabled = process.env.FRAMEPILOT_E2E_MODULAR === "1";

test("modular documentary capability and explicit hosted consent", async ({
  page,
  api,
}) => {
  await page.goto("/projects/new");
  await page.getByLabel("Project name").fill("Modular documentary fixture");
  await page.getByLabel("Video topic").fill("How HTTP requests work");
  await page.getByLabel("Target audience").fill("Beginners");
  await page.getByLabel("Target duration (seconds)").fill("900");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page).toHaveURL(/\/projects\/e2e-project-1$/);

  const panel = page.getByRole("region", { name: "Creative generation" });
  const provider = panel.getByLabel("Generation provider", { exact: true });
  const pacing = panel.getByRole("checkbox", {
    name: /Use measured documentary pacing/,
  });
  const micro = panel.getByRole("checkbox", {
    name: /Use recoverable micro documentary engine/,
  });
  const modular = panel.getByRole("checkbox", {
    name: /Use modular documentary engine/,
  });
  const recovery = panel.getByRole("checkbox", {
    name: /Allow up to three total attempts/,
  });
  const consent = panel.getByRole("checkbox", {
    name: /I verified current prices/,
  });
  const generate = panel.getByRole("button", {
    name: "Generate storyboard",
    exact: true,
  });

  await expect(provider).toHaveValue("ollama");
  await expect(modular).toHaveCount(0);
  await pacing.check();
  await expect(modular).toHaveCount(0);
  await provider.selectOption("vercel-ai-gateway");
  await expect(generate).toBeDisabled();

  if (!enabled) {
    await expect(modular).toHaveCount(0);
    expect(api.generationRequests).toBe(0);
    return;
  }

  await expect(modular).toBeVisible();
  await micro.check();
  await recovery.check();
  await consent.check();
  await expect(generate).toBeEnabled();

  await modular.check();
  await expect(micro).not.toBeChecked();
  await expect(recovery).toHaveCount(0);
  await expect(consent).not.toBeChecked();
  await expect(generate).toBeDisabled();

  await consent.check();
  await micro.check();
  await expect(modular).not.toBeChecked();
  await expect(consent).not.toBeChecked();

  await modular.check();
  await consent.check();
  await pacing.uncheck();
  await expect(modular).toHaveCount(0);
  await expect(consent).not.toBeChecked();
  await pacing.check();
  await expect(modular).not.toBeChecked();

  await modular.check();
  await consent.check();
  await provider.selectOption("ollama");
  await expect(modular).toHaveCount(0);
  await provider.selectOption("vercel-ai-gateway");
  await expect(modular).not.toBeChecked();
  await expect(consent).not.toBeChecked();

  await modular.check();
  await consent.check();
  await panel
    .getByLabel("Maximum estimated reservation (USD, up to 1)")
    .fill("0.70");
  await expect(consent).not.toBeChecked();
  await expect(generate).toBeDisabled();
  await consent.check();
  await generate.click();

  await expect(panel.getByText("Attempt 0/1", { exact: true })).toBeVisible();
  await expect(
    panel.getByText(/Submitted engine:.*Modular documentary/),
  ).toBeVisible();
  expect(api.generationRequests).toBe(1);
  expect(api.generationSubmissions[0]).toMatchObject({
    kind: "generate-storyboard",
    pacingProfileId: "kokoro-af-sarah-en-us-1.0-fp059-v1",
    generationSelection: {
      provider: "vercel-ai-gateway",
      documentaryEngine: "modular-documentary-v1",
      authorized: true,
      budgetNanoUsd: 700_000_000,
    },
  });
  expect(api.generationSubmissions[0]?.generationSelection).not.toHaveProperty(
    "recoverSettledAttempts",
  );
  await page.reload();
  await expect(
    panel.getByText(/Submitted engine:.*Modular documentary/),
  ).toBeVisible();
  expect(api.generationRequests).toBe(1);
  await panel.getByRole("button", { name: "Cancel generation" }).click();
  await expect(
    panel.getByRole("button", { name: "Retry generation" }),
  ).toBeEnabled();
  expect(api.cancellationRequests).toBe(1);
  expect(
    api.revisionSnapshot("e2e-revision-1").revision.storyboard,
  ).toBeUndefined();
  expect(api.generationRequests).toBe(1);
});
