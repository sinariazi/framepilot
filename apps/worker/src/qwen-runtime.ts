import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import {
  QWEN_ID,
  QWEN_REFERENCE_SHA256,
  QwenSpeechProvider,
  QwenBatchFailure,
  type QwenOptions,
} from "@framepilot/media";
import { artifactHash, WorkflowError } from "@framepilot/storage";
import { fileDigest } from "./artifact-cache.ts";

const exec = promisify(execFile);

// Explicit private installation only. No path discovery, download or fallback.
export function qwenOptions(root: string): QwenOptions {
  const pythonPath = process.env.FRAMEPILOT_QWEN_PYTHON_PATH;
  const modelPath = process.env.FRAMEPILOT_QWEN_MODEL_PATH;
  const referencePath = process.env.FRAMEPILOT_QWEN_REFERENCE_PATH;
  if (
    process.env.FRAMEPILOT_ENABLE_QWEN_NARRATION !== "1" ||
    !pythonPath ||
    !modelPath ||
    !referencePath ||
    ![pythonPath, modelPath, referencePath].every(isAbsolute)
  )
    throw new QwenBatchFailure("QWEN_RUNTIME");
  return {
    pythonPath,
    modelPath,
    referencePath,
    scriptPath: resolve(root, "packages/media/python/qwen_synthesize_v1.py"),
  };
}

export function createQwenProvider(root: string) {
  return new QwenSpeechProvider(qwenOptions(root));
}

async function snapshotDigests(directory: string, signal: AbortSignal) {
  const result: [string, string][] = [];
  async function visit(path: string) {
    for (const entry of (await readdir(path, { withFileTypes: true })).sort(
      (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    )) {
      signal.throwIfAborted();
      const child = join(path, entry.name);
      if (entry.isDirectory()) await visit(child);
      else {
        // Hugging Face snapshots use file symlinks into the local blob cache.
        // Never follow directory symlinks or special files.
        if (!(await stat(child)).isFile() || result.length >= 1000)
          throw new WorkflowError("Invalid Qwen snapshot contents.");
        result.push([
          relative(directory, child),
          await fileDigest(child, signal),
        ]);
      }
    }
  }
  await visit(directory);
  if (!result.length) throw new WorkflowError("Empty Qwen snapshot.");
  return result;
}

// Native qualification computes this receipt from the installed model files,
// Python dependency versions, reference, and exact adapter implementation.
export async function computeQwenFingerprint(
  root: string,
  signal: AbortSignal,
) {
  const options = qwenOptions(root);
  createQwenProvider(root); // Also checks the pinned snapshot identifier.
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new WorkflowError("Qwen requires native Apple Silicon.");
  const reference = await fileDigest(options.referencePath, signal);
  if (reference !== QWEN_REFERENCE_SHA256)
    throw new WorkflowError("Qwen reference fingerprint changed.");
  const python = await exec(
    options.pythonPath,
    [
      "-c",
      "import sys, importlib.metadata as m, json; print(json.dumps([sys.version, sorted((d.metadata.get('Name',''), d.version) for d in m.distributions())]))",
    ],
    { signal, timeout: 15000, maxBuffer: 256 * 1024 },
  );
  return artifactHash({
    version: 1,
    provider: QWEN_ID,
    environment: { platform: process.platform, arch: process.arch },
    python: python.stdout.trim(),
    snapshot: await snapshotDigests(options.modelPath, signal),
    reference,
    files: await Promise.all(
      [
        options.scriptPath,
        resolve(root, "packages/media/src/qwen.ts"),
        resolve(root, "packages/media/src/scene-speech.ts"),
        resolve(root, "packages/media/src/wav.ts"),
      ].map((path) => fileDigest(path, signal)),
    ),
  });
}

export async function verifiedQwenFingerprint(
  root: string,
  signal: AbortSignal,
) {
  const expected = process.env.FRAMEPILOT_QWEN_RUNTIME_SHA256;
  if (!expected || !/^[a-f0-9]{64}$/.test(expected))
    throw new QwenBatchFailure("QWEN_RUNTIME");
  let actual: string;
  try {
    actual = await computeQwenFingerprint(root, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof QwenBatchFailure) throw error;
    throw new QwenBatchFailure("QWEN_RUNTIME");
  }
  if (actual !== expected) throw new QwenBatchFailure("QWEN_RUNTIME");
  return actual;
}
