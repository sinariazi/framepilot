// Isolated source-to-measured-render qualification. No production data or inference.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OllamaProvider } from "@framepilot/ai";
import {
  AUTHORED_COMPOSED_ARTWORK_VISUAL_POLICY,
  StoryboardSchema,
  productionVisualIssue,
  ThemeSchema,
  CreateNativeVideoRequestSchema,
} from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import { validateNarratedManifest } from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { planMeasuredChoreography } from "./measured-choreography.ts";
import source from "../../../examples/composed-artwork-qualification.json" with { type: "json" };
import baseTheme from "../../../examples/theme.json" with { type: "json" };

export const composedFixture = (portrait = false) =>
  StoryboardSchema.parse({
    schemaVersion: 1,
    title: "Composed artwork qualification",
    themeId: baseTheme.id,
    format: {
      width: portrait ? 1080 : 1920,
      height: portrait ? 1920 : 1080,
      fps: 30,
    },
    scenes: source.scenes,
  });
export const composedBrief = {
  topic: "Illustrative request, queue and result",
  targetDurationSec: 23,
  documentaryVisualPolicy: AUTHORED_COMPOSED_ARTWORK_VISUAL_POLICY,
} as const;

export async function buildComposedFixture(
  portrait: boolean,
  directory?: string,
) {
  const board = composedFixture(portrait);
  const theme = ThemeSchema.parse(
    portrait
      ? baseTheme
      : {
          ...baseTheme,
          background: "#111e2c",
          foreground: "#e9f4f8",
          accent: "#73c9d2",
        },
  );
  CreateNativeVideoRequestSchema.parse({
    title: board.title,
    brief: {
      schemaVersion: 1,
      ...composedBrief,
      audience: "Software engineers",
      tone: "educational",
      language: "en",
      format: board.format,
      themeId: board.themeId,
    },
    reference: {
      presetId: board.themeId,
      presetVersion: 1,
      sha256: "a".repeat(64),
    },
    authoredStoryboard: board,
  });
  const problem = productionVisualIssue(
    composedBrief,
    board.scenes.map((scene) => ({ scene })),
  );
  if (problem) throw Error(problem);
  const audio = board.scenes.map((scene) => {
    const sentences = scene.narration.split(/(?<=[.!?])\s+/);
    const durationMs = sentences.length * 2500;
    const id = "audio-" + scene.id;
    let bytes = Buffer.from("synthetic-test");
    if (directory) {
      const file = resolve(directory, "public", "narration", id + ".wav");
      mkdirSync(resolve(directory, "public", "narration"), { recursive: true });
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=24000:cl=mono",
        "-t",
        String(durationMs / 1000),
        "-c:a",
        "pcm_s16le",
        file,
      ]);
      bytes = readFileSync(file);
    }
    return {
      sceneId: scene.id,
      pauseAfterMs: 0,
      asset: {
        schemaVersion: 1 as const,
        id,
        kind: "audio" as const,
        mimeType: "audio/wav" as const,
        durationMs,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        sizeBytes: bytes.length,
        createdAt: "2026-12-19T00:00:00Z",
        provenance: { source: "built-in" as const },
      },
      captions: sentences.map((text, i) => ({
        id: "cue-" + i,
        text,
        startMs: i * 2500,
        endMs: (i + 1) * 2500,
      })),
    };
  });
  const unbound = compileAudioTimeline(board, theme, audio, {
    manifestId: "composed-artwork-qualification",
    projectId: "qualification",
    revisionId: "qualification",
    componentVersion: "0.1.0",
    seed: 42,
  });
  let inferenceRequests = 0;
  const provider = new OllamaProvider({
    baseUrl: "http://localhost:11434",
    model: "gemma4:12b",
    fetchImpl: async () => {
      inferenceRequests++;
      throw Error("Inference forbidden during qualification");
    },
  });
  const manifest = await planMeasuredChoreography(
    provider,
    unbound,
    new AbortController().signal,
    undefined,
    { authoredOnly: true, authoredMixedCompositions: true },
  );
  if (inferenceRequests) throw Error("Unexpected inference");
  const measuredProblem = productionVisualIssue(
    composedBrief,
    manifest.scenes,
    true,
  );
  if (measuredProblem) throw Error(measuredProblem);
  const validated = validateNarratedManifest(manifest, "burned-in");
  selectNarratedRender(manifest, "sidecar");
  if (
    validated.scenes.some(
      (entry) =>
        entry.choreography?.origin !== "creator" || entry.architectureArtwork,
    )
  )
    throw Error("Unexpected implicit artwork or missing creator motion");
  return validated;
}
async function main() {
  const directory = resolve(process.argv[2]!);
  for (const [name, portrait] of [
    ["landscape", false],
    ["portrait", true],
  ] as const) {
    const manifest = await buildComposedFixture(portrait, directory);
    writeFileSync(
      resolve(directory, name + ".json"),
      JSON.stringify({ manifest, captionMode: "burned-in" }),
    );
    console.log(
      JSON.stringify({
        orientation: name,
        scenes: manifest.scenes.length,
        frames: manifest.durationInFrames,
        creatorMotion: true,
        inferenceRequests: 0,
        productionMutation: false,
      }),
    );
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main();
