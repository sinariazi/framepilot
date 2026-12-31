import { isDeepStrictEqual } from "node:util";
import {
  QWEN_AUTHORED_PACING_PROFILE_ID,
  type Scene,
} from "@framepilot/schemas";
import {
  reviewMeasuredCaption,
  type AssetStore,
  type MeasuredCaptionInput,
} from "@framepilot/media";
import type { QueueJob, WorkflowService } from "@framepilot/storage";
import { checkedCaption, checkedSpeech } from "./artifact-cache.ts";

// Transfer only independently revalidated, unchanged raw media from the
// immediate approved authored parent. Never transfer review receipts or
// publish historical recordings under a new runtime cache fingerprint.
export async function retainSuccessorCheckpoints(
  service: Pick<
    WorkflowService,
    "get" | "mediaRecord" | "matchesRegisteredAsset" | "checkpoint"
  >,
  job: QueueJob,
  sourceRevisionId: string,
  scenes: readonly Scene[],
  store: AssetStore,
  options: {
    language: string;
    voiceId: string;
    speed: number;
    speechProvider: string;
    captionProvider: string;
    signal: AbortSignal;
    authoredReview: boolean;
  },
): Promise<Map<string, MeasuredCaptionInput>> {
  const inputs = new Map<string, MeasuredCaptionInput>();
  if (
    job.input.kind !== "prepare-media" ||
    job.input.automaticPrivateExport ||
    sourceRevisionId === job.input.revisionId
  )
    return inputs;
  const parent = await service.get(sourceRevisionId);
  if (
    parent.revision.id !== sourceRevisionId ||
    parent.projectId !== job.input.projectId ||
    parent.revision.projectId !== job.input.projectId ||
    parent.revision.status !== "approved" ||
    parent.authoredPacingProfileId !== QWEN_AUTHORED_PACING_PROFILE_ID ||
    parent.media?.status !== "failed" ||
    parent.revision.brief.language !== options.language ||
    parent.narrationSettings?.voiceId !== options.voiceId ||
    parent.narrationSettings?.speed !== options.speed ||
    !parent.revision.storyboard
  )
    return inputs;
  for (const [i, scene] of scenes.entries()) {
    options.signal.throwIfAborted();
    if (
      !isDeepStrictEqual(
        scene,
        parent.revision.storyboard.scenes.find((item) => item.id === scene.id),
      )
    )
      continue;
    const current = await service.mediaRecord(job.input.revisionId, scene.id);
    // Do not overwrite any newer work or owner-reviewed output.
    const row =
      current ?? (await service.mediaRecord(sourceRevisionId, scene.id));
    if (!row?.captions) continue;
    const source = await checkedSpeech(
      row.speech,
      scene,
      options.language,
      options.speechProvider,
      options.voiceId,
      options.speed,
      store,
    );
    if (
      !source ||
      source.asset.provenance.source !== "generated" ||
      source.asset.provenance.provider !== options.speechProvider ||
      !(await service.matchesRegisteredAsset(source.asset))
    )
      continue;
    const record = checkedCaption(
      row.captions,
      source,
      options.captionProvider,
    );
    if (!record) continue;
    const input = { scene, sceneIndex: i + 1, source, record };
    if (reviewMeasuredCaption(input, options.authoredReview).status !== "ready")
      continue;
    options.signal.throwIfAborted();
    if (!current)
      await service.checkpoint(job, scene.id, row.speech, record, source.asset);
    inputs.set(scene.id, input);
  }
  return inputs;
}
