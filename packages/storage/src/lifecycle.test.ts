import { describe, expect, it } from "vitest";
import fixture from "../../../examples/video-fixture-props.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import {
  CreativeBriefSchema,
  ProjectRevisionSchema,
  VideoManifestSchema,
} from "@framepilot/schemas";
import { matchApprovedManifest, validateProvenance } from "./lifecycle.ts";
import { manifestHash } from "./repositories.ts";

const manifest = VideoManifestSchema.parse(fixture.manifest);
const approved = ProjectRevisionSchema.parse({
  schemaVersion: 1,
  id: manifest.revisionId,
  projectId: manifest.projectId,
  revisionNumber: 1,
  status: "approved",
  brief: CreativeBriefSchema.parse(briefInput),
  storyboard: {
    schemaVersion: 1,
    title: manifest.title,
    format: manifest.format,
    themeId: manifest.theme.id,
    scenes: manifest.scenes.map((entry) => entry.scene),
  },
  createdAt: "2026-01-01T00:00:00Z",
  approvedAt: "2026-01-01T00:00:01Z",
});
describe("revision snapshot contracts", () => {
  it("matches exact approved content", () =>
    expect(matchApprovedManifest(manifest, approved)).toEqual(manifest));
  it("rejects unapproved revision", () =>
    expect(() =>
      matchApprovedManifest(manifest, {
        ...approved,
        status: "draft",
        approvedAt: undefined,
      }),
    ).toThrow());
  it("rejects changed title, project and scene content", () => {
    for (const value of [
      { ...manifest, title: "Other title" },
      { ...manifest, projectId: "other-project" },
      {
        ...manifest,
        scenes: manifest.scenes.map((entry) => ({
          ...entry,
          scene: { ...entry.scene, narration: "Edited" },
        })),
      },
    ])
      expect(() => matchApprovedManifest(value, approved)).toThrow();
  });
  it("hashes seed changes and survives JSON roundtrip", () => {
    expect(manifestHash(JSON.parse(JSON.stringify(manifest)))).toBe(
      manifestHash(manifest),
    );
    expect(manifestHash({ ...manifest, seed: 43 })).not.toBe(
      manifestHash(manifest),
    );
  });
  it("checks optional model/prompt provenance", () => {
    expect(
      validateProvenance({ model: "qwen3:4b", promptVersion: "1.0.0" }),
    ).toEqual({ model: "qwen3:4b", promptVersion: "1.0.0" });
    expect(() => validateProvenance({ model: " " })).toThrow();
    expect(() =>
      validateProvenance({ promptVersion: "x".repeat(81) }),
    ).toThrow();
  });
});
