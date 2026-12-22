import { describe, expect, it } from "vitest";
import {
  SceneSchema,
  actorArtworkSelection,
  SceneWireSchema,
  productionVisualIssue,
  effectiveScene,
  getAuthoredStoryboardJsonSchema,
  getStoryboardJsonSchema,
  AUTHORED_NATIVE_VISUAL_POLICY,
  VideoManifestSchema,
  type Scene,
} from "@framepilot/schemas";
import { validateNarratedManifest } from "@framepilot/video/contracts";
import {
  buildComposedFixture,
  composedBrief,
  composedFixture,
} from "./composed-artwork-qualification.ts";

const diagram = (scene: Scene) => {
  if (scene.type !== "diagram") throw Error("Expected diagram");
  return scene;
};
describe("composed artwork across the shared pipeline", () => {
  it("rejects introductions after a token's first transfer and invalid phase references", () => {
    const scene = diagram(composedFixture().scenes[0]!);
    if (scene.conceptualDetail?.kind !== "flow-v2")
      throw Error("Expected flow");
    for (const introducedInPhase of [0, 5, 6, 2]) {
      const bad = structuredClone(scene);
      if (bad.conceptualDetail?.kind !== "flow-v2")
        throw Error("Expected flow");
      bad.conceptualDetail.tokens[0]!.introducedInPhase = introducedInPhase;
      expect(SceneSchema.safeParse(bad).success).toBe(false);
    }
    const legacy = structuredClone(scene);
    legacy.actorArtwork!.version = 1;
    if (legacy.conceptualDetail?.kind !== "flow-v2")
      throw Error("Expected flow");
    for (const token of legacy.conceptualDetail.tokens)
      delete token.introducedInPhase;
    expect(SceneSchema.safeParse(legacy).success).toBe(true);
  });
  it("binds every actor to exact role, digest and family outside the model wire", () => {
    const valid = diagram(composedFixture().scenes[0]!);
    expect(SceneWireSchema.safeParse(valid).success).toBe(false);
    expect(JSON.stringify(getStoryboardJsonSchema())).not.toContain(
      "actorArtwork",
    );
    expect(JSON.stringify(getAuthoredStoryboardJsonSchema())).toContain(
      "actorArtwork",
    );
    for (const mutate of [
      (bad: typeof valid) => {
        bad.actorArtwork!.nodes[0]!.sha256 = "0".repeat(64);
      },
      (bad: typeof valid) => {
        bad.actorArtwork!.nodes.pop();
      },
      (bad: typeof valid) => {
        bad.actorArtwork!.nodes[0] = {
          ...bad.actorArtwork!.nodes[1]!,
          nodeId: "browser",
        };
      },
      (bad: typeof valid) => {
        bad.actorArtwork!.nodes[1]!.nodeId = "browser";
      },
      (bad: typeof valid) => {
        bad.actorArtwork!.nodes[0] = actorArtworkSelection(
          "browser",
          "fluent:laptop",
        );
      },
    ]) {
      const bad = structuredClone(valid);
      mutate(bad);
      expect(SceneSchema.safeParse(bad).success).toBe(false);
    }
    const entries = composedFixture().scenes.map((scene) => ({ scene }));
    expect(productionVisualIssue(composedBrief, entries)).toBeUndefined();
    expect(
      productionVisualIssue(
        {
          ...composedBrief,
          documentaryVisualPolicy: AUTHORED_NATIVE_VISUAL_POLICY,
        },
        entries,
      ),
    ).toContain("requires");
    expect(
      productionVisualIssue(composedBrief, [
        entries[0]!,
        { scene: { ...entries[0]!.scene, id: "repeat" } },
      ]),
    ).toContain("repeat");
    const noArt = structuredClone(valid);
    delete noArt.actorArtwork;
    expect(productionVisualIssue(composedBrief, [{ scene: noArt }])).toContain(
      "actor-artwork",
    );
  });
  for (const portrait of [false, true])
    it(
      "qualifies measured creator motion and frozen bindings: " +
        (portrait ? "portrait" : "landscape"),
      async () => {
        const manifest = await buildComposedFixture(portrait);
        for (const entry of manifest.scenes) {
          const scene = diagram(effectiveScene(entry));
          expect(scene.actorArtwork).toEqual(diagram(entry.scene).actorArtwork);
          expect(entry.choreography?.origin).toBe("creator");
        }
        const stale = structuredClone(manifest);
        stale.scenes[0]!.captions[0]!.text = "Unrelated speech";
        expect(() => validateNarratedManifest(stale, "burned-in")).toThrow();
        const missing = structuredClone(manifest);
        delete missing.scenes[0]!.choreography;
        expect(() => validateNarratedManifest(missing, "burned-in")).toThrow();
        expect(VideoManifestSchema.safeParse(manifest).success).toBe(true);
      },
    );
  for (const portrait of [false, true])
    it(
      "preserves layered treatments in canonical measured manifest: " +
        portrait,
      async () => {
        const manifest = await buildComposedFixture(portrait, undefined, true);
        for (const entry of manifest.scenes) {
          expect(diagram(effectiveScene(entry)).conceptualDetail).toEqual(
            diagram(entry.scene).conceptualDetail,
          );
          expect(entry.choreography?.origin).toBe("creator");
        }
        const stale = structuredClone(manifest);
        stale.scenes[2]!.captions[1]!.text = "Unrelated speech";
        expect(() => validateNarratedManifest(stale, "burned-in")).toThrow();
        expect(VideoManifestSchema.safeParse(manifest).success).toBe(true);
      },
    );
  for (const portrait of [false, true])
    it("validates continuity in measured manifests: " + portrait, async () => {
      const manifest = await buildComposedFixture(
        portrait,
        undefined,
        false,
        true,
      );
      expect(manifest.scenes).toHaveLength(4);
      const continued = diagram(manifest.scenes[2]!.scene);
      expect(continued.conceptualDetail?.kind).toBe("state-sequence-v1");
      expect(
        diagram(effectiveScene(manifest.scenes[2]!)).conceptualDetail,
      ).toEqual(continued.conceptualDetail);
      const broken = structuredClone(manifest);
      const detail = diagram(broken.scenes[2]!.scene).conceptualDetail;
      if (detail?.kind !== "state-sequence-v1" || !detail.continuity)
        throw Error();
      detail.continuity.opening[0]!.cell.text = "Wrong";
      expect(VideoManifestSchema.safeParse(broken).success).toBe(false);
      const stale = structuredClone(manifest);
      stale.scenes[2]!.captions[1]!.text = "Unrelated speech";
      expect(() => validateNarratedManifest(stale, "burned-in")).toThrow();
    });
  for (const portrait of [false, true])
    it(
      "preserves guided directions in the measured native path: " + portrait,
      async () => {
        const manifest = await buildComposedFixture(
          portrait,
          undefined,
          false,
          false,
          true,
        );
        const scenes = manifest.scenes.map((e) => diagram(effectiveScene(e)));
        expect(
          scenes
            .slice(0, 3)
            .map((s) =>
              s.conceptualDetail && "direction" in s.conceptualDetail
                ? s.conceptualDetail.direction
                : undefined,
            ),
        ).toEqual(["guided-v1", "guided-v1", "guided-v1"]);
        expect(
          manifest.scenes.every((e) => e.choreography?.origin === "creator"),
        ).toBe(true);
        const wrong = structuredClone(manifest);
        const detail = diagram(wrong.scenes[2]!.scene).conceptualDetail;
        if (detail?.kind !== "state-sequence-v1") throw Error();
        delete detail.direction;
        expect(VideoManifestSchema.safeParse(wrong).success).toBe(false);
      },
    );
  for (const portrait of [false, true])
    it(
      "preserves instructional phases in canonical measured export: " +
        portrait,
      async () => {
        const manifest = await buildComposedFixture(
          portrait,
          undefined,
          false,
          false,
          false,
          true,
        );
        expect(manifest.scenes).toHaveLength(6);
        for (const entry of manifest.scenes.slice(-2)) {
          const detail = diagram(effectiveScene(entry)).conceptualDetail;
          expect(detail?.kind).toBe("comparison-v2");
          if (detail?.kind !== "comparison-v2") throw Error();
          expect(detail.presentation).toBe("instructional-v1");
          expect(entry.choreography?.origin).toBe("creator");
        }
        expect(VideoManifestSchema.safeParse(manifest).success).toBe(true);
        const broken = structuredClone(manifest);
        broken.scenes[4]!.captions[1]!.text = "Unrelated speech";
        expect(() => validateNarratedManifest(broken, "burned-in")).toThrow();
      },
    );
  for (const portrait of [false, true])
    it(
      "preserves integrated phase focus and transfer in canonical measured export: " +
        portrait,
      async () => {
        const manifest = await buildComposedFixture(
          portrait,
          undefined,
          false,
          false,
          false,
          false,
          true,
        );
        expect(manifest.scenes).toHaveLength(8);
        for (const entry of manifest.scenes.slice(-2)) {
          const detail = diagram(effectiveScene(entry)).conceptualDetail;
          if (detail?.kind !== "comparison-v2") throw Error();
          expect(detail.presentation).toBe("integrated-v1");
          expect(detail.phases.some((p) => p.focus?.transfer)).toBe(true);
          expect(entry.choreography?.origin).toBe("creator");
        }
        expect(VideoManifestSchema.safeParse(manifest).success).toBe(true);
        const broken = structuredClone(manifest);
        const detail = diagram(broken.scenes[6]!.scene).conceptualDetail;
        if (detail?.kind !== "comparison-v2") throw Error();
        detail.phases[0]!.focus!.actorId = "stale";
        expect(VideoManifestSchema.safeParse(broken).success).toBe(false);
      },
    );
});

