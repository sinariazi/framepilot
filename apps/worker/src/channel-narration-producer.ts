import { resolve } from "node:path";
import {
  ChannelProfileV1Schema,
  compileChannelSceneArtifactV1,
  IdSchema,
  ProjectRevisionSchema,
  validateVisualPlanningSourceV1,
} from "@framepilot/schemas";
import {
  generateCaptionRecord,
  KokoroSpeechProvider,
  KOKORO_ID,
  synthesizeScene,
  verifyChannelSceneAudio,
  WhisperCaptionProvider,
  WHISPER_ID,
  type CaptionProvider,
  type LocalAssetStore,
  type SpeechProvider,
} from "@framepilot/media";
import { artifactHash } from "@framepilot/storage";
import { checkedSpeech, providerFingerprints } from "./artifact-cache.ts";

type Fingerprints = { speech: string; caption: string };
type Dependencies = {
  store: LocalAssetStore;
  speech: SpeechProvider;
  captions: CaptionProvider;
  fingerprints: (signal: AbortSignal) => Promise<Fingerprints>;
};

function jsonHash(input: unknown) {
  return artifactHash(JSON.parse(JSON.stringify(input)));
}

function context(
  revisionInput: unknown,
  profileInput: unknown,
  expectedProfileSha256: string,
  sceneId: string,
) {
  const revision = ProjectRevisionSchema.parse(revisionInput);
  const profile = ChannelProfileV1Schema.parse(profileInput);
  const profileSha256 = jsonHash(profile);
  const scene = revision.storyboard?.scenes.find(
    (entry) => entry.id === IdSchema.parse(sceneId),
  );
  if (
    revision.status !== "draft" ||
    !scene?.narration.trim() ||
    revision.brief.themeId !== profile.theme.id ||
    revision.brief.language !== profile.channel.language ||
    revision.brief.audience !== profile.channel.audience ||
    revision.brief.tone !== profile.channel.tone ||
    profileSha256 !== expectedProfileSha256
  )
    throw new Error("Exact channel storyboard scene and profile required.");
  return {
    revision,
    profile,
    profileSha256,
    scene,
    revisionSha256: jsonHash(revision),
  };
}

async function produce(
  deps: Dependencies,
  selected: ReturnType<typeof context>,
  signal: AbortSignal,
) {
  const { revision, profile, scene, profileSha256, revisionSha256 } = selected;
  if (deps.speech.id !== KOKORO_ID || deps.captions.id !== WHISPER_ID)
    throw new Error("Unsupported channel media producer.");
  signal.throwIfAborted();
  const before = await deps.fingerprints(signal);
  if (
    ![before.speech, before.caption].every((value) =>
      /^[a-f0-9]{64}$/.test(value),
    )
  )
    throw new Error("Invalid media producer fingerprints.");
  const settings = profile.channel.narration;
  const language = profile.channel.language;
  const speech = await synthesizeScene(deps.speech, deps.store, scene, {
    ...settings,
    language,
    signal,
  });
  const verified = await checkedSpeech(
    speech,
    scene,
    language,
    KOKORO_ID,
    settings.voiceId,
    settings.speed,
    deps.store,
  );
  if (
    !verified ||
    speech.asset.provenance.source !== "generated" ||
    speech.asset.provenance.provider !== KOKORO_ID
  )
    throw new Error("Unverified channel speech output.");
  const captions = await generateCaptionRecord(
    deps.captions,
    deps.store,
    verified,
    signal,
  );
  const fps = revision.brief.format.fps;
  const { source } = validateVisualPlanningSourceV1({
    version: 1,
    revisionId: revision.id,
    sceneId: scene.id,
    audioAssetId: speech.asset.id,
    audioSha256: speech.asset.sha256,
    audioDurationMs: speech.asset.durationMs,
    captions: captions.cues,
    fps,
    durationInFrames: Math.ceil((speech.asset.durationMs * fps) / 1000),
  });
  const after = await deps.fingerprints(signal);
  if (jsonHash(before) !== jsonHash(after))
    throw new Error("Media producer changed during generation.");
  signal.throwIfAborted();
  return {
    version: 1 as const,
    projectId: revision.projectId,
    revisionSha256,
    profileSha256,
    reference: {
      presetId: profile.theme.id,
      presetVersion: profile.revision,
    },
    format: revision.brief.format,
    settings,
    language,
    source,
    audioAsset: speech.asset,
    speechSha256: jsonHash(speech),
    captionRecordSha256: jsonHash(captions),
    narrationSha256: speech.narrationHash,
    fingerprints: before,
  };
}

