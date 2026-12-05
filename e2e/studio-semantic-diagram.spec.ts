import { expect, test } from "./studio-fixture";
import { generatedDraft, revisionId } from "./studio-workflow";
import { ObjectDiagramPropsSchema } from "../packages/schemas/src/index";

for (const orientation of ["landscape", "portrait"] as const) {
  test(
    "semantic diagram authoring and " + orientation + " preview",
    async ({ page, api }, testInfo) => {
      test.setTimeout(180_000);
      const editor = await generatedDraft(page, api, orientation);
      const original = api.revisionSnapshot(revisionId).revision.storyboard!;
      const select = (label: RegExp) =>
        editor.locator("label").filter({ hasText: label }).locator("select");
      const button = (name: string) =>
        editor.getByRole("button", { name, exact: true });
      await editor.getByRole("button", { name: /^1\. typography/ }).click();
      page.once("dialog", (dialog) => dialog.accept());
      await select(/^Visual type/).selectOption("diagram");
      page.once("dialog", (dialog) => dialog.dismiss());
      await button("Convert to semantic diagram").click();
      await expect(button("Add node")).toBeVisible();
      page.once("dialog", (dialog) => dialog.accept());
      await button("Convert to semantic diagram").click();

      const semantic = editor.getByRole("region", {
        name: "Semantic diagram properties",
      });
      await expect(semantic).toBeVisible();
      await semantic
        .getByLabel("Diagram title", { exact: true })
        .fill("API flow");
      await semantic
        .getByLabel("Object 1 label", { exact: true })
        .fill("Client");
      await semantic
        .getByLabel("Object 2 label", { exact: true })
        .fill("Gateway");
      await select(/^Object 1 kind/).selectOption("browser");
      await select(/^Object 2 kind/).selectOption("api");
      await button("Group object 1").click();
      await semantic.getByLabel("Group 1 label", { exact: true }).fill("Cloud");
      const groupId = await select(/^Object 1 group/).inputValue();
      await select(/^Object 2 group/).selectOption(groupId);
      await button("Group object 2").click();
      await semantic
        .getByLabel("Group 2 label", { exact: true })
        .fill("Runtime");
      const nestedId = await select(/^Object 2 group/).inputValue();
      expect(nestedId).not.toBe(groupId);
      await expect(select(/^Group 2 parent/)).toHaveValue(groupId);

      await select(/^Group 1 parent/).selectOption(nestedId);
      await expect(semantic.getByRole("alert")).toBeVisible();
      await expect(select(/^Group 1 parent/)).toHaveValue("");
      await select(/^Connection 1 to/).selectOption("node1");
      await expect(semantic.getByRole("alert")).toBeVisible();
      await expect(select(/^Connection 1 to/)).toHaveValue("node2");

      await button("Add object").click();
      await select(/^Object 3 kind/).selectOption("database");
      await button("Add connection").click();
      await expect(select(/^Connection 2 to/)).toBeVisible();
      await button("Remove object 3").click();
      await expect(select(/^Connection 2 to/)).toHaveCount(0);

      const title = semantic.getByLabel("Diagram title", { exact: true });
      await title.fill("");
      await expect(button("Save changes")).toBeDisabled();
      await title.fill("API flow");
      await select(/^Animation/).selectOption("flow");
      await expect(button("Approve saved version 2")).toBeDisabled();
      expect(api.storyboardSaves).toHaveLength(0);
      await button("Save changes").click();
      await expect(editor).toContainText("Saved version 3");
      const saved = api.revisionSnapshot(revisionId).revision.storyboard!;
      const props = ObjectDiagramPropsSchema.parse(saved.scenes[0]!.props);
      expect(props).toMatchObject({
        objectVersion: 1,
        title: "API flow",
        animation: "flow",
        nodes: [
          { id: "node1", label: "Client", kind: "browser", groupId },
          { id: "node2", label: "Gateway", kind: "api", groupId: nestedId },
        ],
        groups: [
          { id: groupId, label: "Cloud" },
          { id: nestedId, label: "Runtime", parentId: groupId },
        ],
        edges: [{ from: "node1", to: "node2" }],
      });
      expect(saved.scenes[0]).toMatchObject({
        id: original.scenes[0]!.id,
        narration: original.scenes[0]!.narration,
        estimatedDurationSec: original.scenes[0]!.estimatedDurationSec,
      });
      expect(saved.scenes[1]).toEqual(original.scenes[1]);
      expect(api.storyboardSaves[0]?.expectedVersion).toBe(2);

      await page.reload();
      await expect(title).toHaveValue("API flow");
      await expect(select(/^Object 2 group/)).toHaveValue(nestedId);
      await expect(select(/^Object 2 kind/)).toHaveValue("api");
      await expect(select(/^Group 2 parent/)).toHaveValue(groupId);
      await expect(button("Save changes")).toBeDisabled();
      await semantic.screenshot({
        path: testInfo.outputPath("semantic-editor.png"),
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
      expect(manifest.scenes[0]?.scene).toEqual(saved.scenes[0]);
      const stages = page.getByRole("navigation", {
        name: "Production stages",
      });
      await stages.getByRole("button", { name: /^preview/i }).click();
      const preview = page.getByRole("region", { name: "Video preview" });
      const stage = preview.locator(".video-preview-stage");
      const position = preview.getByRole("slider", {
        name: "Timeline position",
      });
      const first = manifest.scenes[0]!;
      await position.fill(
        String(first.startFrame + first.durationInFrames - 1),
      );
      const diagram = stage.locator("[data-object-diagram]");
      await expect(diagram).toBeVisible();
      await expect(diagram).toHaveAttribute(
        "data-layout-direction",
        orientation === "portrait" ? "vertical" : "horizontal",
      );
      await expect(diagram.locator("[data-diagram-node]")).toHaveCount(2);
      await expect(diagram.locator("[data-diagram-group]")).toHaveCount(2);
      await expect(diagram.locator("[data-route-arrow]")).toHaveCount(1);
      await expect(
        diagram.locator('[data-diagram-node="node2"]'),
      ).toHaveAttribute("data-node-kind", "api");
      await stage.screenshot({
        path: testInfo.outputPath("semantic-preview.png"),
      });
      expect(api.renderRequests).toHaveLength(0);
    },
  );
}
