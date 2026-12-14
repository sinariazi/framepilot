import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { createHash } from "node:crypto";
import { AssetSchema, LIMITS, type Caption } from "@framepilot/schemas";
import { MAX_ASSET_BYTES } from "./store.ts";
import { inspectPcmWav } from "./wav.ts";
import { localMediaInputOptions } from "./ffmpeg.ts";
import { CaptionError, parseWhisperCaptions } from "./captions.ts";
import type { AlignmentRequest, CaptionProvider } from "./types.ts";

const run = promisify(execFile);
export const WHISPER_ID = "whisper-cpp-base.en";
export const WHISPER_SMALL_ID = "whisper-cpp-small.en";
export interface WhisperOptions {
  whisperPath: string;
  ffmpegPath: string;
  modelPath: string;
  modelVariant?: "base.en" | "small.en";
  timeoutMs?: number;
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted)
    throw new CaptionError("ABORTED", "Caption generation cancelled.");
}

export class WhisperCaptionProvider implements CaptionProvider {
  readonly id: typeof WHISPER_ID | typeof WHISPER_SMALL_ID;
  private readonly timeoutMs: number;
  constructor(private readonly options: WhisperOptions) {
    this.id =
      options.modelVariant === "small.en" ? WHISPER_SMALL_ID : WHISPER_ID;
    this.timeoutMs = options.timeoutMs ?? 120000;
    if (
      !options.whisperPath.trim() ||
      !options.ffmpegPath.trim() ||
      !isAbsolute(options.modelPath) ||
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 1000 ||
      this.timeoutMs > 900000
    )
      throw new CaptionError("INVALID_INPUT", "Invalid Whisper configuration.");
  }

  private async execute(binary: string, args: string[], signal?: AbortSignal) {
    checkAbort(signal);
    try {
      await run(binary, args, {
        signal,
        timeout: this.timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
      checkAbort(signal);
    } catch (error) {
      checkAbort(signal);
      const info = error as {
        code?: string;
        killed?: boolean;
        signal?: string;
      };
      if (info.code === "ENOENT" || info.code === "EACCES")
        throw new CaptionError(
          "UNAVAILABLE",
          "Whisper or FFmpeg executable is unavailable.",
        );
      if (info.killed && info.signal === "SIGKILL")
        throw new CaptionError("TIMEOUT", "Caption subprocess timed out.");
      throw new CaptionError(
        "PROCESS_FAILED",
        "Caption subprocess failed. Check local Whisper model and executable.",
      );
    }
  }

  async align(request: AlignmentRequest): Promise<Caption[]> {
    checkAbort(request.signal);
    if (
      !["en", "en-us"].includes(request.language.toLowerCase()) ||
      !request.transcript.trim() ||
      request.transcript.length > LIMITS.maxNarrationChars
    )
      throw new CaptionError(
        "INVALID_INPUT",
        "English narration is required by the initial caption provider.",
      );
    const parsed = AssetSchema.safeParse(request.audio.asset);
    const bytes = request.audio.bytes;
    if (
      !parsed.success ||
      parsed.data.kind !== "audio" ||
      parsed.data.mimeType !== "audio/wav" ||
      !(bytes instanceof Uint8Array) ||
      bytes.byteLength > MAX_ASSET_BYTES ||
      bytes.byteLength !== parsed.data.sizeBytes
    )
      throw new CaptionError(
        "INVALID_INPUT",
        "A verified PCM WAV audio asset is required.",
      );
    const snapshot = Buffer.from(bytes);
    let pcm: ReturnType<typeof inspectPcmWav>;
    try {
      pcm = inspectPcmWav(snapshot);
    } catch {
      throw new CaptionError("INVALID_INPUT", "Invalid PCM WAV.");
    }
    if (
      pcm.peak === 0 ||
      pcm.durationMs !== parsed.data.durationMs ||
      createHash("sha256").update(snapshot).digest("hex") !== parsed.data.sha256
    )
      throw new CaptionError(
        "INVALID_INPUT",
        "Audio content is silent or does not match asset metadata.",
      );
    try {
      if (!(await stat(this.options.modelPath)).isFile()) throw new Error();
    } catch {
      throw new CaptionError(
        "UNAVAILABLE",
        "Whisper model is missing. Follow docs/caption-alignment.md.",
      );
    }
    const dir = await mkdtemp(join(tmpdir(), "framepilot-captions-"));
    try {
      const input = join(dir, "source.wav");
      const wav = join(dir, "whisper.wav");
      const output = join(dir, "captions");
      await writeFile(input, snapshot, { mode: 0o600, flag: "wx" });
      await this.execute(
        this.options.ffmpegPath,
        [
          "-nostdin",
          "-hide_banner",
          "-v",
          "error",
          "-xerror",
          "-n",
          ...localMediaInputOptions("wav"),
          "-i",
          input,
          "-map",
          "0:a:0",
          "-ar",
          "16000",
          "-ac",
          "1",
          "-c:a",
          "pcm_s16le",
          "-f",
          "wav",
          wav,
        ],
        request.signal,
      );
      const converted = await stat(wav);
      if (converted.size > MAX_ASSET_BYTES)
        throw new CaptionError(
          "INVALID_INPUT",
          "Converted audio exceeds size limit.",
        );
      const convertedPcm = inspectPcmWav(await readFile(wav));
      if (
        convertedPcm.sampleRate !== 16000 ||
        Math.abs(convertedPcm.durationMs - pcm.durationMs) > 1
      )
        throw new CaptionError(
          "INVALID_INPUT",
          "Audio conversion changed duration unexpectedly.",
        );
      await this.execute(
        this.options.whisperPath,
        [
          "-m",
          this.options.modelPath,
          "-f",
          wav,
          "-l",
          "en",
          "-t",
          "4",
          "-ml",
          "64",
          "-sow",
          "-oj",
          "-of",
          output,
        ],
        request.signal,
      );
      const path = output + ".json";
      let report: unknown;
      try {
        const info = await stat(path);
        if (!info.isFile() || info.size > 2 * 1024 * 1024) throw new Error();
        report = JSON.parse(await readFile(path, "utf8")) as unknown;
      } catch {
        throw new CaptionError(
          "INVALID_CUES",
          "Missing or invalid Whisper JSON output.",
        );
      }
      checkAbort(request.signal);
      if (this.id === WHISPER_SMALL_ID) {
        const model = (
          report as {
            model?: { type?: unknown; multilingual?: unknown };
          } | null
        )?.model;
        if (model?.type !== "small" || model.multilingual !== false)
          throw new CaptionError(
            "INVALID_CUES",
            "Unexpected Whisper Small English model identity.",
          );
      }
      return parseWhisperCaptions(report, pcm.durationMs);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
