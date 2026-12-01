import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIMITS, type Asset } from "@framepilot/schemas";
import { MAX_ASSET_BYTES, hasMediaSignature } from "./store.ts";
import { inspectPcmWav } from "./wav.ts";
import type { AudioDescription, ProducedMedia } from "./types.ts";

export const NARRATION_SAMPLE_RATE = 24000;
export const TARGET_PEAK_DBFS = -3;
const MAX_GAIN_DB = 12;
const MAX_JOIN_INPUTS = 32;
const MAX_DURATION_MS = LIMITS.maxVideoSeconds * 1000;
const run = promisify(execFile);
const formats = {
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
  "audio/mp4": "mov",
  "audio/ogg": "ogg",
  "video/mp4": "mov",
} as const;
export type ProbeMime = keyof typeof formats;
type LocalMediaFormat = (typeof formats)[ProbeMime];

// Inputs are repository-created local paths. Force a supported demuxer and
// explicitly disable MOV/MP4 external track references, including local aliases.
export function localMediaInputOptions(format: LocalMediaFormat): string[] {
  if (!Object.values(formats).includes(format))
    throw new MediaProcessError("INVALID_INPUT", "Unsupported local media format.");
  return [
    "-protocol_whitelist", "file",
    "-f", format,
    ...(format === "mov" ? ["-enable_drefs", "0", "-use_absolute_path", "0"] : []),
  ];
}

export class MediaProcessError extends Error {
  constructor(
    readonly code:
      | "INVALID_INPUT"
      | "UNAVAILABLE"
      | "ABORTED"
      | "TIMEOUT"
      | "PROCESS_FAILED"
      | "INVALID_OUTPUT"
      | "IO",
    message: string,
  ) {
    super(message);
    this.name = "MediaProcessError";
  }
}

export interface MediaProcessOptions {
  ffmpegPath: string;
  ffprobePath: string;
  timeoutMs?: number;
}

export type MediaProbe =
  | {
      kind: "audio";
      codec: string;
      durationMs: number;
      sampleRate: number;
      channels: number;
    }
  | {
      kind: "video";
      codec: string;
      durationMs: number;
      width: number;
      height: number;
      fps: number;
      audioStreams: number;
    };

function positive(value: unknown, max: number): number {
  const n =
    typeof value === "number" ||
    (typeof value === "string" && /^\d+(\.\d+)?$/.test(value))
      ? Number(value)
      : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > max)
    throw new MediaProcessError("INVALID_OUTPUT", "Invalid media metadata.");
  return n;
}
function integer(value: unknown, max: number): number {
  const n = positive(value, max);
  if (!Number.isInteger(n))
    throw new MediaProcessError(
      "INVALID_OUTPUT",
      "Invalid integer media metadata.",
    );
  return n;
}
function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new MediaProcessError("INVALID_OUTPUT", "Invalid ffprobe metadata.");
  return input as Record<string, unknown>;
}

export function parseMediaProbe(input: unknown, mime: ProbeMime): MediaProbe {
  const report = object(input);
  const format = object(report.format);
  const durationMs = Math.ceil(
    positive(format.duration, MAX_DURATION_MS / 1000) * 1000,
  );
  if (
    !Array.isArray(report.streams) ||
    !report.streams.length ||
    report.streams.length > 16
  )
    throw new MediaProcessError(
      "INVALID_OUTPUT",
      "Missing or excessive media streams.",
    );
  const streams = report.streams.map(object);
  const audio = streams.filter((stream) => stream.codec_type === "audio");
  const video = streams.filter((stream) => stream.codec_type === "video");
  const isVideo = mime === "video/mp4";
  if (
    isVideo
      ? video.length !== 1 || streams.length !== audio.length + 1
      : audio.length !== 1 || streams.length !== 1
  )
    throw new MediaProcessError(
      "INVALID_OUTPUT",
      "Unexpected media stream layout.",
    );
  const stream = (isVideo ? video : audio)[0]!;
  if (
    typeof stream.codec_name !== "string" ||
    !/^[a-zA-Z0-9_]{1,64}$/.test(stream.codec_name)
  )
    throw new MediaProcessError("INVALID_OUTPUT", "Missing codec metadata.");
  if (isVideo) {
    const ratio =
      typeof stream.avg_frame_rate === "string"
        ? /^(\d+)\/(\d+)$/.exec(stream.avg_frame_rate)
        : null;
    const fps = ratio
      ? positive(Number(ratio[1]) / Number(ratio[2]), 240)
      : positive(undefined, 240);
    return {
      kind: "video",
      codec: stream.codec_name,
      durationMs,
      width: integer(stream.width, 8192),
      height: integer(stream.height, 8192),
      fps,
      audioStreams: audio.length,
    };
  }
  return {
    kind: "audio",
    codec: stream.codec_name,
    durationMs,
    sampleRate: integer(stream.sample_rate, 384000),
    channels: integer(stream.channels, 32),
  };
}

