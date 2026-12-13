import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { artifactHash } from "./cache.ts";
import type { PoolClient } from "pg";
import {
  StoryboardSchema,
  JobInputSchema,
  CreativeBriefSchema,
  productionVisualBrief,
  productionVisualIssue,
  architectureArtworkForDiagram,
  SceneSchema,
} from "@framepilot/schemas";
import storyboard from "../../../examples/storyboard.json" with { type: "json" };
import brief from "../../../examples/creative-brief.json" with { type: "json" };
import {
  automaticStoryboardIssues,
  automaticDurationWithin,
  enqueueAutomaticStage,
  validateAutomaticPreparation,
  type AutomaticNarrationPreparation,
} from "./automatic-private-export.ts";

const board = StoryboardSchema.parse(storyboard);
const generation = {
  schemaVersion: 1,
  projectId: "project",
  revisionId: "revision",
  kind: "generate-storyboard",
  brief,
  generationSelection: { provider: "ollama" },
  automaticPrivateExport: true,
};

describe("automatic private export policy", () => {
  it("allows local short drafts and rejects remote or documentary selection", () => {
    expect(JobInputSchema.safeParse(generation).success).toBe(true);
    for (const change of [
      { generationSelection: undefined },
      { generationSelection: { provider: "vercel-ai-gateway" } },
      {
        generationSelection: {
          provider: "ollama",
          documentaryEngine: "micro-documentary-v1",
        },
      },
      { brief: { ...brief, targetDurationSec: 900 } },
    ])
      expect(
        JobInputSchema.safeParse({ ...generation, ...change }).success,
      ).toBe(false);
  });

  it("blocks unsourced charts and text-only drafts but permits explanatory visuals", () => {
    expect(automaticStoryboardIssues(board)).toContain(
      "Chart values require human review",
    );
    expect(
      automaticStoryboardIssues({ ...board, scenes: board.scenes.slice(0, 1) }),
    ).toContain("No explanatory visual");
    expect(
      automaticStoryboardIssues({ ...board, scenes: board.scenes.slice(0, 3) }),
    ).toEqual([]);
  });

  it("requires the actual timeline to be within the existing ten percent tolerance", () => {
    const format = board.format;
    expect(
      automaticDurationWithin(60, { format, durationInFrames: 1620 }),
    ).toBe(true);
    expect(
      automaticDurationWithin(60, { format, durationInFrames: 1980 }),
    ).toBe(true);
    expect(
      automaticDurationWithin(60, { format, durationInFrames: 1619 }),
    ).toBe(false);
    expect(
      automaticDurationWithin(60, { format, durationInFrames: 1981 }),
    ).toBe(false);
  });

  it("inserts one generation job and binds it without replacing an existing pointer", async () => {
    const query = vi
      .fn<(sql: string, values?: unknown[]) => Promise<{ rowCount: number }>>()
      .mockResolvedValue({ rowCount: 1 });
    const client = { query } as unknown as PoolClient;
    const input = JobInputSchema.parse(generation);
    const id = await enqueueAutomaticStage(client, input);
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[0]?.[1]).toEqual([
      id,
      "project",
      "revision",
      "generate-storyboard",
      JSON.stringify(input),
      1,
    ]);
    expect(query.mock.calls[2]?.[0]).toContain("generation_job_id IS NULL");
    expect(query.mock.calls[2]?.[1]).toEqual(["revision", id]);
    query
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 0 });
    await expect(enqueueAutomaticStage(client, input)).rejects.toThrow(
      "Automatic stage already exists",
    );
  });
});

