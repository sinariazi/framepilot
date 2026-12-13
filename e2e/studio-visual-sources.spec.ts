import { expect, test } from "./studio-fixture";
import { revisionId } from "./studio-workflow";

for (const automatic of [false, true]) {
  test(
    "visual sources persist in " +
      (automatic ? "automatic" : "detailed") +
      " project creation",
    async ({ page, api }, testInfo) => {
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
      await page.screenshot({
        path: testInfo.outputPath("visual-sources-manual.png"),
      });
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
      if (!automatic) {
        const generation = page.getByRole("region", {
          name: "Creative generation",
        });
        await generation
          .getByRole("button", { name: "Generate storyboard", exact: true })
          .click();
        await expect(
          generation.getByRole("button", { name: "Cancel generation" }),
        ).toBeEnabled();
        expect(
          api.revisionSnapshot(revisionId).revision.brief.visualSources,
        ).toEqual(["illustrated-storytelling"]);
      }
    },
  );
}

// Reuse the same browser fixture and shared creation form. These cases
// exercise actual DOM controls, POST payload, saved brief and reload.
const automaticTopics = [
  {
    topic: "How a circuit breaker prevents cascading failures",
    sources: ["technical-artwork"],
    technical: true,
  },
  {
    topic: "Why procrastination increases anxiety",
    sources: [
      "illustrated-storytelling",
      "characters",
      "diagrams",
      "typography",
    ],
    technical: false,
  },
  {
    topic: "How urban gardens help pollinators",
    sources: [
      "technical-artwork",
      "illustrated-storytelling",
      "characters",
      "diagrams",
      "typography",
    ],
    technical: false,
  },
] as const;

for (const automatic of [false, true]) {
  for (const example of automaticTopics) {
    test(
      (automatic ? "fast" : "detailed") +
        " AI source selection: " +
        example.topic,
      async ({ page, api }, testInfo) => {
        await page.goto("/projects/new");
        await page
          .getByLabel("Project name")
          .fill("Topic-aware source fixture");
        await page.getByLabel("Video topic").fill(example.topic);
        await page.getByLabel("Target audience").fill("Beginners");
        await page.getByLabel("Target duration (seconds)").fill("60");
        if (automatic)
          await page
            .getByRole("checkbox", {
              name: "Create a private video automatically (local AI)",
            })
            .check();

        const chooseAI = page.getByRole("radio", {
          name: "Let AI choose appropriate visuals",
        });
        const chooseManual = page.getByRole("radio", {
          name: "Choose visual sources manually",
        });
        await expect(chooseAI).toBeChecked();
        await expect(chooseManual).toBeEnabled();
        await expect(page.getByText(/^AI will choose from:/)).toBeVisible();
        await page.screenshot({
          path: testInfo.outputPath("visual-sources-auto.png"),
        });

        // Switching to manual does not make inappropriate technical substitutes
        // selectable. Returning to AI selection restores the recommendation.
        await chooseManual.check();
        const artwork = page.getByRole("checkbox", {
          name: "Standard technical artwork",
          exact: true,
        });
        const whiteboard = page.getByRole("checkbox", {
          name: "Whiteboard and comparisons",
          exact: true,
        });
        if (example.technical) {
          await expect(artwork).toBeChecked();
          await expect(artwork).toBeDisabled();
          await expect(whiteboard).not.toBeChecked();
          await expect(whiteboard).toBeDisabled();
          await expect(
            page.getByText(
              /Standard technical artwork is mandatory for this technical video/,
            ),
          ).toBeVisible();
        } else {
          await expect(artwork).toBeEnabled();
          await expect(whiteboard).toBeEnabled();
        }
        await page.screenshot({
          path: testInfo.outputPath("visual-sources-manual.png"),
        });
        await chooseAI.check();
        await expect(chooseAI).toBeChecked();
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
        expect(posted.brief.visualSources).toEqual([...example.sources]);
        expect(posted.automaticPrivateExport ?? false).toBe(automatic);
        await expect(page).toHaveURL(/\/projects\/e2e-project-1$/);
        expect(
          api.revisionSnapshot(revisionId).revision.brief.visualSources,
        ).toEqual([...example.sources]);
        await page.reload();
        expect(
          api.revisionSnapshot(revisionId).revision.brief.visualSources,
        ).toEqual([...example.sources]);
      },
    );
  }
}
