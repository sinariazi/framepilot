import { createHash } from "node:crypto";
import { reviewMeasuredCaption } from "./caption-review.ts";
import type { CaptionRecord, CaptionSource } from "./caption-record.ts";
import { describe, expect, it } from "vitest";
import {
  SceneSchema,
  resolveCaptionAnchors,
  type Caption,
} from "@framepilot/schemas";
import { groupAuthoredCaptionTails } from "./caption-phrasing.ts";
import flow from "../../../examples/persistent-artwork-qualification.json" with { type: "json" };
import code from "../../../examples/integrated-artwork-qualification.json" with { type: "json" };

function fixture(input: unknown) {
  const scene = SceneSchema.parse(input);
  const sentences = scene.narration.split(/(?<=[.!?])\s+/);
  const words = sentences[0]!.split(" ");
  const cues: Caption[] = [
    {
      id: "first",
      text: words.slice(0, -1).join(" "),
      startMs: 0,
      endMs: 2000,
    },
    { id: "tail", text: words.at(-1)!, startMs: 2000, endMs: 2300 },
    ...sentences.slice(1).map((text, i) => ({
      id: "cue-" + i,
      text,
      startMs: 2300 + i * 2500,
      endMs: 2300 + (i + 1) * 2500,
    })),
  ];
  return { scene, cues, duration: cues.at(-1)!.endMs };
}

describe("bounded authored phrase grouping", () => {
  for (const [name, raw] of [
    ["flow", flow.scenes[0]],
    ["instruction", code.scenes[0]],
  ] as const) {
    it("preserves measured actions and raw evidence for " + name, () => {
      const { scene, cues, duration } = fixture(raw);
      const original = structuredClone(cues);
      const result = groupAuthoredCaptionTails(scene, cues, duration);
      expect(result).toHaveLength(cues.length - 1);
      expect(result[0]).toEqual({
        id: "first",
        text: cues[0]!.text + " " + cues[1]!.text,
        startMs: 0,
        endMs: 2300,
      });
      expect(result.map((c) => c.text).join(" ")).toBe(scene.narration);
      expect(result.slice(1)).toEqual(cues.slice(2));
      expect(cues).toEqual(original);
      expect(groupAuthoredCaptionTails(scene, result, duration)).toEqual(
        result,
      );
    });
  }
  it("uses the grouped cues only after successful canonical review", () => {
    const { scene, cues, duration } = fixture(flow.scenes[0]);
    const source: CaptionSource = {
      sceneId: scene.id,
      narrationHash: createHash("sha256").update(scene.narration).digest("hex"),
      language: "en-us",
      transcript: scene.narration,
      asset: {
        schemaVersion: 1,
        id: "audio",
        kind: "audio",
        mimeType: "audio/wav",
        sha256: "a".repeat(64),
        sizeBytes: 1000,
        durationMs: duration,
        createdAt: "2026-12-13T23:17:33.309Z",
        provenance: { source: "generated", provider: "kokoro-onnx-v1.0" },
      },
    };
    const record: CaptionRecord = {
      schemaVersion: 1,
      sceneId: scene.id,
      narrationHash: source.narrationHash,
      language: source.language,
      audioAssetId: source.asset.id,
      audioSha256: source.asset.sha256,
      audioDurationMs: duration,
      provider: "whisper-cpp-base.en",
      cues,
    };
    const result = reviewMeasuredCaption(
      { scene, source, record, sceneIndex: 1 },
      true,
    );
    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw Error(result.issue.reason);
    expect(result.groupedCaptionTails).toBe(1);
    expect(result.reconciliation?.raw.cues).toEqual(cues);
    expect(result.reconciliation?.corrected.cues).toEqual(cues);
    expect(result.cues).toEqual(
      groupAuthoredCaptionTails(scene, cues, duration),
    );
  });
  it("keeps an independently anchored orphan", () => {
    const { scene, cues, duration } = fixture(flow.scenes[0]);
    if (scene.type !== "diagram") throw Error();
    const anchor = {
      type: "highlight" as const,
      nodeId: "browser",
      phrase: cues[1]!.text,
    };
    scene.authoredMotion = { version: 1, anchors: [anchor] };
    expect(resolveCaptionAnchors(cues, [anchor])[0]!.startCaptionId).toBe(
      "tail",
    );
    expect(groupAuthoredCaptionTails(scene, cues, duration)).toEqual(cues);
  });
  it("does not join across silence, sentences, longer cues or legacy artwork", () => {
    const { scene, cues, duration } = fixture(flow.scenes[0]);
    for (const changes of [
      { startMs: 2150 },
      { endMs: 3000 },
      { text: "New sentence." },
    ]) {
      const different = structuredClone(cues);
      Object.assign(different[1]!, changes);
      expect(groupAuthoredCaptionTails(scene, different, duration)).toEqual(
        different,
      );
    }
    if (scene.type !== "diagram") throw Error();
    expect(
      groupAuthoredCaptionTails(
        { ...scene, actorArtwork: undefined },
        cues,
        duration,
      ),
    ).toEqual(cues);
  });
});
