import { expect, test } from "./studio-fixture";
import { revisionId } from "./studio-workflow";

for (const automatic of [false, true]) {
  test(
    "visual sources persist in " +
      (automatic ? "automatic" : "detailed") +
      " project creation",
    async ({ page, api }) => {
      await page.goto("/projects/new");
      await page.getByLabel("Project name").fill("Visual source fixture");
      await page
        .getByLabel("Video topic")
        .fill("How a person responds to uncertainty");
      await page.getByLabel("Target audience").fill("Beginners");
      await page.getByLabel("Target duration (seconds)").fill("60");
      await expect(
        page.getByRole("radio", { name: "Let AI choose appropriate visuals" }),
      ).toBeChecked();
      await page
        .getByRole("radio", { name: "Choose visual sources manually" })
        .check();
      const available = [
        "Standard technical artwork",
        "Characters and everyday objects",
        "Illustrated storytelling",
        "Programmatic diagrams",
        "Charts and graphs",
        "Whiteboard and comparisons",
        "Typography and takeaways",
      ];
      for (const name of available)
        await expect(
          page.getByRole("checkbox", { name, exact: true }),
        ).toBeChecked();
      for (const name of available.filter(
        (name) => name !== "Illustrated storytelling",
      ))
        await page.getByRole("checkbox", { name, exact: true }).uncheck();
      await expect(
        page.getByRole("checkbox", { name: /AI-generated illustrations/ }),
      ).toBeDisabled();
      if (automatic)
        await page
          .getByRole("checkbox", {
            name: "Create a private video automatically (local AI)",
          })
          .check();
      await expect(
        page.getByRole("checkbox", {
          name: "Illustrated storytelling",
          exact: true,
        }),
      ).toBeChecked();
      const request = page.waitForRequest(
        (req) =>
          req.method() === "POST" &&
          new URL(req.url()).pathname === "/api/v1/projects",
      );
      await page
        .getByRole("button", {
          name: automatic ? "Create video" : "Create project",
          exact: true,
        })
        .click();
      const posted = (await request).postDataJSON();
      expect(posted.brief.visualSources).toEqual(["illustrated-storytelling"]);
      expect(posted.automaticPrivateExport ?? false).toBe(automatic);
      await expect(page).toHaveURL(/\/projects\/e2e-project-1$/);
      expect(
        api.revisionSnapshot(revisionId).revision.brief.visualSources,
      ).toEqual(["illustrated-storytelling"]);
      await page.reload();
      expect(
        api.revisionSnapshot(revisionId).revision.brief.visualSources,
      ).toEqual(["illustrated-storytelling"]);
    },
  );
}
