import { describe, expect, it } from "vitest";
import {
  BrandPresetSchema,
  BrandRenderPlanSchema,
  CreativeBriefSchema,
  ProjectRevisionSchema,
  VideoManifestSchema,
  resolveBrandTiming,
} from "@framepilot/schemas";
import presetInput from "../../../examples/brand-preset.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import videoInput from "../../../examples/video-fixture-props.json" with { type: "json" };
import { artifactHash } from "./cache.ts";
import {
  decodeFrozenBrandPlan,
  matchApprovedBrandPlan,
} from "./frozen-brand-plans.ts";

const preset = BrandPresetSchema.parse(presetInput);
const content = VideoManifestSchema.parse({
  ...videoInput.manifest,
  theme: preset.theme,
});
const plan = BrandRenderPlanSchema.parse({
  schemaVersion: 1,
  kind: "brand-render-plan",
  content,
  preset,
  ...resolveBrandTiming(content, preset),
});
const createdAt = "2026-12-04T10:00:00.000Z";
const approved = ProjectRevisionSchema.parse({
  schemaVersion: 1,
  id: content.revisionId,
  projectId: content.projectId,
  revisionNumber: 1,
  status: "approved",
  brief: CreativeBriefSchema.parse({
    ...briefInput,
    themeId: preset.theme.id,
  }),
  storyboard: {
    schemaVersion: 1,
    title: content.title,
    format: content.format,
    themeId: preset.theme.id,
    scenes: content.scenes.map((entry) => entry.scene),
  },
  createdAt,
  approvedAt: createdAt,
});
const binding = { preset, sha256: artifactHash(preset), createdAt };
const row = () => ({
  id: content.id,
  project_id: content.projectId,
  revision_id: content.revisionId,
  preset_id: preset.theme.id,
  version: preset.revision,
  plan: structuredClone(plan),
  sha256: artifactHash(plan),
  created_at: new Date(createdAt),
});

describe("frozen brand plan integrity", () => {
  it("matches exact approved content and preset by value", () => {
    expect(matchApprovedBrandPlan(plan, approved, binding)).toEqual(plan);
  });

  it("rejects a draft or changed approved content", () => {
    expect(() =>
      matchApprovedBrandPlan(
        plan,
        { ...approved, status: "draft", approvedAt: undefined },
        binding,
      ),
    ).toThrow();
    expect(() =>
      matchApprovedBrandPlan(
        { ...plan, content: { ...content, title: "Changed" } },
        approved,
        binding,
      ),
    ).toThrow();
  });

  it("rejects newer or altered preset settings", () => {
    for (const replacement of [
      { ...preset, revision: preset.revision + 1 },
      { ...preset, captions: { ...preset.captions, size: "compact" } },
    ]) {
      expect(() =>
        matchApprovedBrandPlan(
          { ...plan, preset: replacement },
          approved,
          binding,
        ),
      ).toThrow(/preset binding/);
    }
  });

  it("verifies and detaches the immutable snapshot on readback", () => {
    const record = row();
    const decoded = decodeFrozenBrandPlan(record);
    expect(decoded.plan).toEqual(plan);
    expect(decoded.sha256).toBe(record.sha256);
    expect(decoded.createdAt).toBe(createdAt);
    decoded.plan.preset.theme.name = "Changed";
    expect(record.plan.preset.theme.name).toBe(preset.theme.name);
  });

  it("rejects mismatched identity and digest", () => {
    for (const patch of [
      { id: "different" },
      { project_id: "different" },
      { revision_id: "different" },
      { preset_id: "different" },
      { version: 2 },
      { sha256: "0".repeat(64) },
    ])
      expect(() => decodeFrozenBrandPlan({ ...row(), ...patch })).toThrow(
        /identity or digest/,
      );
  });

  it("rejects invalid derived timing even when resealed", () => {
    const altered = { ...plan, introFrames: plan.introFrames + 1 };
    expect(() =>
      decodeFrozenBrandPlan({
        ...row(),
        plan: altered,
        sha256: artifactHash(altered),
      }),
    ).toThrow();
  });
});