describe("connected board measured production", () => {
  for (const portrait of [false, true]) {
    it(
      "preserves connected mechanism through the canonical manifest " +
        portrait,
      async () => {
        const manifest = await buildComposedFixture(
          portrait,
          undefined,
          false,
          false,
          false,
          false,
          false,
          true,
        );
        const connected = manifest.scenes.filter((entry) => {
          const s = diagram(entry.scene);
          return (
            s.conceptualDetail?.kind === "state-sequence-v1" &&
            !!s.conceptualDetail.mechanism
          );
        });
        expect(connected).toHaveLength(4);
        for (const entry of connected) {
          expect(diagram(effectiveScene(entry)).conceptualDetail).toEqual(
            diagram(entry.scene).conceptualDetail,
          );
          expect(entry.choreography?.origin).toBe("creator");
        }
        const invalid = structuredClone(manifest);
        const s = diagram(
          invalid.scenes.find((e) => e.scene.id === "breaker-04")!.scene,
        );
        if (s.conceptualDetail?.kind !== "state-sequence-v1") throw Error();
        s.conceptualDetail.mechanism!.links[1]!.openingMode = "pass";
        expect(VideoManifestSchema.safeParse(invalid).success).toBe(false);
      },
    );
  }
});

describe("open composition measured production", () => {
  for (const portrait of [false, true]) {
    it(
      "preserves focus and rejects stale actors in the manifest " + portrait,
      async () => {
        const manifest = await buildComposedFixture(
          portrait,
          undefined,
          false,
          false,
          false,
          false,
          false,
          true,
          true,
        );
        const entries = manifest.scenes.filter((e) => {
          const detail = diagram(e.scene).conceptualDetail;
          return (
            detail?.kind === "state-sequence-v1" &&
            detail.mechanism?.composition
          );
        });
        expect(entries).toHaveLength(4);
        for (const entry of entries) {
          expect(diagram(effectiveScene(entry)).conceptualDetail).toEqual(
            diagram(entry.scene).conceptualDetail,
          );
        }
        const invalid = structuredClone(manifest);
        const scene = diagram(
          invalid.scenes.find((e) => e.scene.id === "breaker-04")!.scene,
        );
        if (scene.conceptualDetail?.kind !== "state-sequence-v1") throw Error();
        scene.conceptualDetail.mechanism!.composition!.focus[1] = "stale";
        expect(VideoManifestSchema.safeParse(invalid).success).toBe(false);
      },
    );
  }
});