// Internal process-local producer boundary. A serialized receipt is evidence,
// not a capability. Only handles issued by this instance can be consumed.
// The caller must supply trusted repository snapshots and trusted adapters.
export function createChannelNarrationProducer(deps: Dependencies) {
  type Receipt = Awaited<ReturnType<typeof produce>>;
  const issued = new WeakMap<object, Receipt>();
  return {
    async issue(
      revision: unknown,
      profile: unknown,
      profileSha256: string,
      sceneId: string,
      signal: AbortSignal,
    ) {
      const receipt = await produce(
        deps,
        context(revision, profile, profileSha256, sceneId),
        signal,
      );
      const handle = Object.freeze({});
      issued.set(handle, structuredClone(receipt));
      return { handle, receipt: structuredClone(receipt) };
    },
    async verify(
      handle: object,
      artifactInput: unknown,
      revisionInput: unknown,
      profileInput: unknown,
      signal?: AbortSignal,
    ) {
      const receipt = issued.get(handle);
      if (!receipt)
        throw new Error("Unknown channel narration producer handle.");
      const { artifact } = compileChannelSceneArtifactV1(artifactInput);
      const selected = context(
        revisionInput,
        profileInput,
        receipt.profileSha256,
        receipt.source.sceneId,
      );
      if (
        artifact.origin !== "director-output" ||
        artifact.projectId !== receipt.projectId ||
        selected.revisionSha256 !== receipt.revisionSha256 ||
        artifact.profileSha256 !== receipt.profileSha256 ||
        jsonHash(artifact.profileSnapshot) !== receipt.profileSha256 ||
        jsonHash(artifact.reference) !== jsonHash(receipt.reference) ||
        jsonHash(artifact.source) !== jsonHash(receipt.source) ||
        jsonHash(artifact.audioAsset) !== jsonHash(receipt.audioAsset) ||
        jsonHash(artifact.format) !== jsonHash(receipt.format) ||
        jsonHash(artifact.narrationSettings) !== jsonHash(receipt.settings) ||
        artifact.captionSha256 !== jsonHash(receipt.source.captions)
      )
        throw new Error("Scene differs from producer-issued narration.");
      const audio = await verifyChannelSceneAudio(deps.store, artifact, signal);
      return {
        artifact,
        audio,
        receipt: structuredClone(receipt),
        receiptSha256: jsonHash(receipt),
      };
    },
  };
}

// Explicit local adapter wiring; no provider selection, remote inference,
// queue, database write or production activation occurs on construction.
export function createLocalChannelNarrationProducer(
  root: string,
  store: LocalAssetStore,
  ffmpegPath: string,
) {
  const modelDir = resolve(root, "models", "kokoro");
  const whisperPath = process.env.WHISPER_PATH ?? "whisper-cli";
  return createChannelNarrationProducer({
    store,
    speech: new KokoroSpeechProvider({
      pythonPath:
        process.env.KOKORO_PYTHON_PATH ??
        resolve(modelDir, ".venv", "bin", "python"),
      scriptPath: resolve(
        root,
        "packages",
        "media",
        "python",
        "kokoro_synthesize.py",
      ),
      modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
      voicesPath: resolve(modelDir, "voices-v1.0.bin"),
    }),
    captions: new WhisperCaptionProvider({
      whisperPath,
      ffmpegPath,
      modelPath: resolve(root, "models", "whisper", "ggml-base.en.bin"),
    }),
    fingerprints: (signal) =>
      providerFingerprints(root, ffmpegPath, whisperPath, signal),
  });
}
