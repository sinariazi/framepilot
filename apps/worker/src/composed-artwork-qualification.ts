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
  flowWindows,
  stateSequenceWindows,
  comparisonWindows,
  actorArtworkSelection,
} from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import { validateNarratedManifest } from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { planMeasuredChoreography } from "./measured-choreography.ts";
import source from "../../../examples/composed-artwork-qualification.json" with { type: "json" };
import layeredSource from "../../../examples/layered-artwork-qualification.json" with { type: "json" };
import persistentSource from "../../../examples/persistent-artwork-qualification.json" with { type: "json" };
import instructionalSource from "../../../examples/instructional-artwork-qualification.json" with { type: "json" };
import integratedSource from "../../../examples/integrated-artwork-qualification.json" with { type: "json" };
import connectedSource from "../../../examples/connected-mechanism-qualification.json" with { type: "json" };
import baseTheme from "../../../examples/theme.json" with { type: "json" };
import openingActorEvidence from "../../../examples/opening-actor-measured.fixture.json" with { type: "json" };

export const composedFixture = (
  portrait = false,
  layered = false,
  persistent = false,
  guided = false,
  instructional = false,
  integrated = false,
  connected = false,
  openComposition = false,
  adaptiveComposition = false,
  contextualArtwork = false,
  foregroundFraming = false,
) =>
  StoryboardSchema.parse({
    schemaVersion: 1,
    title: "Composed artwork qualification",
    themeId: baseTheme.id,
    format: {
      width: portrait ? 1080 : 1920,
      height: portrait ? 1920 : 1080,
      fps: 30,
    },
    scenes: [
      ...(persistent || guided || instructional || integrated || connected
        ? persistentSource
        : layered
          ? layeredSource
          : source
      ).scenes,
      ...(instructional || integrated || connected
        ? instructionalSource.scenes
        : []),
      ...(integrated || connected ? integratedSource.scenes : []),
      ...(connected ? connectedSource.scenes.slice(2) : []),
    ]
      .map((scene) =>
        connected
          ? (connectedSource.scenes
              .slice(0, 2)
              .find((s) => s.id === scene.id) ?? scene)
          : scene,
      )
      .map((scene) =>
        (guided || instructional || integrated || connected) &&
        (scene.conceptualDetail.kind === "flow-v2" ||
          scene.conceptualDetail.kind === "state-sequence-v1")
          ? {
              ...scene,
              conceptualDetail: {
                ...scene.conceptualDetail,
                direction: "guided-v1",
              },
            }
          : scene,
      )
      .map((scene) => {
        if (
          adaptiveComposition &&
          scene.conceptualDetail.kind === "comparison-v2" &&
          "presentation" in scene.conceptualDetail &&
          scene.conceptualDetail.presentation === "integrated-v1"
        ) {
          return {
            ...scene,
            conceptualDetail: {
              ...scene.conceptualDetail,
              framing: "open-focus-v1",
            },
          };
        }
        if (
          !openComposition ||
          scene.conceptualDetail.kind !== "state-sequence-v1" ||
          !("mechanism" in scene.conceptualDetail) ||
          !scene.conceptualDetail.mechanism
        )
          return scene;
        const focus: Record<string, (string | null)[]> = {
          "queue-lifecycle": ["broker", "consumer", "consumer"],
          "queue-next-message": ["broker", "consumer"],
          "breaker-03": ["breaker", "breaker", "checkout"],
          "breaker-04": ["breaker", "quotes", "breaker"],
        };
        const camera: Record<string, (string[] | null)[]> = {
          "queue-lifecycle": [["broker"], ["broker", "consumer"], ["consumer"]],
          "queue-next-message": [["broker"], ["consumer"]],
          "breaker-03": [
            ["breaker", "quotes"],
            ["checkout", "breaker"],
            ["checkout"],
          ],
          "breaker-04": [
            ["breaker"],
            ["breaker", "quotes"],
            ["checkout", "breaker"],
          ],
        };
        return {
          ...scene,
          conceptualDetail: {
            ...scene.conceptualDetail,
            mechanism: {
              ...scene.conceptualDetail.mechanism,
              composition: adaptiveComposition
                ? {
                    version: 1,
                    layout: "adaptive-open",
                    focus: focus[scene.id],
                    camera: camera[scene.id],
                  }
                : { version: 1, layout: "open", focus: focus[scene.id] },
            },
          },
        };
      })
      .map((scene) => {
        if (!foregroundFraming) return scene;
        const detail = scene.conceptualDetail;
        if (
          detail.kind === "flow-v2" ||
          (detail.kind === "comparison-v2" &&
            "presentation" in detail &&
            detail.presentation === "integrated-v1")
        )
          return {
            ...scene,
            conceptualDetail: { ...detail, framing: "foreground-v1" },
          };
        return scene;
      })
      .map((scene) => {
        if (!contextualArtwork || !scene.actorArtwork) return scene;
        // Explicit fixture-only art direction, never a production fallback.
        const selection: Record<string, string> = {
          browser: "browser",
          service: "service",
          store: "database",
          "cache-copy": "cache-entry",
          database: "database",
          broker: "queue",
          consumer: "worker",
          checkout: "gateway",
          breaker: "breaker",
          quotes: "service",
        };
        return {
          ...scene,
          actorArtwork: {
            version: 2,
            nodes: scene.actorArtwork.nodes.map((item) => {
              const asset = selection[item.nodeId];
              if (!asset)
                throw Error(
                  "Missing contextual fixture selection: " + item.nodeId,
                );
              return actorArtworkSelection(item.nodeId, "contextual:" + asset);
            }),
          },
        };
      }),
  });
