import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BrandPresetSchema,
  ObjectDiagramPropsSchema,
  StoryboardSchema,
  ThemeSchema,
  VideoManifestSchema,
  type Scene,
  type VideoFormat,
} from "@framepilot/schemas";
import {
  compileBrandRenderPlan,
  compileSilentTimeline,
} from "@framepilot/timeline";
import agent from "../../../examples/object-diagram-agent.json";
import distributed from "../../../examples/object-diagram-distributed.json";
import legacy from "../../../examples/registry/diagram.json";
import themeInput from "../../../examples/theme.json";
import presetInput from "../../../examples/brand-preset.json";

const root = realpathSync(fileURLToPath(new URL("../../..", import.meta.url)));
const out = realpathSync(process.env.FP056_OUTPUT ?? "");
assert.equal(dirname(out), realpathSync(resolve(root, "tmp")));
assert.match(basename(out), /^fp056-slice5b-[a-zA-Z0-9_-]+$/);

const duration = 3;
const samples = duration * 24000;
const wav = Buffer.alloc(44 + samples * 2);
wav.write("RIFF", 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(24000, 24);
wav.writeUInt32LE(48000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(samples * 2, 40);
const assetId = "fp056-silent-caption-fixture";
const publicDir = join(out, "public");
mkdirSync(join(publicDir, "narration"), { recursive: true });
writeFileSync(join(publicDir, "narration", assetId + ".wav"), wav);

const asset = {
  schemaVersion: 1,
  id: assetId,
  kind: "audio",
  mimeType: "audio/wav",
  durationMs: duration * 1000,
  sizeBytes: wav.length,
  sha256: createHash("sha256").update(wav).digest("hex"),
  createdAt: "2026-12-05T00:00:00Z",
  provenance: { source: "built-in" },
};
const preset = BrandPresetSchema.parse(presetInput);
const cases = [];
for (const orientation of ["landscape", "portrait"] as const) {
  const format: VideoFormat =
    orientation === "landscape"
      ? { width: 1920, height: 1080, fps: 30 }
      : { width: 1080, height: 1920, fps: 30 };
  const branded = orientation === "portrait";
  const theme = branded ? preset.theme : ThemeSchema.parse(themeInput);
  const name = branded ? "distributed" : "agent";
  const generated = StoryboardSchema.parse(
    JSON.parse(readFileSync(join(out, "ai-" + name + ".json"), "utf8")).result
      .data,
  );
  const candidate = generated.scenes.find((scene) => scene.id === "request");
  assert.ok(candidate?.type === "diagram");
  const candidateProps = ObjectDiagramPropsSchema.parse(candidate.props);
  const semantic = (id: string, input: unknown, narration: string): Scene => ({
    id,
    type: "diagram",
    estimatedDurationSec: duration,
    narration,
    props: ObjectDiagramPropsSchema.parse(input),
  });
  const board = StoryboardSchema.parse({
    schemaVersion: 1,
    title: "Semantic diagram qualification",
    themeId: theme.id,
    format,
    scenes: [
      semantic("agent", agent, "An agent calls tools and uses memory."),
      semantic(
        "distributed",
        distributed,
        "An API queues work for processing servers.",
      ),
      semantic("generated", candidateProps, "AI-generated diagram sample."),
      {
        ...legacy.manifest.scenes[0]!.scene,
        id: "legacy",
        estimatedDurationSec: duration,
      },
    ],
  });
  const silent = compileSilentTimeline(board, theme, {
    manifestId: "fp056-" + orientation,
    projectId: "fixture-project",
    revisionId: "fixture-revision",
    componentVersion: "0.1.0",
    seed: 42,
  });
  const manifest = VideoManifestSchema.parse({
    ...silent,
    assets: [asset],
    scenes: silent.scenes.map((entry) => ({
      ...entry,
      audioAssetId: assetId,
      audioDurationMs: duration * 1000,
      captions: [
        {
          id: "cue",
          startMs: 0,
          endMs: duration * 1000,
          text: entry.scene.narration,
        },
      ],
    })),
  });
  const plan = branded ? compileBrandRenderPlan(manifest, preset) : undefined;
  const props = plan
    ? { plan, captionMode: "burned-in" }
    : { manifest, captionMode: "burned-in" };
  const input = join(out, orientation + "-render.json");
  writeFileSync(input, JSON.stringify(props, null, 2) + "\n");
  const offset = plan?.introFrames ?? 0;
  cases.push({
    orientation,
    format,
    input,
    composition: plan ? "FramePilotBrand" : "FramePilot",
    frames: plan?.durationInFrames ?? manifest.durationInFrames,
    captures: manifest.scenes.map((entry) => ({
      id: entry.scene.id,
      frame: offset + entry.startFrame + entry.durationInFrames - 1,
    })),
    intermediate: offset + manifest.scenes[2]!.startFrame + 35,
  });
}
writeFileSync(
  join(out, "render-cases.json"),
  JSON.stringify(cases, null, 2) + "\n",
);
console.log("Prepared native-resolution captioned fixtures.");
