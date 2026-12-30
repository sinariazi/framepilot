import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import {
  QWEN_FAILURES,
  qwenExitCode,
  isQwenDeferCode,
} from "./qwen-failure.ts";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { delimiter, resolve, isAbsolute, basename } from "node:path";
import { findWorkspaceRoot } from "./config.ts";
import type { HealthCheck } from "./types.ts";

async function usableFile(path: string, executable = false): Promise<boolean> {
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size === 0) return false;
    await access(path, executable ? constants.X_OK : constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function executableExists(
  command: string,
  path: string,
): Promise<boolean> {
  if (!command.trim()) return false;
  if (command.includes("/") || command.includes("\\"))
    return usableFile(resolve(command), true);
  for (const directory of path.split(delimiter).filter(Boolean)) {
    if (await usableFile(resolve(directory, command), true)) return true;
  }
  return false;
}

// Explicit Studio worker selection. Channel narration and historical CLI paths
// retain their own Base provider unless separately migrated.
export function studioWhisperModel(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  const modelVariant = env.FRAMEPILOT_STUDIO_WHISPER_MODEL ?? "base.en";
  if (modelVariant !== "base.en" && modelVariant !== "small.en")
    throw new Error(
      "FRAMEPILOT_STUDIO_WHISPER_MODEL must be base.en or small.en.",
    );
  return {
    modelVariant,
    modelPath: resolve(
      root,
      "models",
      "whisper",
      "ggml-" + modelVariant + ".bin",
    ),
  } as const;
}

// Use the very same adapter baseline as synthesis, without model loading.
const exec = promisify(execFile);
export async function qwenReadiness(
  root: string,
  env: NodeJS.ProcessEnv,
): Promise<HealthCheck> {
  const base = { id: "qwen", label: "Qwen narration prerequisites" };
  const python = env.FRAMEPILOT_QWEN_PYTHON_PATH;
  const model = env.FRAMEPILOT_QWEN_MODEL_PATH;
  const reference = env.FRAMEPILOT_QWEN_REFERENCE_PATH;
  const script = resolve(root, "packages/media/python/qwen_synthesize_v1.py");
  if (
    process.platform !== "darwin" ||
    process.arch !== "arm64" ||
    !python ||
    !model ||
    !reference ||
    ![python, model, reference].every(isAbsolute) ||
    basename(model) !== "37e955a1deb861c088ae5f3a67043185f3d1a60c" ||
    !/^[a-f0-9]{64}$/.test(env.FRAMEPILOT_QWEN_RUNTIME_SHA256 ?? "") ||
    !(await usableFile(python, true)) ||
    !(await usableFile(script)) ||
    !(await usableFile(reference))
  ) {
    return {
      ...base,
      status: "unavailable",
      detail:
        "Native Qwen configuration, approved paths or runtime fingerprint is missing. See docs/narration-quality.md.",
    };
  }
  try {
    await exec(python, [script, "--check", model, reference, tmpdir()], {
      timeout: 25000,
      maxBuffer: 64 * 1024,
      env,
    });
    return {
      ...base,
      status: "ok",
      detail:
        "Approved reference and starting resource limits passed. Model synthesis and exact runtime fingerprint are verified separately by the worker.",
    };
  } catch (error) {
    const reason = qwenExitCode((error as { code?: unknown })?.code);
    const detail =
      reason === "QWEN_SYNTHESIS"
        ? QWEN_FAILURES.QWEN_DIAGNOSTICS
        : QWEN_FAILURES[reason];
    return {
      ...base,
      status: isQwenDeferCode(reason) ? "warning" : "unavailable",
      detail,
    };
  }
}

// Lightweight prerequisites only: do not load models or contend with the worker.
export async function mediaReadiness(
  root = findWorkspaceRoot(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<HealthCheck[]> {
  const kokoro = resolve(root, "models", "kokoro");
  const [python, script, model, voices, whisper, whisperModel] =
    await Promise.all([
      usableFile(
        env.KOKORO_PYTHON_PATH ?? resolve(kokoro, ".venv", "bin", "python"),
        true,
      ),
      usableFile(
        resolve(root, "packages", "media", "python", "kokoro_synthesize.py"),
      ),
      usableFile(resolve(kokoro, "kokoro-v1.0.onnx")),
      usableFile(resolve(kokoro, "voices-v1.0.bin")),
      executableExists(env.WHISPER_PATH ?? "whisper-cli", env.PATH ?? ""),
      Promise.resolve()
        .then(() => usableFile(studioWhisperModel(root, env).modelPath))
        .catch(() => false),
    ]);
  const speechReady = python && script && model && voices;
  const captionReady = whisper && whisperModel;
  return [
    {
      id: "kokoro",
      label: "Kokoro prerequisites",
      status: speechReady ? "ok" : "unavailable",
      detail: speechReady
        ? "Runtime and model files accessible; synthesis not tested."
        : "Missing or inaccessible Kokoro Python, script, model or voices file. See docs/local-speech.md.",
    },
    {
      id: "whisper",
      label: "Whisper prerequisites",
      status: captionReady ? "ok" : "unavailable",
      detail: captionReady
        ? "Executable and model accessible; alignment not tested."
        : "Missing or inaccessible Whisper CLI or model. See docs/caption-alignment.md.",
    },
    ...(env.FRAMEPILOT_ENABLE_QWEN_NARRATION === "1"
      ? [await qwenReadiness(root, env)]
      : []),
  ];
}
