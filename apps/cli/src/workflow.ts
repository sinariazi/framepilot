import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  CreativeBriefSchema,
  IdSchema,
  StoryboardSchema,
  ThemeSchema,
  type VideoManifest,
} from "@framepilot/schemas";
import { compileSilentTimeline } from "@framepilot/timeline";
import {
  COMPONENT_VERSION,
  validateRenderManifest,
} from "@framepilot/video/contracts";

export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

export type Command =
  | { kind: "help" }
  | { kind: "generate"; runId: string; briefFile: string; themeFile: string }
  | { kind: "validate" | "render"; runId: string };

export function parseCommand(args: readonly string[]): Command {
  if (
    !args.length ||
    (args.length === 1 && ["--help", "-h", "help"].includes(args[0]!))
  )
    return { kind: "help" };
  const [kind, runId, ...rest] = args;
  if (!IdSchema.safeParse(runId).success)
    throw new CliError(
      "A valid run ID is required (1–64 letters, digits, underscores or hyphens, starting with a letter or digit).",
    );
  if (
    kind === "generate" &&
    rest.length <= 2 &&
    rest.every((value) => !value.startsWith("-"))
  )
    return {
      kind,
      runId: runId!,
      briefFile: rest[0] ?? "examples/creative-brief.json",
      themeFile: rest[1] ?? "examples/theme.json",
    };
  if (kind === "validate" && rest.length === 0) return { kind, runId: runId! };
  if (kind === "render" && rest.length === 1 && rest[0] === "--approve")
    return { kind, runId: runId! };
  throw new CliError(
    "Invalid command. Render requires an explicit --approve after reviewing the storyboard. Use --help.",
  );
}

export function runDirectory(root: string, runId: string): string {
  if (!IdSchema.safeParse(runId).success) throw new CliError("Invalid run ID.");
  return resolve(root, "data", "cli", runId);
}

export function readJson(path: string, label: string): unknown {
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error();
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    throw new CliError(
      "Unable to read " + label + " as a JSON file (maximum 2 MiB).",
    );
  }
}

export function checkedInputs(briefInput: unknown, themeInput: unknown) {
  const brief = CreativeBriefSchema.safeParse(briefInput);
  const theme = ThemeSchema.safeParse(themeInput);
  if (!brief.success) throw new CliError("Invalid creative brief.");
  if (!theme.success) throw new CliError("Invalid theme.");
  if (brief.data.themeId !== theme.data.id)
    throw new CliError("Brief theme ID must match the selected theme.");
  return { brief: brief.data, theme: theme.data };
}

export const sha256 = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

export function prepareRender(
  runId: string,
  storyboardInput: unknown,
  themeInput: unknown,
) {
  const storyboard = StoryboardSchema.safeParse(storyboardInput);
  const theme = ThemeSchema.safeParse(themeInput);
  if (!storyboard.success)
    throw new CliError(
      "Invalid storyboard: " +
        storyboard.error.issues
          .map((issue) => issue.path.join(".") + " (" + issue.code + ")")
          .slice(0, 5)
          .join("; "),
    );
  if (!theme.success) throw new CliError("Invalid theme.");
  const storyboardHash = sha256(JSON.stringify(storyboard.data));
  const themeHash = sha256(JSON.stringify(theme.data));
  const manifest = validateRenderManifest(
    compileSilentTimeline(storyboard.data, theme.data, {
      manifestId: runId,
      projectId: runId,
      revisionId: "reviewed-" + sha256(storyboardHash + themeHash).slice(0, 20),
      componentVersion: COMPONENT_VERSION,
      seed: 42,
    }),
  );
  // The exact serialized props passed to the renderer are the reviewed snapshot.
  const propsJson = JSON.stringify({ manifest }, null, 2) + "\n";
  return {
    manifest,
    storyboardHash,
    themeHash,
    propsHash: sha256(propsJson),
    propsJson,
  };
}

export function verifyProbe(
  input: unknown,
  manifest: Pick<VideoManifest, "format" | "durationInFrames">,
) {
  if (!input || typeof input !== "object")
    throw new CliError("Invalid ffprobe response.");
  const report = input as {
    streams?: unknown;
    format?: { duration?: unknown };
  };
  if (!Array.isArray(report.streams) || report.streams.length !== 1)
    throw new CliError("Expected exactly one silent video stream.");
  const video = report.streams[0] as {
    codec_type?: unknown;
    codec_name?: unknown;
    width?: unknown;
    height?: unknown;
    avg_frame_rate?: unknown;
    nb_frames?: unknown;
  } | null;
  const fps = manifest.format.fps;
  if (
    !video ||
    video.codec_type !== "video" ||
    video.codec_name !== "h264" ||
    video.width !== manifest.format.width ||
    video.height !== manifest.format.height
  )
    throw new CliError("Video codec or dimensions do not match the manifest.");
  const rate =
    typeof video.avg_frame_rate === "string"
      ? /^(\d+)\/(\d+)$/.exec(video.avg_frame_rate)
      : null;
  if (
    !rate ||
    Number(rate[2]) <= 0 ||
    Number(rate[1]) !== fps * Number(rate[2])
  )
    throw new CliError("Video FPS does not match the manifest.");
  if (
    typeof video.nb_frames !== "string" ||
    !/^\d+$/.test(video.nb_frames) ||
    Number(video.nb_frames) !== manifest.durationInFrames
  )
    throw new CliError("Video frame count does not match the manifest.");
  const seconds =
    typeof report.format?.duration === "string"
      ? Number(report.format.duration)
      : NaN;
  // MP4 timestamps can differ from frame duration by a small container rounding.
  if (
    !Number.isFinite(seconds) ||
    Math.abs(seconds - manifest.durationInFrames / fps) > 0.002
  )
    throw new CliError("Video duration does not match the manifest.");
  return {
    codec: "h264",
    width: manifest.format.width,
    height: manifest.format.height,
    fps,
    frames: manifest.durationInFrames,
    durationSec: seconds,
  };
}