export function peakGainDb(peak: number): number {
  if (!Number.isInteger(peak) || peak < 0 || peak > 32768)
    throw new MediaProcessError("INVALID_INPUT", "Invalid PCM peak.");
  if (peak === 0) return 0;
  return Math.min(
    MAX_GAIN_DB,
    TARGET_PEAK_DBFS - 20 * Math.log10(peak / 32768),
  );
}

function checkSignal(signal?: AbortSignal) {
  if (signal?.aborted)
    throw new MediaProcessError("ABORTED", "Media processing cancelled.");
}

function snapshot(bytes: Uint8Array, mime: ProbeMime): Buffer {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength < 1 ||
    bytes.byteLength > MAX_ASSET_BYTES ||
    !Object.hasOwn(formats, mime) ||
    !hasMediaSignature(bytes, mime)
  )
    throw new MediaProcessError(
      "INVALID_INPUT",
      "Invalid, unsupported or oversized media.",
    );
  return Buffer.from(bytes);
}

export class FFmpegMediaProcessor {
  private readonly timeoutMs: number;
  constructor(private readonly options: MediaProcessOptions) {
    this.timeoutMs = options.timeoutMs ?? 120000;
    if (
      !options.ffmpegPath.trim() ||
      !options.ffprobePath.trim() ||
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 1000 ||
      this.timeoutMs > 900000
    )
      throw new MediaProcessError(
        "INVALID_INPUT",
        "Invalid FFmpeg configuration.",
      );
  }

  private async execute(
    binary: string,
    args: string[],
    signal?: AbortSignal,
  ): Promise<string> {
    checkSignal(signal);
    try {
      const result = await run(binary, args, {
        encoding: "utf8",
        signal,
        timeout: this.timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      });
      checkSignal(signal);
      return result.stdout;
    } catch (error) {
      checkSignal(signal);
      const info = error as {
        code?: string;
        killed?: boolean;
        signal?: string;
      };
      if (info.code === "ENOENT" || info.code === "EACCES")
        throw new MediaProcessError(
          "UNAVAILABLE",
          "FFmpeg or ffprobe executable is unavailable.",
        );
      if (info.killed && info.signal === "SIGKILL")
        throw new MediaProcessError("TIMEOUT", "Media subprocess timed out.");
      throw new MediaProcessError(
        "PROCESS_FAILED",
        "Media subprocess failed. Check media validity and configured executables.",
      );
    }
  }

  private async probePath(
    path: string,
    mime: ProbeMime,
    signal?: AbortSignal,
  ): Promise<MediaProbe> {
    const stdout = await this.execute(
      this.options.ffprobePath,
      [
        "-v",
        "error",
        ...localMediaInputOptions(formats[mime]),
        "-show_entries",
        "stream=codec_type,codec_name,sample_rate,channels,width,height,avg_frame_rate:format=duration",
        "-of",
        "json",
        path,
      ],
      signal,
    );
    let report: unknown;
    try {
      report = JSON.parse(stdout) as unknown;
    } catch {
      throw new MediaProcessError("INVALID_OUTPUT", "Invalid ffprobe JSON.");
    }
    return parseMediaProbe(report, mime);
  }

