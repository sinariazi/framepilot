import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, dirname, basename } from "node:path";
import { LIMITS } from "@framepilot/schemas";
import { MAX_ASSET_BYTES } from "./store.ts";
import { inspectPcmWav } from "./wav.ts";
import type {
  AudioDescription,
  ProducedMedia,
  SpeechProvider,
  SpeechRequest,
} from "./types.ts";

export const KOKORO_ID = "kokoro-onnx-v1.0";
export const KOKORO_VOICES = ["af_sarah", "af_heart", "am_michael"] as const;
export function kokoroAdapterForVoice(
  legacyPath: string,
  voiceId: string,
): string {
  if (voiceId !== "am_michael") return legacyPath;
  if (basename(legacyPath) !== "kokoro_synthesize.py")
    throw new SpeechError(
      "INVALID_REQUEST",
      "Michael requires the canonical versioned Kokoro adapter.",
    );
  return join(dirname(legacyPath), "kokoro_synthesize_michael_v1.py");
}
export class SpeechError extends Error {
  constructor(
    readonly code:
      | "INVALID_REQUEST"
      | "UNAVAILABLE"
      | "ABORTED"
      | "TIMEOUT"
      | "SYNTHESIS_FAILED"
      | "INVALID_AUDIO",
    message: string,
  ) {
    super(message);
    this.name = "SpeechError";
  }
}

export function validateKokoroRequest(request: SpeechRequest) {
  const language = request.language.toLowerCase();
  const speed = request.speed ?? 1;
  if (
    typeof request.text !== "string" ||
    !request.text.trim() ||
    request.text.length > LIMITS.maxNarrationChars
  )
    throw new SpeechError(
      "INVALID_REQUEST",
      "Narration must contain 1–2400 characters.",
    );
  if (!["en", "en-us"].includes(language))
    throw new SpeechError(
      "INVALID_REQUEST",
      "This initial Kokoro adapter supports English (en or en-US) only.",
    );
  if (!KOKORO_VOICES.some((voice) => voice === request.voiceId))
    throw new SpeechError("INVALID_REQUEST", "Unsupported Kokoro voice.");
  if (
    !Number.isFinite(speed) ||
    speed < 0.75 ||
    speed > 1.25 ||
    (request.voiceId === "am_michael" && speed !== 1)
  )
    throw new SpeechError(
      "INVALID_REQUEST",
      "Speed must be between 0.75 and 1.25.",
    );
  return { text: request.text, language, voiceId: request.voiceId, speed };
}

export interface KokoroOptions {
  pythonPath: string;
  scriptPath: string;
  modelPath: string;
  voicesPath: string;
  timeoutMs?: number;
}

const run = promisify(execFile);
export class KokoroSpeechProvider implements SpeechProvider {
  readonly id = KOKORO_ID;
  private readonly timeoutMs: number;
  constructor(private readonly options: KokoroOptions) {
    if (
      ![
        options.pythonPath,
        options.scriptPath,
        options.modelPath,
        options.voicesPath,
      ].every(isAbsolute)
    )
      throw new SpeechError(
        "INVALID_REQUEST",
        "Kokoro runtime and model paths must be absolute.",
      );
    this.timeoutMs = options.timeoutMs ?? 120000;
    if (
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 1000 ||
      this.timeoutMs > 900000
    )
      throw new SpeechError("INVALID_REQUEST", "Invalid synthesis timeout.");
  }
  async synthesize(
    request: SpeechRequest,
  ): Promise<ProducedMedia<AudioDescription>> {
    const input = validateKokoroRequest(request);
    const scriptPath = kokoroAdapterForVoice(
      this.options.scriptPath,
      input.voiceId,
    );
    if (request.signal?.aborted)
      throw new SpeechError("ABORTED", "Speech synthesis cancelled.");
    for (const path of [
      this.options.pythonPath,
      scriptPath,
      this.options.modelPath,
      this.options.voicesPath,
    ]) {
      try {
        if (!(await stat(path)).isFile()) throw new Error();
      } catch {
        throw new SpeechError(
          "UNAVAILABLE",
          "Kokoro runtime/model files are missing. Follow docs/local-speech.md.",
        );
      }
    }
    const dir = await mkdtemp(join(tmpdir(), "framepilot-speech-"));
    try {
      const inputPath = join(dir, "request.json");
      const outputPath = join(dir, "speech.wav");
      await writeFile(inputPath, JSON.stringify(input), {
        mode: 0o600,
        flag: "wx",
      });
      try {
        await run(
          this.options.pythonPath,
          [
            scriptPath,
            this.options.modelPath,
            this.options.voicesPath,
            inputPath,
            outputPath,
          ],
          {
            signal: request.signal,
            timeout: this.timeoutMs,
            killSignal: "SIGKILL",
            maxBuffer: 1024 * 1024,
            windowsHide: true,
            env: { ...process.env, ONNX_PROVIDER: "CPUExecutionProvider" },
          },
        );
      } catch (error) {
        if (request.signal?.aborted)
          throw new SpeechError("ABORTED", "Speech synthesis cancelled.");
        const info = error as {
          killed?: boolean;
          signal?: string;
          code?: string;
        };
        if (info.killed && info.signal === "SIGKILL")
          throw new SpeechError("TIMEOUT", "Speech synthesis timed out.");
        if (info.code === "ENOENT" || info.code === "EACCES")
          throw new SpeechError(
            "UNAVAILABLE",
            "Unable to start Kokoro Python runtime.",
          );
        throw new SpeechError(
          "SYNTHESIS_FAILED",
          "Kokoro synthesis failed. Check Python dependencies, local model files and voice setup.",
        );
      }
      if (request.signal?.aborted)
        throw new SpeechError("ABORTED", "Speech synthesis cancelled.");
      let bytes: Buffer;
      let info: ReturnType<typeof inspectPcmWav>;
      try {
        const file = await stat(outputPath);
        if (!file.isFile() || file.size > MAX_ASSET_BYTES) throw new Error();
        bytes = await readFile(outputPath);
        info = inspectPcmWav(bytes);
        if (info.sampleRate !== 24000 || info.peak === 0) throw new Error();
      } catch {
        throw new SpeechError(
          "INVALID_AUDIO",
          "Kokoro did not produce valid non-silent 24 kHz mono PCM WAV.",
        );
      }
      return {
        bytes,
        description: {
          kind: "audio",
          mimeType: "audio/wav",
          durationMs: info.durationMs,
          provenance: {
            source: "generated",
            provider: KOKORO_ID,
            license: "Kokoro model: Apache-2.0",
          },
        },
      };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
