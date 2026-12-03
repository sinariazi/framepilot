import { expect, test } from "./studio-fixture";
import { preparedDraft, revisionId } from "./studio-workflow";

for (const orientation of ["landscape", "portrait"] as const) {
  test(
    "illustrated " + orientation + " preview preserves fallback and position",
    async ({ page, api }) => {
      const { manifest: original } = await preparedDraft(
        page,
        api,
        orientation,
      );
      const { manifest, asset } = api.attachIllustrationFixture(revisionId);
      await page.reload();
      const stages = page.getByRole("navigation", {
        name: "Production stages",
      });
      await stages.getByRole("button", { name: /^preview/i }).click();
      const preview = page.getByRole("region", { name: "Video preview" });
      const image = preview.getByRole("img", {
        name: "AI-generated illustration",
      });
      await expect(image).toBeVisible();
      await expect(image).toHaveAttribute(
        "src",
        "/api/v1/assets/" + asset.id + "/illustration/" + asset.sha256,
      );
      await expect
        .poll(() =>
          image.evaluate((node) => (node as HTMLImageElement).naturalWidth),
        )
        .toBe(256);
      await expect(preview.getByRole("alert")).toHaveCount(0);
      const position = preview.getByRole("slider", {
        name: "Timeline position",
      });
      await preview
        .getByRole("button", { name: "Next scene", exact: true })
        .click();
      await expect(position).toHaveValue("225");
      await expect(image).not.toBeVisible();
      await preview
        .getByRole("button", { name: "Previous scene", exact: true })
        .click();
      await expect(position).toHaveValue("0");
      await expect(image).toBeVisible();
      await preview
        .getByRole("button", { name: "+1 frame", exact: true })
        .click();
      await expect(position).toHaveValue("1");
      await preview.getByRole("button", { name: "Close preview" }).click();
      await preview.getByRole("button", { name: "Open video preview" }).click();
      await expect(position).toHaveValue("1");
      await expect(image).toBeVisible();
      expect(api.manifestSnapshot(original.id)).toEqual(original);
      expect(api.manifestSnapshot(manifest.id)).toEqual(manifest);
      expect(api.renderRequests).toHaveLength(0);
    },
  );
}
