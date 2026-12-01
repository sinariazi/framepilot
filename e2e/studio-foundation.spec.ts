import { expect, test } from "./studio-fixture";

test("empty project library loads without a live service", async ({ page }) => {
  await page.goto("/projects");
  await expect(
    page.getByRole("heading", { name: "Project library" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No projects yet" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Create a project" }),
  ).toBeVisible();
});

test("project library recovers from a read failure", async ({ page, api }) => {
  api.setProjectListUnavailable(true);
  await page.goto("/projects");
  const library = page.getByRole("region", { name: "Project library" });
  const alert = library.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("Fixture project list unavailable.");
  await expect(
    library.getByRole("heading", { name: "No projects yet" }),
  ).toHaveCount(0);
  api.setProjectListUnavailable(false);
  await library.getByRole("button", { name: "Try again" }).click();
  await expect(
    library.getByRole("heading", { name: "No projects yet" }),
  ).toBeVisible();
  await expect(alert).toHaveCount(0);
});

for (const orientation of ["landscape", "portrait"] as const) {
  test(
    "creates and reloads a " + orientation + " draft",
    async ({ page, api }) => {
      const title = "Browser fixture " + orientation;
      await page.goto("/projects/new");
      await page.getByLabel("Project name").fill(title);
      await page
        .getByLabel("Video topic")
        .fill("How daily practice builds skills");
      await page.getByLabel("Target audience").fill("Beginners");
      await page.getByLabel("Target duration (seconds)").fill("15");
      await page.getByLabel("Aspect ratio").selectOption(orientation);
      await page
        .getByRole("button", { name: "Create project", exact: true })
        .click();

      await expect(page).toHaveURL(/\/projects\/e2e-project-1$/);
      await expect(
        page.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
      const stages = page.getByRole("navigation", {
        name: "Production stages",
      });
      await expect(
        stages.getByRole("button", { name: /^script/i }),
      ).toHaveAttribute("aria-current", "step");
      await expect(
        page.getByRole("button", { name: "Generate storyboard" }),
      ).toBeEnabled();
      expect(api.created).toHaveLength(1);
      expect(api.created[0]!.brief.format).toEqual(
        orientation === "portrait"
          ? { width: 1080, height: 1920, fps: 30 }
          : { width: 1920, height: 1080, fps: 30 },
      );
      expect(api.created[0]!.brief.targetDurationSec).toBe(15);

      await page.reload();
      await expect(
        page.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Generate storyboard" }),
      ).toBeEnabled();
      expect(api.created).toHaveLength(1);

      await page.goto("/projects");
      await expect(
        page.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
    },
  );
}
