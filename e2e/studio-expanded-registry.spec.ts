import { expect, test } from "./studio-fixture";
import { generatedDraft, revisionId } from "./studio-workflow";
import type { SceneType } from "../packages/schemas/src/index";

for (const orientation of ["landscape", "portrait"] as const) {
  test(
    "expanded registry editor and frozen " + orientation + " preview",
    async ({ page, api }, testInfo) => {
      test.setTimeout(180_000);
      api.illustrationEditsEnabled = true;
      const asset = api.registerIllustrationFixture();
      const editor = await generatedDraft(page, api, orientation);
      const select = (label: RegExp) =>
        editor.locator("label").filter({ hasText: label }).locator("select");
      const duration = editor.getByLabel("Estimated seconds");
      const narration = editor
        .locator("label")
        .filter({ hasText: /^Narration/ })
        .locator("textarea");
      const change = async (type: SceneType) => {
        page.once("dialog", (dialog) => dialog.accept());
        await select(/^Visual type/).selectOption(type);
      };
      await editor.getByRole("button", { name: /^1\. typography/ }).click();
      await duration.fill("2");
      await editor.getByRole("button", { name: /^2\. typography/ }).click();
      await change("comparison");
      await duration.fill("2");
      await editor
        .getByLabel("Comparison title", { exact: true })
        .fill("Compare structures");
      await select(/^Side 2 symbol/).selectOption("cycle");

      async function add(type: SceneType, spoken: string) {
        await editor
          .getByRole("button", { name: "Add scene", exact: true })
          .click();
        await duration.fill("2");
        await narration.fill(spoken);
        await change(type);
      }
      await add("whiteboard", "Observe and act.");
      await editor
        .getByLabel("Whiteboard title", { exact: true })
        .fill("Observe and act");
      await editor
        .getByRole("button", { name: "Add step", exact: true })
        .click();
      await editor.getByLabel("Step 4 label", { exact: true }).fill("Verify");
      await select(/^Step 4 symbol/).selectOption("check");
      await add("quote", "A small step can help.");
      await select(/^Composition/).selectOption("quotation");
      await expect(
        editor.getByRole("button", { name: "Save changes" }),
      ).toBeDisabled();
      await editor
        .getByLabel("Attribution (required)", { exact: true })
        .fill("Original test fixture");
      await editor
        .getByLabel("Source (required)", { exact: true })
        .fill("Synthetic test text");
      await expect(
        editor.getByRole("button", { name: "Save changes" }),
      ).toBeEnabled();
      await select(/^Composition/).selectOption("takeaway");
      await expect(
        editor.getByLabel("Attribution (required)", { exact: true }),
      ).toHaveCount(0);
      await editor
        .getByLabel("Takeaway", { exact: true })
        .fill("Start with a small step.");
      for (const action of [
        "walking-cycle",
        "celebrating",
        "waving",
        "presenting",
      ] as const) {
        await add("stick-figure", "An example of " + action + ".");
        await select(/^Character action/).selectOption(action);
        await expect(select(/^Pose/)).toHaveValue(
          action === "walking-cycle" ? "walking" : "standing",
        );
        await expect(select(/^Animation/)).toHaveValue("idle");
      }
      await editor
        .getByRole("checkbox", { name: "Presentation board", exact: true })
        .check();
      await editor
        .getByLabel("Board title", { exact: true })
        .fill("Review the result");
      await editor.getByRole("button", { name: "Save changes" }).click();
      await expect(
        editor.getByRole("status").filter({ hasText: /^Saved version 3\.$/ }),
      ).toBeVisible();
      const board = api.revisionSnapshot(revisionId).revision.storyboard!;
      expect(board.scenes.map((s) => s.type)).toEqual([
        "typography",
        "comparison",
        "whiteboard",
        "quote",
        "stick-figure",
        "stick-figure",
        "stick-figure",
        "stick-figure",
      ]);
      expect(board.scenes.map((s) => s.estimatedDurationSec)).toEqual(
        Array(8).fill(2),
      );
      expect(board.scenes[1]?.props).toMatchObject({
        title: "Compare structures",
        right: { symbol: "cycle" },
      });
      expect(board.scenes[2]?.props).toMatchObject({
        steps: [
          { label: "Observe the situation", symbol: "observe" },
          { label: "Find an idea", symbol: "idea" },
          { label: "Take action", symbol: "action" },
          { label: "Verify", symbol: "check" },
        ],
      });
      expect(board.scenes[3]?.props).toEqual({
        mode: "takeaway",
        text: "Start with a small step.",
        animation: "reveal",
      });
      for (const [index, action] of [
        "walking-cycle",
        "celebrating",
        "waving",
        "presenting",
      ].entries()) {
        expect(board.scenes[index + 4]?.props).toMatchObject({ action });
      }
      expect(board.scenes[7]?.props).toMatchObject({
        presentation: { title: "Review the result", points: ["First point"] },
      });
      await page.reload();
      await expect(editor).toContainText("Saved version 3");
      expect(api.revisionSnapshot(revisionId).revision.storyboard).toEqual(
        board,
      );
      await editor
        .getByRole("checkbox", {
          name: /I have reviewed this saved storyboard/,
        })
        .check();
      page.once("dialog", (dialog) => dialog.accept());
      await editor
        .getByRole("button", { name: /^Approve saved version/ })
        .click();
      const media = page.getByRole("region", { name: "Media preparation" });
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
      const original = api.manifestSnapshot(
        api.revisionSnapshot(revisionId).manifestId!,
      );
      expect(original.scenes.map((e) => e.scene)).toEqual(board.scenes);
      expect(original.durationInFrames).toBe(480);
      const inspect = media
        .locator("label")
        .filter({ hasText: /^Inspect prepared scene/ })
        .locator("select");
      await inspect.selectOption(original.scenes[0]!.scene.id);
      async function publish(
        motion: "push-in" | "pan-left" | "static",
        buttonName: string,
      ) {
        await media
          .getByLabel("Registered illustration asset ID")
          .fill(asset.id);
        await media
          .getByRole("button", { name: "Inspect illustration" })
          .click();
        await media
          .locator("label")
          .filter({ hasText: /^Camera movement/ })
          .locator("select")
          .selectOption(motion);
        const button = media.getByRole("button", {
          name: buttonName,
          exact: true,
        });
        await expect(button).toBeEnabled();
        const prior = api.revisionSnapshot(revisionId).manifestId;
        page.once("dialog", (dialog) => dialog.accept());
        await button.click();
        await expect
          .poll(() => api.revisionSnapshot(revisionId).manifestId)
          .not.toBe(prior);
        await expect(
          media.getByRole("button", { name: "Remove illustration" }),
        ).toBeEnabled();
        return api.manifestSnapshot(
          api.revisionSnapshot(revisionId).manifestId!,
        );
      }
      const pushed = await publish("push-in", "Attach illustration");
      expect(pushed.scenes[0]?.illustration).toEqual({
        assetId: asset.id,
        fit: "contain",
        motion: "push-in",
      });
      const stages = page.getByRole("navigation", {
        name: "Production stages",
      });
      await stages.getByRole("button", { name: /^preview/i }).click();
      const preview = page.getByRole("region", { name: "Video preview" });
      const stage = preview.locator(".video-preview-stage");
      const position = preview.getByRole("slider", {
        name: "Timeline position",
        exact: true,
      });
      await expect(stage).toHaveAttribute("data-orientation", orientation);
      await position.fill("0");
      await expect(position).toHaveValue("0");
      const image = stage.getByRole("img", {
        name: "AI-generated illustration",
      });
      await expect(image).toBeVisible();
      await expect
        .poll(() =>
          image.evaluate((node) => (node as HTMLImageElement).naturalWidth),
        )
        .toBe(256);
      const startTransform = await image.evaluate(
        (node) => (node as HTMLElement).style.transform,
      );
      expect(startTransform).toContain("scale(1)");
      await position.fill("59");
      await expect(position).toHaveValue("59");
      await expect
        .poll(() =>
          image.evaluate((node) => (node as HTMLElement).style.transform),
        )
        .toContain("scale(1.18)");
      await stage.screenshot({ path: testInfo.outputPath("camera.png") });
      const names = [
        "Compare structures",
        "Observe and act",
        "Start with a small step.",
        "walking-cycle: person",
        "celebrating: person",
        "waving: person",
        "Review the result",
      ];
      for (const [index, name] of names.entries()) {
        const entry = pushed.scenes[index + 1]!;
        const end = entry.startFrame + entry.durationInFrames - 1;
        await position.fill(String(end));
        await expect(position).toHaveValue(String(end));
        if (index >= 3 && index <= 5)
          await expect(
            stage.getByRole("img", { name, exact: true }),
          ).toBeVisible();
        else await expect(stage.getByText(name, { exact: true })).toBeVisible();
        await expect(image).not.toBeVisible();
        await expect(preview.getByRole("alert")).toHaveCount(0);
        await stage.screenshot({
          path: testInfo.outputPath("scene-" + (index + 2) + ".png"),
        });
      }
      await preview.getByRole("button", { name: "Close preview" }).click();
      await preview.getByRole("button", { name: "Open video preview" }).click();
      await expect(position).toHaveValue("479");
      await position.fill("0");
      await stages.getByRole("button", { name: /^media/i }).click();
      await inspect.selectOption(original.scenes[0]!.scene.id);
      const panned = await publish("pan-left", "Update camera movement");
      expect(panned.scenes[0]?.illustration?.motion).toBe("pan-left");
      const still = await publish("static", "Update camera movement");
      expect(still.scenes[0]?.illustration).toEqual({
        assetId: asset.id,
        fit: "contain",
      });
      for (const manifest of [pushed, panned, still]) {
        expect(manifest.scenes.slice(1)).toEqual(original.scenes.slice(1));
        expect(manifest.scenes[0]?.audioAssetId).toBe(
          original.scenes[0]?.audioAssetId,
        );
        expect(manifest.scenes[0]?.captions).toEqual(
          original.scenes[0]?.captions,
        );
        expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
      }
      expect(api.manifestSnapshot(original.id)).toEqual(original);
      expect(api.illustrationEdits).toHaveLength(3);
      await page.reload();
      await stages.getByRole("button", { name: /^preview/i }).click();
      await position.fill("0");
      await expect(image).toBeVisible();
      await expect
        .poll(() =>
          image.evaluate((node) => (node as HTMLElement).style.transform),
        )
        .toBe("");
      expect(api.revisionSnapshot(revisionId).manifestId).toBe(still.id);
      expect(api.renderRequests).toHaveLength(0);
    },
  );
}
