import { expect, test } from "./studio-fixture";
import { generatedDraft, revisionId } from "./studio-workflow";

for (const orientation of ["landscape", "portrait"] as const) {
  test(
    "live branded preview preserves the frozen " + orientation + " clock",
    async ({ page, api }, info) => {
      test.setTimeout(90_000);

      await page.goto("/brand-presets");

      const editor = page.getByRole("region", {
        name: "Brand preset editor",
      });

      await editor
        .getByLabel("Preset ID", { exact: true })
        .fill("preview-test");

      await editor
        .getByLabel("Preset name", { exact: true })
        .fill("Preview test");

      await editor.getByLabel("Enable intro", { exact: true }).check();
      await editor
        .getByLabel("intro headline", { exact: true })
        .fill("Preview intro");

      await editor.getByLabel("Enable outro", { exact: true }).check();
      await editor
        .getByLabel("outro headline", { exact: true })
        .fill("Preview outro");

      await editor
        .getByRole("button", {
          name: "Create preset",
          exact: true,
        })
        .click();

      await expect(editor.getByRole("status")).toContainText("version 1.");

      const storyboard = await generatedDraft(page, api, orientation);

      const binding = page.getByRole("region", {
        name: "Revision brand preset",
      });

      await binding
        .getByRole("combobox", {
          name: /^Saved preset/,
        })
        .selectOption("preview-test");

      await binding
        .getByRole("combobox", {
          name: /^Exact preset version/,
        })
        .selectOption("1");

      page.once("dialog", (dialog) => dialog.accept());

      await binding
        .getByRole("button", {
          name: "Apply selected version",
        })
        .click();

      await expect(storyboard).toContainText("Saved version 3");

      await storyboard
        .getByRole("checkbox", {
          name: /I have reviewed this saved storyboard/,
        })
        .check();

      page.once("dialog", (dialog) => dialog.accept());

      await storyboard
        .getByRole("button", {
          name: "Approve saved version 3",
        })
        .click();

      const stages = page.getByRole("navigation", {
        name: "Production stages",
      });

      await stages.getByRole("button", { name: /^media/i }).click();

      const production = page.getByRole("region", {
        name: "Branded production",
      });

      const prepare = production.getByRole("button", {
        name: "Prepare branded narration and captions",
      });

      await expect(prepare).toBeEnabled();
      await prepare.click();

      await expect(
        production.getByRole("button", {
          name: "Cancel branded preparation",
        }),
      ).toBeEnabled();

      const progress = production.getByRole("progressbar", {
        name: "Job progress",
      });

      await expect(progress).toBeVisible();

      await expect
        .poll(() =>
          progress.evaluate((element) => {
            const parent = element.parentElement!;
            const style = getComputedStyle(parent);

            const available =
              parent.clientWidth -
              parseFloat(style.paddingLeft) -
              parseFloat(style.paddingRight);

            return Math.abs(element.getBoundingClientRect().width - available);
          }),
        )
        .toBeLessThan(2);

      api.advanceBrandMedia(revisionId);

      await production
        .getByRole("button", {
          name: "Review prepared brand plan",
        })
        .click();

      const preview = page.getByRole("region", {
        name: "Live branded composition preview",
      });

      const position = preview.getByRole("slider", {
        name: "Branded timeline position",
      });

      const mode = preview.getByLabel("Preview caption delivery");

      const player = preview.locator(".video-preview-stage");

      const audioResponses: number[] = [];

      page.on("response", (response) => {
        if (
          response.url().includes("/api/v1/assets/") &&
          response.url().endsWith("/content")
        ) {
          audioResponses.push(response.status());
        }
      });

      await expect(position).toHaveCount(0);

      await preview
        .getByRole("button", {
          name: "Open branded preview",
        })
        .click();

      await expect(player).toHaveAttribute("data-orientation", orientation);

      const stageBar = page.locator(".workspace-stage-bar");

      await expect(page.locator(".project-workspace")).toHaveAttribute(
        "data-workspace-stage",
        "preview",
      );

      await expect(stageBar).toHaveCSS("position", "static");

      await player.scrollIntoViewIfNeeded();

      await expect
        .poll(() =>
          player.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const navigation = document
              .querySelector(".workspace-stage-bar")!
              .getBoundingClientRect();

            return (
              navigation.bottom <= rect.top || navigation.top >= rect.bottom
            );
          }),
        )
        .toBe(true);

      await expect(position).toHaveValue("0");
      await expect(position).toHaveAttribute("max", "569");

      await expect(
        player.getByText("Preview intro", {
          exact: true,
        }),
      ).toBeVisible();

      await player.screenshot({
        path: info.outputPath("FP038-4e1-" + orientation + "-intro.png"),
      });

      await preview
        .getByRole("button", {
          name: "Seek to scene 1",
          exact: true,
        })
        .click();

      await expect(position).toHaveValue("60");

      await preview
        .getByRole("button", {
          name: "Play branded preview",
          exact: true,
        })
        .click();

      await expect(
        player.getByText("Fixture caption 1", {
          exact: true,
        }),
      ).toBeVisible({ timeout: 15_000 });

      await preview
        .getByRole("button", {
          name: "Pause branded preview",
          exact: true,
        })
        .click();

      await expect(
        preview.getByRole("button", {
          name: "Play branded preview",
          exact: true,
        }),
      ).toBeVisible();

      await expect
        .poll(() =>
          audioResponses.some((status) => status === 200 || status === 206),
        )
        .toBe(true);

      const bookmark = await position.inputValue();

      expect(Number(bookmark)).toBeGreaterThan(60);

      await player.screenshot({
        path: info.outputPath("FP038-4e1-" + orientation + "-caption.png"),
      });

      await mode.selectOption("sidecar");

      await expect(position).toHaveValue(bookmark);

      await expect(
        player.getByText("Fixture caption 1", {
          exact: true,
        }),
      ).toHaveCount(0);

      await mode.selectOption("burned-in");

      await expect(position).toHaveValue(bookmark);

      await expect(
        player.getByText("Fixture caption 1", {
          exact: true,
        }),
      ).toBeVisible();

      await preview
        .getByRole("button", {
          name: "Close branded preview",
        })
        .click();

      await expect(position).toHaveCount(0);

      await preview
        .getByRole("button", {
          name: "Open branded preview",
        })
        .click();

      await expect(position).toHaveValue(bookmark);

      await expect(
        preview.getByRole("button", {
          name: "Play branded preview",
          exact: true,
        }),
      ).toBeVisible();

      await stages.getByRole("button", { name: /^media/i }).click();

      await expect(preview).toHaveCount(0);

      await stages.getByRole("button", { name: /^preview/i }).click();

      await expect(position).toHaveValue(bookmark);

      await preview
        .getByRole("button", {
          name: "Seek to scene 2",
          exact: true,
        })
        .click();

      await expect(position).toHaveValue("285");

      await preview
        .getByRole("button", {
          name: "+1 frame",
          exact: true,
        })
        .click();

      await expect(position).toHaveValue("286");

      await preview
        .getByRole("button", {
          name: "Seek to outro",
          exact: true,
        })
        .click();

      await expect(position).toHaveValue("510");

      await expect(
        player.getByText("Preview outro", {
          exact: true,
        }),
      ).toBeVisible();

      await position.press("End");
      await expect(position).toHaveValue("569");

      await mode.selectOption("sidecar");

      await production
        .getByRole("button", {
          name: "Open branded export",
        })
        .click();

      await expect(preview).toHaveCount(0);

      await expect(
        production.getByRole("heading", {
          name: "Render branded video",
          exact: true,
        }),
      ).toBeVisible();

      const exportCaptionMode = production.getByRole("combobox", {
        name: "Caption delivery",
        exact: true,
      });

      await expect(exportCaptionMode).toBeVisible();
      await expect(exportCaptionMode).toBeEnabled();
      await expect(exportCaptionMode).toHaveValue("sidecar");

      await expect(stageBar).toHaveCSS("position", "static");

      await expect(page.locator(".project-workspace")).toHaveAttribute(
        "data-workspace-stage",
        "export",
      );

      expect(api.brandMediaRequests).toHaveLength(1);
      expect(api.brandRenderRequests).toHaveLength(0);

      await expect(production.getByRole("alert")).toHaveCount(0);
    },
  );
}