describe("adaptive composition measured production", () => {
  for (const portrait of [false, true])
    it(
      "preserves camera actor groups and rejects unknown targets " + portrait,
      async () => {
        const manifest = await buildComposedFixture(
          portrait,
          undefined,
          false,
          false,
          false,
          false,
          false,
          true,
          true,
          true,
        );
        const entries = manifest.scenes.filter((e) => {
          const d = diagram(e.scene).conceptualDetail;
          return (
            d?.kind === "state-sequence-v1" &&
            d.mechanism?.composition?.layout === "adaptive-open"
          );
        });
        expect(entries).toHaveLength(4);
        for (const entry of entries)
          expect(diagram(effectiveScene(entry)).conceptualDetail).toEqual(
            diagram(entry.scene).conceptualDetail,
          );
        const integrated = manifest.scenes.filter((e) => {
          const d = diagram(e.scene).conceptualDetail;
          return d?.kind === "comparison-v2" && d.framing === "open-focus-v1";
        });
        expect(integrated).toHaveLength(2);
        for (const entry of integrated)
          expect(diagram(effectiveScene(entry)).conceptualDetail).toEqual(
            diagram(entry.scene).conceptualDetail,
          );

        const invalid = structuredClone(manifest);
        const d = diagram(
          invalid.scenes.find((e) => e.scene.id === "breaker-04")!.scene,
        ).conceptualDetail;
        if (
          d?.kind !== "state-sequence-v1" ||
          d.mechanism?.composition?.layout !== "adaptive-open"
        )
          throw Error();
        d.mechanism.composition.camera[1] = ["unknown"];
        expect(VideoManifestSchema.safeParse(invalid).success).toBe(false);
      },
    );
});

