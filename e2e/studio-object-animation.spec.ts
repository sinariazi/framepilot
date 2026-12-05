import { expect, test } from "./studio-fixture";
import { generatedDraft, revisionId } from "./studio-workflow";

for (const orientation of ["landscape", "portrait"] as const) {
  test(
    "object animation draft and live " + orientation + " preview",
    async ({ page, api }, testInfo) => {
      test.setTimeout(180_000);
      page.setDefaultTimeout(30_000);
      const editor = await generatedDraft(page, api, orientation);
      const original = api.revisionSnapshot(revisionId).revision.storyboard!;
      const button = (name: string) =>
        editor.getByRole("button", { name, exact: true });
      const select = (label: RegExp) =>
        editor.locator("label").filter({ hasText: label }).locator("select");
      await editor.getByRole("button", { name: /^1\. typography/ }).click();
      page.once("dialog", (dialog) => dialog.accept());
      await select(/^Visual type/).selectOption("diagram");
      page.once("dialog", (dialog) => dialog.accept());
      await button("Convert to semantic diagram").click();
      const semantic = editor.getByRole("region", {
        name: "Semantic diagram properties",
      });
      await semantic.getByLabel("Diagram title").fill("Request and response");
      await semantic.getByLabel("Object 1 label").fill("Browser");
      await semantic.getByLabel("Object 2 label").fill("API");
      await select(/^Object 1 kind/).selectOption("browser");
      await select(/^Object 2 kind/).selectOption("api");
      await button("Add connection").click();

      const animations = editor.getByRole("region", {
        name: "Object animations",
      });
      await animations
        .getByRole("button", { name: "Enable object animations" })
        .click();
      await expect(select(/^Visual type/)).toBeDisabled();
      await expect(
        animations.getByLabel("Animation duration in frames"),
      ).toHaveValue("225");

      async function event(
        index: number,
        kind: string,
        target: string,
        start: number,
        end: number,
      ) {
        await select(/^New animation preset/).selectOption(kind);
        await animations
          .getByRole("button", { name: "Add animation event" })
          .click();
        const name = "Event " + index;
        const edge = kind === "draw" || kind === "packet";
        const label = new RegExp(
          "^" + name + (edge ? " connection" : " object"),
        );
        await select(label).selectOption(target);
        await animations
          .getByLabel(name + " start frame", { exact: true })
          .fill(String(start));
        await animations
          .getByLabel(name + " end frame (exclusive)", { exact: true })
          .fill(String(end));
      }

      await event(1, "enter", "node1", 0, 30);
      await event(2, "draw", "node1:node2", 30, 60);
      await event(3, "packet", "node1:node2", 60, 90);
      await event(4, "highlight", "node2", 60, 90);
      await event(5, "packet", "node2:node1", 90, 120);
      const packetEnd = animations.getByLabel("Event 3 end frame (exclusive)", {
        exact: true,
      });
      await packetEnd.fill("226");
      await expect(button("Save changes")).toBeDisabled();
      await packetEnd.fill("90");
      await expect(button("Save changes")).toBeEnabled();

      await button("Remove connection 1").click();
      await expect(
        select(/^Event 3 connection/).locator("option:checked"),
      ).toHaveText("Missing connection");
      await expect(button("Save changes")).toBeDisabled();
      await button("Add connection").click();
      await expect(select(/^Event 3 connection/)).toHaveValue("node1:node2");
      await expect(button("Save changes")).toBeEnabled();
      expect(api.storyboardSaves).toHaveLength(0);

      await button("Duplicate").click();
      await expect(
        animations.getByRole("region", { name: "Event 5", exact: true }),
      ).toBeVisible();
      page.once("dialog", (dialog) => dialog.accept());
      await button("Delete").click();
      await editor.getByRole("button", { name: /^1\. diagram/ }).click();
      await expect(
        animations.getByLabel("Event 3 end frame (exclusive)"),
      ).toHaveValue("90");
      page.once("dialog", (dialog) => dialog.dismiss());
      await button("Remove animation plan").click();
      await expect(select(/^Event 5 connection/)).toBeVisible();

      await button("Save changes").click();
      await expect(editor).toContainText("Saved version 3");
      const saved = api.revisionSnapshot(revisionId).revision.storyboard!;
      const scene = saved.scenes[0]!;
      if (scene.type !== "diagram") throw Error("Expected diagram");
      const plan = scene.objectAnimation!;
      expect(plan.fps).toBe(30);
      expect(plan.plan.durationInFrames).toBe(225);
      expect(plan.plan.events.map((item) => item.type)).toEqual([
        "enter",
        "draw",
        "packet",
        "highlight",
        "packet",
      ]);
      expect(scene.narration).toBe(original.scenes[0]!.narration);
      expect(saved.scenes[1]).toEqual(original.scenes[1]);
      expect(api.storyboardSaves[0]?.expectedVersion).toBe(2);

      await page.reload();
      await editor.getByRole("button", { name: /^1\. diagram/ }).click();
      await expect(select(/^Event 5 connection/)).toHaveValue("node2:node1");
      await expect(button("Save changes")).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Generate replacement" }),
      ).toBeDisabled();
      await expect(
        page.getByText("Remove the explicit animation plan and save", {
          exact: false,
        }),
      ).toBeVisible();
      await animations.screenshot({
        path: testInfo.outputPath("animation-editor.png"),
      });

      await editor
        .getByRole("checkbox", {
          name: /I have reviewed this saved storyboard/,
        })
        .check();
      page.once("dialog", (dialog) => dialog.accept());
      await button("Approve saved version 3").click();
      const media = page.getByRole("region", { name: "Media preparation" });
      await expect(
        media.getByRole("button", { name: "Prepare narration and captions" }),
      ).toBeEnabled();
      expect(api.approvalRequests).toEqual([3]);
      expect(api.revisionSnapshot(revisionId).revision.storyboard).toEqual(
        saved,
      );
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
      expect(manifest.scenes[0]?.scene).toEqual(scene);
      expect(manifest.scenes[0]?.durationInFrames).toBe(225);
      await page
        .getByRole("navigation", { name: "Production stages" })
        .getByRole("button", { name: /^preview/i })
        .click();

      const preview = page.getByRole("region", { name: "Video preview" });
      const stage = preview.locator(".video-preview-stage");
      const position = preview.getByRole("slider", {
        name: "Timeline position",
      });
      const diagram = stage.locator("[data-object-diagram]");
      const packets = diagram.locator("[data-object-packet]");
      await position.fill("45");
      await expect(diagram).toHaveAttribute("data-animation-plan", "1");
      await expect(
        diagram.locator('[data-active-route="node1:node2"]'),
      ).toBeVisible();
      await expect(packets).toHaveCount(0);
      await position.fill("75");
      await expect(packets).toHaveCount(1);
      await expect(packets).toHaveAttribute("data-packet-edge", "node1:node2");
      await expect(
        diagram.locator('[data-object-highlight="node2"]'),
      ).toBeVisible();
      const first = await packets.evaluate((element) => element.outerHTML);
      await stage.screenshot({
        path: testInfo.outputPath("request-preview.png"),
      });
      await position.fill("105");
      await expect(packets).toHaveAttribute("data-packet-edge", "node2:node1");
      await stage.screenshot({
        path: testInfo.outputPath("response-preview.png"),
      });
      await position.fill("149");
      await expect(packets).toHaveCount(0);
      await position.fill("75");
      await expect(packets).toHaveAttribute("data-packet-edge", "node1:node2");
      expect(await packets.evaluate((element) => element.outerHTML)).toBe(
        first,
      );
      expect(api.renderRequests).toHaveLength(0);
    },
  );
}
