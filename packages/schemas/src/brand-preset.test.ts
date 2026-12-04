import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BrandPresetSchema,
  ProjectRevisionSchema,
  ThemeSchema,
  applyBrandPresetToDraft,
} from "./index.ts";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(`../../../examples/${name}.json`, import.meta.url),
      "utf8",
    ),
  );

const preset = () => BrandPresetSchema.parse(fixture("brand-preset"));
const draft = () =>
  ProjectRevisionSchema.parse({
    schemaVersion: 1,
    id: "revision-1",
    projectId: "project-1",
    revisionNumber: 1,
    status: "draft",
    createdAt: "2026-12-04T10:00:00Z",
    brief: fixture("creative-brief"),
    storyboard: fixture("storyboard"),
  });

describe("brand preset contract", () => {
  it("accepts a complete bounded versioned preset", () => {
    const value = preset();
    expect(value.revision).toBe(1);
    expect(value.theme.id).toBe("documentary-ink");
    expect(BrandPresetSchema.parse(value)).toEqual(value);
  });

  it("leaves the legacy theme contract unchanged", () => {
    const original = fixture("theme");
    expect(ThemeSchema.parse(original)).toEqual(original);
    expect(ThemeSchema.safeParse(preset()).success).toBe(false);
  });

  it("rejects unknown fields, versions and unsafe identifiers", () => {
    const value = preset();
    for (const patch of [
      { schemaVersion: 2 },
      { revision: 0 },
      { revision: 1.5 },
      { revision: 2147483648 },
      { css: "background: url(https://example.com)" },
      { theme: { ...value.theme, id: "../escape" } },
      { theme: { ...value.theme, font: "remote-font" } },
      { theme: { ...value.theme, foreground: "transparent" } },
      { character: "custom-rig" },
    ])
      expect(BrandPresetSchema.safeParse({ ...value, ...patch }).success).toBe(
        false,
      );
  });

  it("bounds fades and rejects unsupported transitions", () => {
    const value = preset();
    for (const transition of [
      { type: "fade", durationMs: 99 },
      { type: "fade", durationMs: 1001 },
      { type: "fade", durationMs: 100.5 },
      { type: "cut", durationMs: 100 },
      { type: "custom" },
    ])
      expect(
        BrandPresetSchema.safeParse({ ...value, transition }).success,
      ).toBe(false);

    expect(
      BrandPresetSchema.safeParse({
        ...value,
        transition: { type: "fade", durationMs: 1000 },
      }).success,
    ).toBe(true);
  });

  it("bounds caption styles and literal title cards", () => {
    const value = preset();
    for (const patch of [
      { captions: { ...value.captions, size: "huge" } },
      { captions: { ...value.captions, font: "external" } },
      { captions: { ...value.captions, foreground: "red" } },
      { captions: { ...value.captions, css: "display:none" } },
      { intro: { headline: " " } },
      { intro: { headline: "a".repeat(141) } },
      { outro: { headline: "Line one\nLine two" } },
      { outro: { headline: "End", src: "https://example.com" } },
    ])
      expect(BrandPresetSchema.safeParse({ ...value, ...patch }).success).toBe(
        false,
      );
  });

  it("allows absent title cards and a cut transition", () => {
    const { intro, outro, ...value } = preset();
    expect(intro).toBeDefined();
    expect(outro).toBeDefined();
    expect(
      BrandPresetSchema.safeParse({
        ...value,
        transition: { type: "cut" },
      }).success,
    ).toBe(true);
  });
});

describe("draft brand projection", () => {
  it("updates matching theme references and only compatible characters", () => {
    const original = draft();
    const before = structuredClone(original);
    const value = preset();
    const selected = applyBrandPresetToDraft(original, value);

    expect(selected.theme).toEqual(value.theme);
    expect(selected.presetSnapshot).toEqual(value);
    expect(selected.revision.brief).toEqual({
      ...original.brief,
      themeId: value.theme.id,
    });
    expect(selected.revision.storyboard).toEqual({
      ...original.storyboard,
      themeId: value.theme.id,
      scenes: original.storyboard!.scenes.map((scene) =>
        scene.type === "stick-figure"
          ? { ...scene, props: { ...scene.props, character: "guide" } }
          : scene,
      ),
    });
    expect(original).toEqual(before);
    expect(ProjectRevisionSchema.parse(selected.revision)).toEqual(
      selected.revision,
    );
  });

  it("preserves every existing scene with the preserve policy", () => {
    const original = draft();
    const selected = applyBrandPresetToDraft(original, {
      ...preset(),
      character: "preserve",
    });
    expect(selected.revision.storyboard?.scenes).toEqual(
      original.storyboard?.scenes,
    );
  });

  it("handles a draft before generation without creating any scenes", () => {
    const { storyboard, ...original } = draft();
    expect(storyboard).toBeDefined();
    const selected = applyBrandPresetToDraft(original, preset());
    expect(selected.revision.storyboard).toBeUndefined();
    expect(selected.revision.brief.themeId).toBe(preset().theme.id);
  });

  it("rejects approved revisions and invalid original theme references", () => {
    const original = draft();
    expect(() =>
      applyBrandPresetToDraft(
        {
          ...original,
          status: "approved",
          approvedAt: "2026-12-04T10:01:00Z",
        },
        preset(),
      ),
    ).toThrow(/draft revision/);
    expect(() =>
      applyBrandPresetToDraft(
        { ...original, brief: { ...original.brief, themeId: "different" } },
        preset(),
      ),
    ).toThrow();
  });

  it("detaches the snapshot from later changes to the preset", () => {
    const original = draft();
    const value = preset();
    const selected = applyBrandPresetToDraft(original, value);
    value.theme.background = "#FFFFFF";
    value.captions.foreground = "#000000";
    value.revision = 2;
    expect(selected.presetSnapshot).toEqual(preset());
    expect(selected.theme).toEqual(preset().theme);
    selected.theme.name = "Changed";
    expect(selected.presetSnapshot.theme.name).toBe(preset().theme.name);
  });
});
