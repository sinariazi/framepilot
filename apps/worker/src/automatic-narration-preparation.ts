import { resolve } from "node:path";
import {
  proposeNarrationRewrite,
  type AiProvider,
  type CreativeDraft,
} from "@framepilot/ai";
import {
  DEFAULT_NARRATION_SETTINGS,
  ScriptSchema,
  type Scene,
} from "@framepilot/schemas";
import {
  KokoroSpeechProvider,
  LocalAssetStore,
  synthesizeScene,
  type SceneSpeechRecord,
} from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  type AutomaticNarrationPreparation,
  type AutomaticPreparedSpeech,
  type WorkflowService,
  type QueueJob,
  WorkflowError,
} from "@framepilot/storage";
import {
  checkedSpeech,
  speechCacheKey,
  speechFingerprint,
} from "./artifact-cache.ts";
import { recoverAutomaticNarration } from "./automatic-narration-recovery.ts";

// The caller has already checked the automatic local-provider selection.
// Use the exact same default speech settings, runtime and cache identity as
// prepare-media. No captions or rendering until the storyboard is frozen.
export async function prepareAutomaticNarration(
  service: WorkflowService,
  job: QueueJob,
  provider: AiProvider,
  draft: CreativeDraft,
  config: ReturnType<typeof loadRuntimeConfig>,
  signal: AbortSignal,
  onProgress: (progress: number) => Promise<void>,
) {
  if (
    job.input.kind !== "generate-storyboard" ||
    !job.input.automaticPrivateExport ||
    job.input.generationSelection?.provider !== "ollama"
  )
    throw new WorkflowError("Automatic narration requires local generation.");
  const root = findWorkspaceRoot();
  const modelDir = resolve(root, "models", "kokoro");
  const speechProvider = new KokoroSpeechProvider({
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
  });
  const store = await LocalAssetStore.create(config.dataDir);
  const fingerprint = await speechFingerprint(root, signal);
  const settings = {
    ...DEFAULT_NARRATION_SETTINGS,
    language: draft.brief.language,
  };
  const memo = new Map<
    string,
    AutomaticPreparedSpeech & { durationMs: number }
  >();
  async function measure(scene: Scene) {
    signal.throwIfAborted();
    const key = speechCacheKey({
      sceneId: scene.id,
      narration: scene.narration,
      ...settings,
      provider: speechProvider.id,
      fingerprint,
    });
    const retained = memo.get(key);
    if (retained) return retained;
    const cached = await service.cached(job.input.projectId, "speech", key);
    let source = await checkedSpeech(
      cached,
      scene,
      settings.language,
      speechProvider.id,
      settings.voiceId,
      settings.speed,
      store,
    );
    let record: SceneSpeechRecord;
    if (source && (await service.matchesRegisteredAsset(source.asset))) {
      record = cached as SceneSpeechRecord;
    } else {
      record = await synthesizeScene(speechProvider, store, scene, {
        ...settings,
        signal,
      });
      source = await checkedSpeech(
        record,
        scene,
        settings.language,
        speechProvider.id,
        settings.voiceId,
        settings.speed,
        store,
      );
    }
    if (!source)
      throw new WorkflowError("Automatic measured speech failed validation.");
    signal.throwIfAborted();
    const measured = {
      key,
      fingerprint,
      record,
      durationMs: source.asset.durationMs,
    };
    memo.set(key, measured);
    await onProgress(
      50 +
        Math.min(
          35,
          Math.floor((memo.size * 35) / (draft.storyboard.scenes.length * 2)),
        ),
    );
    return measured;
  }
  await onProgress(50);
  const recovered = await recoverAutomaticNarration(
    draft.brief,
    draft.storyboard,
    {
      measure,
      rewrite: async (board, scene, measuredAudioMs, targetWords) => {
        const proposal = await proposeNarrationRewrite(
          provider,
          {
            brief: draft.brief,
            storyboard: board,
            sceneId: scene.id,
            measuredAudioMs,
            targetWords,
          },
          { model: config.ollamaModel, signal },
        );
        if (proposal.model !== config.ollamaModel)
          throw new WorkflowError(
            "Automatic narration model identity changed.",
          );
        return proposal;
      },
      signal,
    },
  );
  // Verify that the speech environment did not change mid-production.
  if ((await speechFingerprint(root, signal)) !== fingerprint)
    throw new WorkflowError("Automatic speech fingerprint changed.");
  const script = ScriptSchema.parse({
    ...draft.script,
    segments: draft.script.segments.map((segment, index) => {
      const scene = recovered.board.scenes[index];
      if (!scene || scene.id !== segment.id)
        throw new WorkflowError("Automatic narration scene identity changed.");
      return { ...segment, narration: scene.narration };
    }),
  });
  const preparation: AutomaticNarrationPreparation = {
    finalFrames: recovered.evidence.finalFrames,
    withinTarget: recovered.evidence.withinTarget,
    speech: recovered.measured.map(({ key, fingerprint, record }) => ({
      key,
      fingerprint,
      record,
    })),
  };
  console.log(
    JSON.stringify({
      event: "automatic.narration.measured",
      jobId: job.id,
      revisionId: job.input.revisionId,
      ...recovered.evidence,
      speechRecords: preparation.speech.length,
    }),
  );
  return {
    storyboard: recovered.board,
    result: {
      ...draft,
      script,
      storyboard: recovered.board,
      estimatedNarrationSec:
        recovered.measured.reduce((sum, item) => sum + item.durationMs, 0) /
        1000,
      automaticMeasuredNarration: {
        ...recovered.evidence,
        originalScript: draft.script,
        originalStoryboard: draft.storyboard,
        finalSpeech: preparation.speech.map(({ key, record }) => ({
          sceneId: record.sceneId,
          assetId: record.asset.id,
          audioSha256: record.asset.sha256,
          durationMs: record.asset.durationMs,
          narrationHash: record.narrationHash,
          key,
        })),
      },
    },
    preparation,
  };
}
