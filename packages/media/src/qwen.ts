import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { LIMITS } from "@framepilot/schemas";
import { SpeechError } from "./kokoro.ts";
import { MAX_ASSET_BYTES } from "./store.ts";
import type {
  AudioDescription,
  ProducedMedia,
  SpeechProvider,
  SpeechRequest,
} from "./types.ts";
import { inspectPcmWav } from "./wav.ts";

export const QWEN_ID = "qwen3-tts-1.7b-base-4bit-mlx-v1";
export const QWEN_VOICE = "sina_clone_v1";
export const QWEN_SNAPSHOT = "37e955a1deb861c088ae5f3a67043185f3d1a60c";
export const QWEN_REFERENCE_SHA256 =
  "a6002dc2acdf4fc1b67945234110bc7a3313b7aaa4749f216fbbeee8d2794e78";

export interface QwenOptions {
  pythonPath: string;
  scriptPath: string;
  modelPath: string;
  referencePath: string;
  timeoutMs?: number;
}

export function validateQwenRequest(request: SpeechRequest) {
  if (
    typeof request.text !== "string" ||
    !request.text.trim() ||
    request.text.length > LIMITS.maxNarrationChars ||
    !["en", "en-us"].includes(request.language.toLowerCase()) ||
    request.voiceId !== QWEN_VOICE ||
    (request.speed ?? 1) !== 1
  ) {
    throw new SpeechError(
      "INVALID_REQUEST",
      "Qwen requires its approved cloned voice, English, normal speed, and bounded narration.",
    );
  }
  return { text: request.text };
}

const run = promisify(execFile);

// The caller owns job scheduling and durable scene checkpoints. A batch
// completes entirely before the caller starts Whisper or another heavy job.
export class QwenSpeechProvider implements SpeechProvider {
  readonly id = QWEN_ID;
  private readonly timeoutMs: number;

  constructor(private readonly options: QwenOptions) {
    if (
      ![
        options.pythonPath,
        options.scriptPath,
        options.modelPath,
        options.referencePath,
      ].every(isAbsolute) ||
      basename(options.modelPath) !== QWEN_SNAPSHOT
    ) {
      throw new SpeechError(
        "INVALID_REQUEST",
        "Qwen requires absolute paths and its qualified snapshot.",
      );
    }
    this.timeoutMs = options.timeoutMs ?? 900000;
    if (
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 1000 ||
      this.timeoutMs > 900000
    ) {
      throw new SpeechError(
        "INVALID_REQUEST",
        "Invalid Qwen synthesis timeout.",
      );
    }
  }

  async synthesize(
    request: SpeechRequest,
  ): Promise<ProducedMedia<AudioDescription>> {
    return (await this.synthesizeBatch([request], request.signal))[0]!;
  }

  async synthesizeBatch(
    requests: readonly SpeechRequest[],
    signal?: AbortSignal,
  ): Promise<ProducedMedia<AudioDescription>[]> {
    if (
      !requests.length ||
      requests.length > 120 ||
      requests.some((r) => r.signal && r.signal !== signal)
    ) {
      throw new SpeechError(
        "INVALID_REQUEST",
        "Invalid Qwen batch or conflicting cancellation signal.",
      );
    }
    const input = requests.map(validateQwenRequest);
    if (signal?.aborted)
      throw new SpeechError("ABORTED", "Qwen synthesis cancelled.");
    if (process.platform !== "darwin" || process.arch !== "arm64") {
      throw new SpeechError(
        "UNAVAILABLE",
        "Qwen requires native Apple Silicon.",
      );
    }
    try {
      for (const path of [
        this.options.pythonPath,
        this.options.scriptPath,
        this.options.referencePath,
      ]) {
        if (!(await stat(path)).isFile()) throw new Error();
      }
      if (!(await stat(this.options.modelPath)).isDirectory())
        throw new Error();
      if (
        createHash("sha256")
          .update(await readFile(this.options.referencePath))
          .digest("hex") !== QWEN_REFERENCE_SHA256
      )
        throw new Error();
    } catch {
      throw new SpeechError(
        "UNAVAILABLE",
        "Qwen runtime, qualified snapshot or approved reference is missing or changed.",
      );
    }
    const dir = await mkdtemp(join(tmpdir(), "framepilot-qwen-"));
    try {
      const inputPath = join(dir, "request.json");
      await writeFile(inputPath, JSON.stringify(input), {
        mode: 0o600,
        flag: "wx",
      });
      try {
        await run(
          this.options.pythonPath,
          [
            this.options.scriptPath,
            this.options.modelPath,
            this.options.referencePath,
            inputPath,
            dir,
          ],
          {
            signal,
            timeout: this.timeoutMs,
            killSignal: "SIGKILL",
            maxBuffer: 1024 * 1024,
            env: {
              ...process.env,
              HF_HUB_OFFLINE: "1",
              TRANSFORMERS_OFFLINE: "1",
              HF_HUB_DISABLE_TELEMETRY: "1",
            },
          },
        );
      } catch (error) {
        if (signal?.aborted)
          throw new SpeechError("ABORTED", "Qwen synthesis cancelled.");
        const info = error as {
          killed?: boolean;
          signal?: string;
          code?: string;
        };
        if (info.killed && info.signal === "SIGKILL")
          throw new SpeechError("TIMEOUT", "Qwen synthesis timed out.");
        if (info.code === "ENOENT" || info.code === "EACCES")
          throw new SpeechError("UNAVAILABLE", "Unable to start Qwen runtime.");
        throw new SpeechError(
          "SYNTHESIS_FAILED",
          "Qwen failed or exceeded its host resource budget.",
        );
      }
      const output: ProducedMedia<AudioDescription>[] = [];
      let totalBytes = 0;
      for (let i = 0; i < input.length; i++) {
        if (signal?.aborted)
          throw new SpeechError("ABORTED", "Qwen synthesis cancelled.");
        try {
          const path = join(dir, String(i).padStart(3, "0") + ".wav");
          const file = await stat(path);
          totalBytes += file.size;
          if (
            !file.isFile() ||
            file.size > MAX_ASSET_BYTES ||
            totalBytes > MAX_ASSET_BYTES
          )
            throw new Error();
          const bytes = await readFile(path);
          const info = inspectPcmWav(bytes);
          if (
            info.sampleRate !== 24000 ||
            info.peak === 0 ||
            info.peak >= 32767
          )
            throw new Error();
          output.push({
            bytes,
            description: {
              kind: "audio",
              mimeType: "audio/wav",
              durationMs: info.durationMs,
              provenance: { source: "generated", provider: QWEN_ID },
            },
          });
        } catch {
          throw new SpeechError(
            "INVALID_AUDIO",
            "Qwen did not produce bounded, non-silent, unclipped 24 kHz mono PCM WAV.",
          );
        }
      }
      return output;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