describe("foreground composition survives measured production", () => {
  for (const portrait of [true, false]) {
    it(
      "preserves the explicit framing through the native manifest " + portrait,
      async () => {
        const manifest = await buildComposedFixture(
          portrait,
          undefined,
          false,
          false,
          false,
          false,
          false,
          true,
          true,
          true,
          true,
          true,
        );
        const flows = manifest.scenes.filter(
          (e) =>
            e.scene.type === "diagram" &&
            e.scene.conceptualDetail?.kind === "flow-v2",
        );
        const integrated = manifest.scenes.filter(
          (e) =>
            e.scene.type === "diagram" &&
            e.scene.conceptualDetail?.kind === "comparison-v2" &&
            e.scene.conceptualDetail.presentation === "integrated-v1",
        );
        expect(flows.length).toBeGreaterThan(0);
        expect(integrated.length).toBeGreaterThan(0);
        const openingHolds = flows.filter(
          (entry) =>
            entry.scene.type === "diagram" &&
            entry.scene.conceptualDetail?.kind === "flow-v2" &&
            entry.scene.conceptualDetail.initialActorIds?.length,
        );
        expect(openingHolds).toHaveLength(2);
        for (const entry of openingHolds) {
          if (
            entry.scene.type !== "diagram" ||
            entry.scene.conceptualDetail?.kind !== "flow-v2"
          )
            throw Error();
          const detail = entry.scene.conceptualDetail;
          expect(detail.initialActorIds).toEqual(
            detail.actors.map((a) => a.nodeId),
          );
          expect(detail.phases[0]?.type).toBe("hold");
          expect(
            detail.tokens.every((token) => (token.introducedInPhase ?? 0) > 1),
          ).toBe(true);
        }
        for (const e of [...flows, ...integrated]) {
          if (e.scene.type !== "diagram") throw Error();
          expect(e.scene.conceptualDetail).toMatchObject({
            framing: "foreground-v1",
          });
          expect(e.scene.actorArtwork?.version).toBe(2);
          expect(e.choreography?.origin).toBe("creator");
        }
      },
    );
  }
});