describe("automatic measured speech publication fence", () => {
  const b = StoryboardSchema.parse({
    ...board,
    scenes: board.scenes
      .slice(0, 3)
      .map((scene) => ({ ...scene, estimatedDurationSec: 10 })),
  });
  const input = CreativeBriefSchema.parse(brief);
  function preparation(): AutomaticNarrationPreparation {
    return {
      finalFrames: 915,
      withinTarget: true,
      speech: b.scenes.map((scene, index) => {
        const fingerprint = "b".repeat(64);
        const provider = "kokoro-onnx-v1.0";
        const voiceId = "af_sarah";
        const language = input.language;
        const speed = 1;
        return {
          fingerprint,
          key: artifactHash({
            version: 1,
            kind: "speech",
            sceneId: scene.id,
            narration: scene.narration,
            provider,
            voiceId,
            language,
            speed,
            fingerprint,
          }),
          record: {
            schemaVersion: 1,
            sceneId: scene.id,
            narrationHash: createHash("sha256")
              .update(scene.narration)
              .digest("hex"),
            provider,
            voiceId,
            language,
            speed,
            elapsedMs: 200,
            asset: {
              schemaVersion: 1,
              id: "audio-" + index,
              kind: "audio",
              mimeType: "audio/wav",
              durationMs: 10000,
              sizeBytes: 1000,
              sha256: "a".repeat(64),
              createdAt: "2026-12-12T00:00:00.000Z",
              provenance: { source: "generated", provider },
            },
          },
        };
      }),
    };
  }
  it("binds exact narration, speech settings, cache key and independently measured frames", () => {
    expect(() =>
      validateAutomaticPreparation(b, input, preparation()),
    ).not.toThrow();
  });
  it("rejects forged duration, stale narration and invalid cache keys", () => {
    const p = preparation();
    for (const changed of [
      { ...p, finalFrames: 914 },
      { ...p, withinTarget: false },
      { ...p, speech: p.speech.slice(1) },
      {
        ...p,
        speech: p.speech.map((entry) => ({ ...entry, key: "f".repeat(64) })),
      },
      {
        ...p,
        speech: p.speech.map((entry) => ({
          ...entry,
          record: { ...entry.record, speed: 0.9 },
        })),
      },
      {
        ...p,
        speech: p.speech.map((entry) => ({
          ...entry,
          record: { ...entry.record, narrationHash: "0".repeat(64) },
        })),
      },
    ])
      expect(() => validateAutomaticPreparation(b, input, changed)).toThrow();
  });
});

it("does not approve or queue primitive technical visuals, and requires exact standard bindings at export", () => {
  const technical = productionVisualBrief(
    CreativeBriefSchema.parse({
      ...brief,
      topic: "How a circuit breaker prevents cascading failures",
    }),
  );
  expect(automaticStoryboardIssues(board, technical)).toContainEqual(
    expect.stringContaining("Standard technical artwork required"),
  );
  const scene = SceneSchema.parse({
    id: "architecture",
    type: "diagram",
    estimatedDurationSec: 10,
    narration: "The circuit breaker protects the backend service.",
    props: {
      objectVersion: 1,
      title: "Circuit breaker",
      layout: "horizontal",
      groups: [],
      animation: "flow",
      nodes: [
        { id: "gate", label: "Circuit Breaker", kind: "api" },
        { id: "backend", label: "Backend Service", kind: "server" },
      ],
      edges: [{ from: "gate", to: "backend" }],
    },
  });
  if (scene.type !== "diagram" || !("objectVersion" in scene.props))
    throw Error("Unexpected fixture");
  const artwork = architectureArtworkForDiagram(scene.props, 2);
  expect(artwork?.nodes.map((node) => node.assetId)).toEqual([
    "generic:application",
    "generic:server",
  ]);
  expect(
    automaticStoryboardIssues({ ...board, scenes: [scene] }, technical),
  ).toEqual([]);
  expect(productionVisualIssue(technical, [{ scene }], true)).toContain(
    "Standard technical artwork required",
  );
  expect(
    productionVisualIssue(
      technical,
      [{ scene, architectureArtwork: artwork }],
      true,
    ),
  ).toBeUndefined();
  const human = productionVisualBrief(
    CreativeBriefSchema.parse({
      ...brief,
      topic: "Why procrastination increases anxiety",
    }),
  );
  expect(
    automaticStoryboardIssues(
      { ...board, scenes: board.scenes.slice(0, 3) },
      human,
    ),
  ).toEqual([]);
});
