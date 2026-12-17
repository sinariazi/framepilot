import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { narratedRenderDeadlines, type VideoManifest } from "@framepilot/schemas";

type Timeline = Pick<VideoManifest, "format" | "durationInFrames">;
type MasterConfig = { ffmpegPath: string; ffprobePath: string };
const digest = /^[a-f0-9]{64}$/;
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Missing audio mastering receipt.");
  return value as Record<string, unknown>;
}
function loudness(value: unknown) {
  const data = record(value);
  for (const key of ["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"]) {
    const field = data[key];
    if (typeof field !== "string" || !field.trim() || !Number.isFinite(Number(field)))
      throw new Error("Invalid measured loudness receipt.");
  }
  return { integrated: Number(data.input_i), truePeak: Number(data.input_tp) };
}

// Used by both the canonical export producer and the worker publication gate.
export function checkedAudioMastering(value: unknown, manifest: Timeline, fileHash?: string) {
  const receipt = record(value);
  loudness(receipt.before);
  const after = loudness(receipt.after);
  if (
    receipt.policy !== "narration-master-v1" ||
    receipt.targetLufs !== -16 || receipt.filterTruePeakDbtp !== -2 ||
    receipt.frames !== manifest.durationInFrames || receipt.fps !== manifest.format.fps ||
    receipt.sampleRate !== 48000 || (receipt.channels !== 1 && receipt.channels !== 2) ||
    receipt.samples !== manifest.durationInFrames * 48000 / manifest.format.fps ||
    typeof receipt.pictureSha256 !== "string" || !digest.test(receipt.pictureSha256) ||
    typeof receipt.videoSha256 !== "string" || !digest.test(receipt.videoSha256) ||
    (fileHash !== undefined && receipt.videoSha256 !== fileHash) ||
    Math.abs(after.integrated + 16) > 1 || after.truePeak > -1
  ) throw new Error("Audio mastering policy, timeline or artifact binding mismatch.");
  return receipt;
}

export function masterNarratedExport(root: string, source: string, output: string, manifest: Timeline, config: MasterConfig) {
  const timeout = narratedRenderDeadlines(manifest.durationInFrames).decodeMs;
  // Python is already installed in the runtime image. The shared core uses
  // only stdlib and the configured local FFmpeg/FFprobe; no model or new tool.
  // Descendants stay in the existing worker watchdog's process group.
  const result = spawnSync("python3", [
    "-B", resolve(root, "packages/video/python/framepilot_video/audio_mastering.py"),
    source, output, "--frames", String(manifest.durationInFrames),
    "--fps", String(manifest.format.fps), "--width", String(manifest.format.width),
    "--height", String(manifest.format.height),
    "--ffmpeg=" + config.ffmpegPath, "--ffprobe=" + config.ffprobePath,
    "--timeout", String(Math.floor(timeout / 1000)),
  ], { encoding: "utf8", timeout: timeout + 5000, killSignal: "SIGKILL", maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0)
    throw new Error("Narrated audio mastering failed: " + (result.stderr ?? "").slice(-1000));
  return checkedAudioMastering(JSON.parse(result.stdout) as unknown, manifest);
}
