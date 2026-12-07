import { describe, expect, it } from "vitest";
import { DOCUMENTARY_PACING_PROFILE } from "@framepilot/ai";
import {
  MODULAR_DOCUMENTARY_ENGINE,
  VideoManifestSchema,
} from "@framepilot/schemas";
import fixture from "../../../examples/video-fixture-props.json" with { type: "json" };
import {
  modularRenderProvenance,
  workflowRenderMode,
} from "./modular-render-route.ts";

const manifest = VideoManifestSchema.parse(fixture.manifest);
const source = {
  promptVersion: modularRenderProvenance,
  generationResult: {
    policy: MODULAR_DOCUMENTARY_ENGINE,
    promptVersion: modularRenderProvenance,
    documentary: { pacingProfile: DOCUMENTARY_PACING_PROFILE },
  },
};

describe("modular frozen snapshot routing", () => {
  it("preserves standard rendering for legacy provenance independently of the flag", () => {
    for (const enabled of [false, true])
      expect(
        workflowRenderMode(
          { promptVersion: "legacy", generationResult: null },
          manifest,
          enabled,
        ),
      ).toBe("standard");
  });
  it("rejects marked snapshots when disabled", () => {
    expect(() => workflowRenderMode(source, manifest, false)).toThrow(
      "rendering is disabled",
    );
  });
  it("does not accept an unrelated or missing provenance marker", () => {
    expect(() =>
      workflowRenderMode(
        { ...source, promptVersion: "legacy" },
        manifest,
        true,
      ),
    ).toThrow("provenance mismatch");
    expect(() =>
      workflowRenderMode(
        { ...source, promptVersion: MODULAR_DOCUMENTARY_ENGINE },
        manifest,
        true,
      ),
    ).toThrow("provenance mismatch");
  });
  it("requires original pacing evidence or inherited provenance", () => {
    expect(() =>
      workflowRenderMode({ ...source, generationResult: null }, manifest, true),
    ).toThrow("Missing calibrated documentary pacing evidence");
    expect(() =>
      workflowRenderMode(
        { ...source, sourceRevisionId: "parent", generationResult: null },
        manifest,
        false,
      ),
    ).toThrow("rendering is disabled");
  });
  it("fails closed instead of silently rendering an invalid modular layout", () => {
    expect(() => workflowRenderMode(source, manifest, true)).toThrow(
      "episode layout is invalid",
    );
  });
});
