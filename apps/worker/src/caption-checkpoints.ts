import type { Scene } from "@framepilot/schemas";
import {
  readCaptionRecovery,
  captionRecoveryCount,
  type AssetStore,
  type MeasuredCaptionInput,
} from "@framepilot/media";
import type { QueueJob, WorkflowService } from "@framepilot/storage";
import {
  captionCacheKey,
  checkedCaption,
  checkedSpeech,
  speechCacheKey,
} from "./artifact-cache.ts";
import { PermanentJobError } from "./worker.ts";

export class CaptionCheckpointError extends PermanentJobError {
  constructor(
    readonly sceneId: string,
    readonly code: string,
  ) {
    super(
      "Caption checkpoint recovery blocked: " + code + " (" + sceneId + ").",
    );
  }
}
type Service = Pick<
  WorkflowService,
  "mediaRecord" | "cached" | "matchesRegisteredAsset" | "checkpoint"
>;

// Existing revision rows are authoritative. Only missing rows (deleted by
// older retry code) may be restored from verified fingerprinted cache.
// Validate all scenes and all receipts before the first lease-fenced write.
export async function restoreCaptionCheckpoints(
  service: Service,
  job: QueueJob,
  scenes: readonly Scene[],
  store: AssetStore,
  options: {
    dataDir: string;
    language: string;
    voiceId: string;
    speed: number;
    speechProvider: string;
    captionProvider: string;
    fingerprints: { speech: string; caption: string };
    signal: AbortSignal;
    retainedOnly?: boolean;
  },
): Promise<MeasuredCaptionInput[]> {
  const { projectId, revisionId } = job.input;
  const inputs: MeasuredCaptionInput[] = [];
  const missing: { input: MeasuredCaptionInput; speech: unknown }[] = [];
  for (const [i, scene] of scenes.entries()) {
    options.signal.throwIfAborted();
    const fail = (code: string): never => {
      throw new CaptionCheckpointError(scene.id, code);
    };
    const retained = await service.mediaRecord(revisionId, scene.id);
    if (options.retainedOnly && (!retained || !retained.captions))
      fail("retained-checkpoint-missing");
    const speech = retained
      ? retained.speech
      : await service.cached(
          projectId,
          "speech",
          speechCacheKey({
            sceneId: scene.id,
            narration: scene.narration,
            language: options.language,
            voiceId: options.voiceId,
            speed: options.speed,
            provider: options.speechProvider,
            fingerprint: options.fingerprints.speech,
          }),
        );
    const source = await checkedSpeech(
      speech,
      scene,
      options.language,
      options.speechProvider,
      options.voiceId,
      options.speed,
      store,
    );
    if (!source)
      fail(
        retained
          ? "retained-speech-invalid"
          : "speech-cache-missing-or-invalid",
      );
    if (
      source!.asset.provenance.source !== "generated" ||
      source!.asset.provenance.provider !== options.speechProvider
    )
      fail("audio-provider-mismatch");
    if (!(await service.matchesRegisteredAsset(source!.asset)))
      fail("audio-registration-mismatch");
    const raw = retained
      ? retained.captions
      : await service.cached(
          projectId,
          "caption",
          captionCacheKey({
            sceneId: scene.id,
            narration: scene.narration,
            language: options.language,
            audioId: source!.asset.id,
            audioSha256: source!.asset.sha256,
            durationMs: source!.asset.durationMs,
            provider: options.captionProvider,
            fingerprint: options.fingerprints.caption,
          }),
        );
    const record = checkedCaption(raw, source!, options.captionProvider);
    if (!record)
      fail(
        retained
          ? "retained-caption-invalid"
          : "caption-cache-missing-or-invalid",
      );
    const receipt = await readCaptionRecovery(
      options.dataDir,
      revisionId,
      record!,
      source!,
    ).catch(() => fail("owner-receipt-invalid"));
    const input: MeasuredCaptionInput = {
      scene,
      sceneIndex: i + 1,
      source: source!,
      record: record!,
      ...(receipt ? { recovery: { revisionId, receipt } } : {}),
    };
    inputs.push(input);
    if (!retained) missing.push({ input, speech });
  }
  const expected = await captionRecoveryCount(options.dataDir, revisionId);
  if (
    (!expected && !options.retainedOnly) ||
    inputs.filter((input) => input.recovery).length !== expected
  )
    throw new CaptionCheckpointError(
      "batch",
      "owner-receipt-coverage-mismatch",
    );
  for (const { input, speech } of missing) {
    options.signal.throwIfAborted();
    await service.checkpoint(
      job,
      input.scene.id,
      speech,
      input.record,
      input.source.asset,
    );
  }
  return inputs;
}
