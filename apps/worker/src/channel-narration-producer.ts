import { resolve } from "node:path";
import { createHash } from "node:crypto";
import {
  ChannelProfileV1Schema,
  compileChannelSceneArtifactV1,
  IdSchema,
  ProjectRevisionSchema,
  validateVisualPlanningSourceV1,
} from "@framepilot/schemas";
import {
  generateCaptionRecord,
  inspectPcmWav,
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
import { openNarrationJournal } from "./channel-narration-journal.ts";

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

type Receipt = Awaited<ReturnType<typeof produce>>;

async function verifyReceipt(
  store: LocalAssetStore,
  receipt: Receipt,
  revisionInput: unknown,
  profileInput: unknown,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const selected = context(
    revisionInput,
    profileInput,
    receipt.profileSha256,
    receipt.source.sceneId,
  );
  const { source } = validateVisualPlanningSourceV1(receipt.source);
  const { revision, profile, scene } = selected;
  if (
    receipt.version !== 1 ||
    receipt.revisionSha256 !== selected.revisionSha256 ||
    receipt.projectId !== revision.projectId ||
    source.revisionId !== revision.id ||
    source.sceneId !== scene.id ||
    receipt.reference.presetId !== profile.theme.id ||
    receipt.reference.presetVersion !== profile.revision ||
    receipt.language !== profile.channel.language ||
    jsonHash(receipt.settings) !== jsonHash(profile.channel.narration) ||
    jsonHash(receipt.format) !== jsonHash(revision.brief.format) ||
    source.fps !== revision.brief.format.fps ||
    receipt.narrationSha256 !==
      createHash("sha256").update(scene.narration).digest("hex") ||
    ![
      receipt.speechSha256,
      receipt.captionRecordSha256,
      receipt.fingerprints.speech,
      receipt.fingerprints.caption,
    ].every((value) => /^[a-f0-9]{64}$/.test(value))
  )
    throw new Error("Narration receipt differs from exact channel revision.");
  const loaded = await store.read(source.audioAssetId);
  const bytes = Buffer.from(loaded.bytes);
  const asset = loaded.asset;
  if (
    asset.kind !== "audio" ||
    asset.mimeType !== "audio/wav" ||
    asset.provenance.source !== "generated" ||
    asset.provenance.provider !== KOKORO_ID ||
    jsonHash(asset) !== jsonHash(receipt.audioAsset) ||
    asset.sha256 !== source.audioSha256 ||
    asset.durationMs !== source.audioDurationMs ||
    createHash("sha256").update(bytes).digest("hex") !== asset.sha256 ||
    bytes.length !== asset.sizeBytes
  )
    throw new Error("Narration receipt audio mismatch.");
  const measured = inspectPcmWav(bytes);
  if (
    measured.peak === 0 ||
    measured.sampleRate !== 24000 ||
    measured.durationMs !== source.audioDurationMs ||
    source.durationInFrames !==
      Math.ceil((measured.durationMs * source.fps) / 1000)
  )
    throw new Error("Narration receipt measurement mismatch.");
  signal?.throwIfAborted();
  return { asset, bytes, measured };
}

// Internal process-local producer boundary. A serialized receipt is evidence,
// not a capability. Only handles issued by this instance can be consumed.
// The caller must supply trusted repository snapshots and trusted adapters.
export function createChannelNarrationProducer(deps: Dependencies) {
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
    // Only the private issued snapshot can be sealed. The key and directory
    // are trusted operator configuration, never request or model content.
    async persist(
      handle: object,
      directory: string,
      key: Uint8Array,
      signal?: AbortSignal,
    ) {
      const receipt = issued.get(handle);
      if (!receipt)
        throw new Error("Unknown channel narration producer handle.");
      signal?.throwIfAborted();
      const journal = await openNarrationJournal(directory, key);
      const sha256 = await journal.seal(receipt);
      signal?.throwIfAborted();
      return sha256;
    },
    async recover(
      directory: string,
      key: Uint8Array,
      sha256: string,
      revision: unknown,
      profile: unknown,
      signal?: AbortSignal,
    ) {
      signal?.throwIfAborted();
      const journal = await openNarrationJournal(directory, key);
      // The exact canonical payload has been authenticated before use.
      const receipt = (await journal.read(sha256)) as Receipt;
      const audio = await verifyReceipt(
        deps.store,
        receipt,
        revision,
        profile,
        signal,
      );
      const handle = Object.freeze({});
      issued.set(handle, structuredClone(receipt));
      return { handle, receipt: structuredClone(receipt), audio, sha256 };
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
