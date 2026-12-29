import { resolve } from "node:path";
import {
  MICHAEL_AUTHORED_PACING_PROFILE_ID,
  QWEN_AUTHORED_PACING_PROFILE_ID,
  type AuthoredPacingProfileId,
} from "@framepilot/schemas";
import { KokoroSpeechProvider, QWEN_VOICE } from "@framepilot/media";
import { WorkflowError } from "@framepilot/storage";
import { createQwenProvider } from "./qwen-runtime.ts";

// All three ordinary media entrypoints use the same provider selection.
// An unbound clone or a mismatched persisted profile never falls back.
export function narrationProvider(
  root: string,
  voiceId: string,
  profile: AuthoredPacingProfileId | undefined,
  timeoutMs?: number,
) {
  if (voiceId === QWEN_VOICE || profile === QWEN_AUTHORED_PACING_PROFILE_ID) {
    if (voiceId !== QWEN_VOICE || profile !== QWEN_AUTHORED_PACING_PROFILE_ID)
      throw new WorkflowError(
        "Qwen requires a bound authored narration profile.",
      );
    return createQwenProvider(root);
  }
  if (
    voiceId === "am_michael" &&
    profile !== MICHAEL_AUTHORED_PACING_PROFILE_ID
  )
    throw new WorkflowError(
      "Michael requires a bound authored narration profile.",
    );
  const modelDir = resolve(root, "models", "kokoro");
  return new KokoroSpeechProvider({
    pythonPath:
      process.env.KOKORO_PYTHON_PATH ??
      resolve(modelDir, ".venv", "bin", "python"),
    scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
    modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
    voicesPath: resolve(modelDir, "voices-v1.0.bin"),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
}