  private async withTemp<T>(
    operation: (dir: string) => Promise<T>,
  ): Promise<T> {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-ffmpeg-"));
    try {
      return await operation(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async probe(
    bytes: Uint8Array,
    mime: ProbeMime,
    signal?: AbortSignal,
  ): Promise<MediaProbe> {
    checkSignal(signal);
    const input = snapshot(bytes, mime);
    return this.withTemp(async (dir) => {
      const path = join(dir, "input");
      await writeFile(path, input, { mode: 0o600, flag: "wx" });
      return this.probePath(path, mime, signal);
    });
  }

  private async readWav(path: string) {
    try {
      const info = await stat(path);
      if (!info.isFile() || info.size < 44 || info.size > MAX_ASSET_BYTES)
        throw new Error();
      const bytes = await readFile(path);
      const pcm = inspectPcmWav(bytes);
      if (pcm.sampleRate !== NARRATION_SAMPLE_RATE) throw new Error();
      return { bytes, pcm };
    } catch {
      throw new MediaProcessError(
        "INVALID_OUTPUT",
        "Invalid or oversized normalized PCM WAV.",
      );
    }
  }

  private audioOutput(path: string): string[] {
    return [
      "-vn",
      "-sn",
      "-dn",
      "-ar",
      String(NARRATION_SAMPLE_RATE),
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      "-map_metadata",
      "-1",
      "-fs",
      String(MAX_ASSET_BYTES),
      "-f",
      "wav",
      path,
    ];
  }

  private async checkedOutput(
    path: string,
    expectedFrames: number,
    signal?: AbortSignal,
  ) {
    const output = await this.readWav(path);
    const probe = await this.probePath(path, "audio/wav", signal);
    if (
      output.pcm.frames !== expectedFrames ||
      probe.kind !== "audio" ||
      probe.codec !== "pcm_s16le" ||
      probe.channels !== 1 ||
      probe.sampleRate !== NARRATION_SAMPLE_RATE ||
      Math.abs(probe.durationMs - output.pcm.durationMs) > 1
    )
      throw new MediaProcessError(
        "INVALID_OUTPUT",
        "Normalized audio metadata or sample count mismatch.",
      );
    return output;
  }

  async normalize(
    bytes: Uint8Array,
    mime: Exclude<ProbeMime, "video/mp4">,
    signal?: AbortSignal,
  ): Promise<ProducedMedia<AudioDescription>> {
    checkSignal(signal);
    if (mime === ("video/mp4" as ProbeMime))
      throw new MediaProcessError("INVALID_INPUT", "Audio input required.");
    const input = snapshot(bytes, mime);
    return this.withTemp(async (dir) => {
      const source = join(dir, "input");
      const first = join(dir, "resampled.wav");
      const output = join(dir, "normalized.wav");
      await writeFile(source, input, { mode: 0o600, flag: "wx" });
      const probe = await this.probePath(source, mime, signal);
      if (probe.kind !== "audio")
        throw new MediaProcessError("INVALID_INPUT", "Audio input required.");
      // Reject silent truncation from the output size bound.
      if (
        (probe.durationMs * NARRATION_SAMPLE_RATE * 2) / 1000 + 4096 >
        MAX_ASSET_BYTES
      )
        throw new MediaProcessError(
          "INVALID_INPUT",
          "Audio is too long for bounded PCM output.",
        );
      const base = [
        "-nostdin",
        "-hide_banner",
        "-v",
        "error",
        "-xerror",
        "-n",
      ];
      await this.execute(
        this.options.ffmpegPath,
        [
          ...base,
          "-err_detect",
          "explode",
          ...localMediaInputOptions(formats[mime]),
          "-i",
          source,
          "-map",
          "0:a:0",
          ...this.audioOutput(first),
        ],
        signal,
      );
      const resampled = await this.readWav(first);
      // Container timing can include codec padding. Reject gross truncation.
      if (Math.abs(resampled.pcm.durationMs - probe.durationMs) > 100)
        throw new MediaProcessError(
          "INVALID_OUTPUT",
          "Decoded duration differs from probed duration.",
        );
      const gain = peakGainDb(resampled.pcm.peak);
      await this.execute(
        this.options.ffmpegPath,
        [
          ...base,
          ...localMediaInputOptions("wav"),
          "-i",
          first,
          "-map",
          "0:a:0",
          "-af",
          "volume=" + gain.toFixed(6) + "dB",
          ...this.audioOutput(output),
        ],
        signal,
      );
      const checked = await this.checkedOutput(
        output,
        resampled.pcm.frames,
        signal,
      );
      if (
        checked.pcm.peak >
        Math.ceil(32768 * 10 ** (TARGET_PEAK_DBFS / 20)) + 2
      )
        throw new MediaProcessError(
          "INVALID_OUTPUT",
          "Normalized peak exceeds target.",
        );
      return {
        bytes: checked.bytes,
        description: {
          kind: "audio",
          mimeType: "audio/wav",
          durationMs: checked.pcm.durationMs,
          provenance: {
            source: "generated",
            provider: "ffmpeg-peak-normalize-v1",
          },
        },
      };
    });
  }

  async concatenate(
    inputs: readonly Uint8Array[],
    signal?: AbortSignal,
  ): Promise<ProducedMedia<AudioDescription>> {
    checkSignal(signal);
    if (
      !inputs.length ||
      inputs.length > MAX_JOIN_INPUTS ||
      inputs.reduce((sum, bytes) => sum + bytes.byteLength, 0) > MAX_ASSET_BYTES
    )
      throw new MediaProcessError(
        "INVALID_INPUT",
        "Concatenation input count or size exceeds limits.",
      );
    let frames = 0;
    const copies = inputs.map((bytes) => {
      const copy = snapshot(bytes, "audio/wav");
      try {
        const pcm = inspectPcmWav(copy);
        if (pcm.sampleRate !== NARRATION_SAMPLE_RATE) throw new Error();
        frames += pcm.frames;
      } catch {
        throw new MediaProcessError(
          "INVALID_INPUT",
          "Concatenation requires 24 kHz mono 16-bit PCM WAV.",
        );
      }
      return copy;
    });
    if (
      frames * 2 + 4096 > MAX_ASSET_BYTES ||
      (frames * 1000) / NARRATION_SAMPLE_RATE > MAX_DURATION_MS
    )
      throw new MediaProcessError(
        "INVALID_INPUT",
        "Combined audio exceeds limits.",
      );
    return this.withTemp(async (dir) => {
      const args = ["-nostdin", "-hide_banner", "-v", "error", "-xerror", "-n"];
      for (const [index, bytes] of copies.entries()) {
        const path = join(dir, "input-" + index + ".wav");
        await writeFile(path, bytes, { mode: 0o600, flag: "wx" });
        args.push(...localMediaInputOptions("wav"), "-i", path);
      }
      const output = join(dir, "joined.wav");
      if (copies.length === 1) args.push("-map", "0:a:0");
      else
        args.push(
          "-filter_complex",
          copies.map((_, index) => "[" + index + ":a:0]").join("") +
            "concat=n=" +
            copies.length +
            ":v=0:a=1[out]",
          "-map",
          "[out]",
        );
      await this.execute(
        this.options.ffmpegPath,
        [...args, ...this.audioOutput(output)],
        signal,
      );
      const checked = await this.checkedOutput(output, frames, signal);
      return {
        bytes: checked.bytes,
        description: {
          kind: "audio",
          mimeType: "audio/wav",
          durationMs: checked.pcm.durationMs,
          provenance: { source: "generated", provider: "ffmpeg-concat-v1" },
        },
      };
    });
  }
}

export function audioProbeMime(asset: Asset): Exclude<ProbeMime, "video/mp4"> {
  if (asset.kind !== "audio")
    throw new MediaProcessError("INVALID_INPUT", "Expected an audio asset.");
  return asset.mimeType;
}
