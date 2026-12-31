import type { Scene } from "@framepilot/schemas";
import {
  QwenSpeechProvider,
  QwenBatchFailure,
  type ProducedMedia,
  type AudioDescription,
  synthesizeScene,
  type AssetStore,
} from "@framepilot/media";
import { WorkflowError, type WorkflowService } from "@framepilot/storage";
import { checkedSpeech, speechCacheKey } from "./artifact-cache.ts";

// Bound peak output buffers and limit lost work if a later batch fails.
// An individual scene is already bounded by the schema.
export function qwenSceneBatches<T extends { scene: Pick<Scene, "narration"> }>(
  items: readonly T[],
) {
  const batches: T[][] = [];
  let batch: T[] = [];
  let chars = 0;
  for (const item of items) {
    if (
      batch.length &&
      (batch.length >= 8 || chars + item.scene.narration.length > 4800)
    ) {
      batches.push(batch);
      batch = [];
      chars = 0;
    }
    batch.push(item);
    chars += item.scene.narration.length;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

export async function prepareQwenSpeech(
  provider: QwenSpeechProvider,
  store: AssetStore,
  service: Pick<
    WorkflowService,
    "cached" | "matchesRegisteredAsset" | "checkpoint"
  >,
  job: Parameters<WorkflowService["checkpoint"]>[0],
  scenes: readonly Scene[],
  settings: {
    language: string;
    voiceId: string;
    speed: number;
    signal: AbortSignal;
    beforeInference?: () => Promise<void>;
  },
  fingerprint: string,
  progress: (value: number) => Promise<void>,
  retainedSceneIds: ReadonlySet<string> = new Set(),
) {
  const { signal, language, voiceId, speed } = settings;
  const missing: { scene: Scene; key: string }[] = [];
  for (const scene of scenes) {
    signal.throwIfAborted();
    if (retainedSceneIds.has(scene.id)) continue;
    const key = speechCacheKey({
      sceneId: scene.id,
      narration: scene.narration,
      language,
      voiceId,
      speed,
      provider: provider.id,
      fingerprint,
    });
    const cached = await checkedSpeech(
      await service.cached(job.input.projectId, "speech", key),
      scene,
      language,
      provider.id,
      voiceId,
      speed,
      store,
    );
    if (!cached || !(await service.matchesRegisteredAsset(cached.asset)))
      missing.push({ scene, key });
  }
  let complete = scenes.length - missing.length;
  await progress(Math.floor((complete * 40) / scenes.length));
  for (const batch of qwenSceneBatches(missing)) {
    signal.throwIfAborted();
    await settings.beforeInference?.();
    signal.throwIfAborted();
    const started = performance.now();
    let produced: readonly ProducedMedia<AudioDescription>[];
    let failure: QwenBatchFailure | undefined;
    try {
      produced = await provider.synthesizeBatch(
        batch.map(({ scene }) => ({
          text: scene.narration,
          language,
          voiceId,
          speed,
          signal,
        })),
        signal,
      );
    } catch (error) {
      if (!(error instanceof QwenBatchFailure)) throw error;
      failure = error;
      produced = error.completed;
    }
    // The local model process has exited. Retain only the validated ordered
    // prefix via the normal lease-fenced scene asset and cache validator.
    if (
      produced.length > batch.length ||
      (!failure && produced.length !== batch.length)
    )
      throw new WorkflowError("Incomplete Qwen speech batch.");
    const amortizedSynthesisMs = Math.round(
      (performance.now() - started) / batch.length,
    );
    for (const [i, { scene, key }] of batch
      .slice(0, produced.length)
      .entries()) {
      signal.throwIfAborted();
      const speech = await synthesizeScene(
        {
          id: provider.id,
          async synthesize(request) {
            if (
              request.text !== scene.narration ||
              request.voiceId !== voiceId ||
              request.language !== language ||
              request.speed !== speed
            )
              throw new WorkflowError("Qwen batch scene identity changed.");
            return produced[i]!;
          },
        },
        store,
        scene,
        settings,
      );
      // Batch wall time is apportioned, not a per-scene GPU timing claim.
      speech.elapsedMs += amortizedSynthesisMs;
      const source = await checkedSpeech(
        speech,
        scene,
        language,
        provider.id,
        voiceId,
        speed,
        store,
      );
      if (!source)
        throw new WorkflowError("Generated Qwen narration failed validation.");
      await service.checkpoint(job, scene.id, speech, null, source.asset, {
        speech: key,
      });
      await progress(Math.floor((++complete * 40) / scenes.length));
    }
    if (failure) throw failure;
  }
  // Caption alignment must not start until all missing audio is checkpointed.
  await progress(40);
}
