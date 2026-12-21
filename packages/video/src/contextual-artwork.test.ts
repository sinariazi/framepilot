import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ACTOR_ARTWORK_ROLES,
  BUNDLED_ARTWORK_V1,
  CONTEXTUAL_ARTWORK_V1,
  actorArtworkSelection,
  SceneSchema,
  ActorArtworkSchema,
} from "@framepilot/schemas";
import { bundledArtwork } from "./BundledArtwork.ts";
import source from "../../../examples/composed-artwork-qualification.json" with { type: "json" };

describe("original contextual artwork", () => {
  it("preserves historical source bytes and pins every original asset", () => {
    expect(BUNDLED_ARTWORK_V1.assets).toHaveLength(28);
    expect(CONTEXTUAL_ARTWORK_V1.assets).toHaveLength(15);
    for (const asset of [
      ...BUNDLED_ARTWORK_V1.assets,
      ...CONTEXTUAL_ARTWORK_V1.assets,
    ]) {
      const loaded = bundledArtwork(asset.id, asset.sha256);
      expect(createHash("sha256").update(loaded.svg).digest("hex")).toBe(
        asset.sha256,
      );
      expect(loaded.style).toBe(asset.style);
      expect(() => bundledArtwork(asset.id, "0".repeat(64))).toThrow();
      expect(ACTOR_ARTWORK_ROLES[asset.id]?.length).toBeGreaterThan(0);
    }
  });
  it("accepts explicit role-matched v2 artwork, rejects mismatches, mixed families and v1", () => {
    const raw = structuredClone(source.scenes[0]!);
    const binding = {
      version: 2,
      nodes: [
        actorArtworkSelection("browser", "contextual:browser"),
        actorArtworkSelection("service", "contextual:service"),
        actorArtworkSelection("store", "contextual:database"),
      ],
    };
    expect(ActorArtworkSchema.safeParse(binding).success).toBe(true);
    expect(
      SceneSchema.safeParse({ ...raw, actorArtwork: binding }).success,
    ).toBe(true);
    expect(
      SceneSchema.safeParse({
        ...raw,
        actorArtwork: { ...binding, version: 1 },
      }).success,
    ).toBe(false);
    for (const asset of ["fluent:laptop", "contextual:database"]) {
      expect(
        SceneSchema.safeParse({
          ...raw,
          actorArtwork: {
            ...binding,
            nodes: [
              actorArtworkSelection("browser", asset),
              ...binding.nodes.slice(1),
            ],
          },
        }).success,
      ).toBe(false);
    }
  });
});
