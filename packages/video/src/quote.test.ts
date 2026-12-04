import { describe, expect, it } from "vitest";
import {
  QuoteTakeawayPropsSchema,
  SceneSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { quoteLayout, quoteProgress } from "./QuoteScene.tsx";
import { fitText } from "./layout.ts";
import { validateRenderManifest } from "./contracts.ts";
import fixture from "../../../examples/registry/quote.json";
const scene = fixture.manifest.scenes[0]!.scene;
const quotation = {
  mode: "quotation",
  text: "An original fixture quotation.",
  attribution: "FramePilot test fixture",
  source: "Original test text",
  animation: "reveal",
};
describe("quote compositions", () => {
  it("accepts takeaway and creator-supplied quotation manifests", () => {
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(validateRenderManifest(fixture.manifest).scenes[0]?.scene).toEqual(
      scene,
    );
    const value = structuredClone(fixture.manifest);
    const quoted = { ...scene, props: quotation };
    expect(
      validateRenderManifest({
        ...value,
        scenes: [{ ...value.scenes[0], scene: quoted }],
      }).scenes[0]?.scene,
    ).toEqual(quoted);
  });
  it("keeps the generation schema restricted to takeaways", () => {
    expect(QuoteTakeawayPropsSchema.safeParse(scene.props).success).toBe(true);
    expect(QuoteTakeawayPropsSchema.safeParse(quotation).success).toBe(false);
    expect(
      QuoteTakeawayPropsSchema.safeParse({
        ...scene.props,
        attribution: "Author",
      }).success,
    ).toBe(false);
  });
  it.each([
    { ...scene.props, text: " " },
    { ...scene.props, text: "W".repeat(221) },
    { ...scene.props, text: "A\nB" },
    { ...scene.props, attribution: "Author" },
    { ...scene.props, source: "Book" },
    { ...quotation, attribution: "" },
    { ...quotation, source: undefined },
    { ...quotation, source: "W".repeat(101) },
    { ...quotation, attribution: "W".repeat(81) },
    { ...quotation, html: "<div>text</div>" },
  ])("rejects incomplete or unsupported quote fields", (props) => {
    expect(SceneSchema.safeParse({ ...scene, props }).success).toBe(false);
  });
  it("reveals deterministically and completes in short scenes", () => {
    expect(quoteProgress(0, 60, 30)).toEqual({ text: 0, footer: 0 });
    const middle = quoteProgress(10, 60, 30);
    expect(middle.text).toBeGreaterThan(middle.footer);
    expect(quoteProgress(10, 60, 30)).toEqual(middle);
    for (const duration of [1, 2, 60, 600])
      expect(quoteProgress(duration - 1, duration, 30)).toEqual({
        text: 1,
        footer: 1,
      });
  });
  const formats: VideoFormat[] = [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ];
  it.each(formats)("fits the full bounded text and attribution", (format) => {
    const l = quoteLayout(format);
    expect(l.headingHeight + l.bodyHeight + l.footerHeight + 2 * l.gap).toBe(
      l.height,
    );
    expect(l.authorHeight + l.sourceHeight + l.gap).toBe(l.footerHeight);
    expect(
      fitText(
        "“" + "W".repeat(220) + "”",
        l.contentWidth - Math.floor(l.contentWidth * 0.04) - 6,
        l.bodyHeight,
        86,
        1.2,
      ),
    ).toBeGreaterThanOrEqual(24);
    expect(
      fitText("W".repeat(80), l.contentWidth, l.authorHeight, 44, 1.15),
    ).toBeGreaterThanOrEqual(24);
    expect(
      fitText("W".repeat(100), l.contentWidth, l.sourceHeight, 34, 1.18),
    ).toBeGreaterThanOrEqual(24);
  });
});
