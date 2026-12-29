import {
  DOCUMENTARY_PACING_MARKER,
  DOCUMENTARY_PACING_PROFILE,
  MICHAEL_AUTHORED_PACING_PROFILE,
  DOCUMENTARY_PROMPT_VERSION,
  DOCUMENTARY_VISUAL_PLANNING_VERSION,
  HOSTED_VISUAL_POLICY_VERSION,
  MICRO_DOCUMENTARY_POLICY,
  MODULAR_DOCUMENTARY_POLICY,
} from "@framepilot/ai";
import {
  KOKORO_ID,
  QWEN_ID,
  QWEN_VOICE,
  kokoroAdapterForVoice,
} from "@framepilot/media";
import {
  supportsCalibratedPacing,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  resolveAuthoredPacingProfile,
  MICHAEL_AUTHORED_PACING_PROFILE_ID,
  QWEN_AUTHORED_PACING_PROFILE_ID,
  type AuthoredPacingProfileId,
  type PacingProfileId,
} from "@framepilot/schemas";
import { WorkflowError } from "@framepilot/storage";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileDigest } from "./artifact-cache.ts";
import { verifiedQwenFingerprint } from "./qwen-runtime.ts";

const profile = DOCUMENTARY_PACING_PROFILE;
const calibratedVersions = [
  DOCUMENTARY_PROMPT_VERSION,
  HOSTED_VISUAL_POLICY_VERSION + "/" + DOCUMENTARY_PROMPT_VERSION,
].flatMap((base) => [
  base + "/" + DOCUMENTARY_PACING_MARKER,
  base +
    "/" +
    DOCUMENTARY_VISUAL_PLANNING_VERSION +
    "/" +
    DOCUMENTARY_PACING_MARKER,
]);

calibratedVersions.push(
  DOCUMENTARY_PROMPT_VERSION +
    "/" +
    TECHNICAL_DOCUMENTARY_VISUAL_POLICY +
    "/" +
    DOCUMENTARY_PACING_MARKER,
  MICRO_DOCUMENTARY_POLICY + "/" + DOCUMENTARY_PACING_MARKER,
  MODULAR_DOCUMENTARY_POLICY + "/" + DOCUMENTARY_PACING_MARKER,
);

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export interface PacingSource {
  promptVersion?: string;
  generationResult: unknown;
  sourceRevisionId?: string | null;
}

// Forks preserve revision provenance but do not copy the full generation result.
// The marker continues to bind their speech settings; an original generated
// revision must additionally have the exact persisted profile metadata.
export function requiresCalibratedSpeech(source: PacingSource): boolean {
  const result = record(source.generationResult);
  try {
    if (resolveAuthoredPacingProfile(source)) return true;
  } catch (error) {
    throw new WorkflowError(
      error instanceof Error
        ? error.message
        : "Authored pacing provenance changed.",
    );
  }
  const documentary = record(result?.documentary);
  const metadata = documentary?.pacingProfile;
  const marker = source.promptVersion?.split("/").at(-1);
  const marked = marker === DOCUMENTARY_PACING_MARKER;
  if (
    (!marked && marker?.startsWith("fp059-pacing-")) ||
    (!marked && metadata !== undefined)
  )
    throw new WorkflowError("Unrecognized or inconsistent documentary pacing.");
  if (!marked) return false;
  if (!calibratedVersions.includes(source.promptVersion!))
    throw new WorkflowError("Unrecognized calibrated documentary provenance.");
  if (metadata !== undefined) {
    if (
      !isDeepStrictEqual(metadata, profile) ||
      result?.promptVersion !== source.promptVersion
    )
      throw new WorkflowError("Documentary pacing evidence changed.");
  } else if (
    !source.sourceRevisionId ||
    (source.generationResult !== null && source.generationResult !== undefined)
  )
    throw new WorkflowError("Missing calibrated documentary pacing evidence.");
  return true;
}

export interface PacingSpeechSettings {
  language: string;
  voiceId: string;
  speed: number;
  provider: string;
}

// Verify the actual assets used by the production Kokoro adapter, not merely
// configured names. The general speech cache separately binds the interpreter,
// dependency versions, platform and adapter implementation to cached audio.
export async function verifyCalibratedSpeech(
  root: string,
  settings: PacingSpeechSettings,
  signal: AbortSignal,
  digest: typeof fileDigest = fileDigest,
  authoredProfileId?: AuthoredPacingProfileId,
): Promise<void> {
  if (authoredProfileId === QWEN_AUTHORED_PACING_PROFILE_ID) {
    signal.throwIfAborted();
    if (
      settings.provider !== QWEN_ID ||
      settings.voiceId !== QWEN_VOICE ||
      settings.speed !== 1 ||
      !["en", "en-us"].includes(settings.language.toLowerCase())
    )
      throw new WorkflowError(
        "Qwen requires the bound English cloned voice at speed 1.",
      );
    await verifiedQwenFingerprint(root, signal);
    return;
  }
  const profile =
    authoredProfileId === MICHAEL_AUTHORED_PACING_PROFILE_ID
      ? MICHAEL_AUTHORED_PACING_PROFILE
      : DOCUMENTARY_PACING_PROFILE;
  signal.throwIfAborted();
  if (
    profile === MICHAEL_AUTHORED_PACING_PROFILE &&
    process.env.FRAMEPILOT_ENABLE_MICHAEL_NARRATION !== "1"
  )
    throw new WorkflowError("Michael authored narration is not enabled.");
  if (
    settings.provider !== KOKORO_ID ||
    settings.provider !== profile.provider ||
    !["en", "en-us"].includes(settings.language.toLowerCase()) ||
    settings.voiceId !== profile.voiceId ||
    settings.speed !== profile.speed
  )
    throw new WorkflowError(
      `Calibrated documentary requires Kokoro ${profile.voiceId}, English, speed 1.`,
    );
  const files = [
    [resolve(root, "models/kokoro/kokoro-v1.0.onnx"), profile.modelSha256],
    [resolve(root, "models/kokoro/voices-v1.0.bin"), profile.voicesSha256],
    [
      kokoroAdapterForVoice(
        resolve(root, "packages/media/python/kokoro_synthesize.py"),
        profile.voiceId,
      ),
      profile.adapterSha256,
    ],
  ] as const;
  for (const [file, expected] of files) {
    signal.throwIfAborted();
    let actual: string;
    try {
      actual = await digest(file, signal);
    } catch {
      signal.throwIfAborted();
      throw new WorkflowError("Calibrated speech fingerprint unavailable.");
    }
    if (actual !== expected)
      throw new WorkflowError("Calibrated speech fingerprint changed.");
  }
  signal.throwIfAborted();
}

// No generation request may use this profile until the operator explicitly
// enables a qualified speech runtime. Legacy jobs do not touch model files.
export async function preflightGenerationPacing(
  root: string,
  brief: { targetDurationSec: number; language: string },
  pacingProfileId: PacingProfileId | undefined,
  signal: AbortSignal,
  digest: typeof fileDigest = fileDigest,
): Promise<void> {
  if (pacingProfileId === undefined) return;
  if (pacingProfileId !== profile.id || !supportsCalibratedPacing(brief))
    throw new WorkflowError("Unsupported documentary pacing selection.");
  if (process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING !== "1")
    throw new WorkflowError("Calibrated documentary pacing is disabled.");
  await verifyCalibratedSpeech(
    root,
    {
      provider: profile.provider,
      voiceId: profile.voiceId,
      speed: profile.speed,
      language: brief.language,
    },
    signal,
    digest,
  );
}