export const composedBrief = {
  topic: "Illustrative request, queue and result",
  targetDurationSec: 23,
  documentaryVisualPolicy: AUTHORED_COMPOSED_ARTWORK_VISUAL_POLICY,
} as const;

export async function buildComposedFixture(
  portrait: boolean,
  directory?: string,
  layered = false,
  persistent = false,
  guided = false,
  instructional = false,
  integrated = false,
  connected = false,
  openComposition = false,
  adaptiveComposition = false,
  contextualArtwork = false,
  foregroundFraming = false,
) {
  const baseBoard = composedFixture(
    portrait,
    layered,
    persistent,
    guided,
    instructional,
    integrated,
    connected,
    openComposition,
    adaptiveComposition,
    contextualArtwork,
    foregroundFraming,
  );
  // Include the two reproduced opening-hold shapes alongside—not instead
  // of—the existing cumulative fixture. Audio remains synthetic here.
  const board = foregroundFraming
    ? StoryboardSchema.parse({
        ...baseBoard,
        scenes: [
          ...baseBoard.scenes,
          ...openingActorEvidence.map(({ scene }) => ({
            ...scene,
            conceptualDetail: {
              ...scene.conceptualDetail,
              initialActorIds: scene.conceptualDetail.actors.map(
                (a) => a.nodeId,
              ),
            },
          })),
        ],
      })
    : baseBoard;
  const brief = {
    ...composedBrief,
    targetDurationSec: foregroundFraming
      ? 100
      : connected
        ? 81
        : integrated
          ? 61
          : instructional
            ? 46
            : persistent || guided
              ? 31
              : 23,
  };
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
      ...brief,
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
    brief,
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
  const measuredProblem = productionVisualIssue(brief, manifest.scenes, true);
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
    const manifest = await buildComposedFixture(
      portrait,
      directory,
      process.argv.includes("--layered"),
      process.argv.includes("--persistent"),
      process.argv.includes("--guided"),
      process.argv.includes("--instructional"),
      process.argv.includes("--integrated"),
      process.argv.includes("--connected") ||
        process.argv.includes("--open-composition") ||
        process.argv.includes("--adaptive-composition") ||
        process.argv.includes("--contextual-artwork") ||
        process.argv.includes("--foreground-composition"),
      process.argv.includes("--open-composition") ||
        process.argv.includes("--adaptive-composition") ||
        process.argv.includes("--contextual-artwork") ||
        process.argv.includes("--foreground-composition"),
      process.argv.includes("--adaptive-composition") ||
        process.argv.includes("--contextual-artwork") ||
        process.argv.includes("--foreground-composition"),
      process.argv.includes("--contextual-artwork") ||
        process.argv.includes("--foreground-composition"),
      process.argv.includes("--foreground-composition"),
    );
    writeFileSync(
      resolve(directory, name + ".json"),
      JSON.stringify({ manifest, captionMode: "burned-in" }),
    );
    // Actual measured phase boundaries, independent of fixed sample times.
    const reviewFrames = manifest.scenes.flatMap((entry) => {
      const detail =
        entry.scene.type === "diagram"
          ? entry.scene.conceptualDetail
          : undefined;
      const args = [
        entry.captions,
        manifest.format.fps,
        entry.durationInFrames,
      ] as const;
      const windows =
        detail?.kind === "flow-v2"
          ? flowWindows(detail, ...args)
          : detail?.kind === "state-sequence-v1"
            ? stateSequenceWindows(detail, ...args)
            : detail?.kind === "comparison-v2"
              ? comparisonWindows(detail, ...args)
              : [];
      const frames = new Set([0, entry.durationInFrames - 1]);
      for (const window of windows) {
        for (const frame of [
          window.startFrame - 1,
          window.startFrame,
          Math.floor((window.startFrame + window.endFrame - 1) / 2),
          window.endFrame - 1,
          window.endFrame,
        ]) {
          if (frame >= 0 && frame < entry.durationInFrames) frames.add(frame);
        }
      }
      return [...frames]
        .sort((a, b) => a - b)
        .map((frame) => ({
          sceneId: entry.scene.id,
          sceneFrame: frame,
          frame: entry.startFrame + frame,
        }));
    });
    writeFileSync(
      resolve(directory, name + "-review-frames.json"),
      JSON.stringify(reviewFrames, null, 2),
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
