import type {
  RevisionDetailResponse,
  VideoManifest,
} from "@framepilot/schemas";

type MediaState = Pick<
  RevisionDetailResponse,
  | "revision"
  | "generation"
  | "sourceRevisionId"
  | "authoredStoryboard"
  | "media"
  | "manifestId"
>;
export function mediaActive(state: MediaState) {
  return state.media?.status === "queued" || state.media?.status === "running";
}
export function canPrepareMedia(state: MediaState) {
  return (
    state.revision.status === "approved" &&
    !!state.revision.storyboard &&
    state.revision.storyboard.scenes.every(
      (scene) => !!scene.narration.trim(),
    ) &&
    (state.generation?.status === "completed" ||
      !!state.sourceRevisionId ||
      state.authoredStoryboard === true) &&
    !state.manifestId &&
    (!state.media ||
      state.media.status === "failed" ||
      state.media.status === "cancelled")
  );
}
export function canCancelMedia(state: MediaState) {
  return mediaActive(state) && !state.media?.cancelRequestedAt;
}
export function qwenMediaIssue(code: string | undefined): string | undefined {
  switch (code) {
    case "QWEN_SWAP":
      return "Host swap exceeds the 4096 MiB starting limit.";
    case "QWEN_MEMORY":
      return "Host memory-pressure free percentage is below 25%.";
    case "QWEN_DISK":
      return "Qwen scratch space is below 25 GiB.";
    case "QWEN_BUSY":
      return "Ollama or another Qwen synthesis process is active.";
    case "QWEN_DIAGNOSTICS":
      return "Host resource diagnostics could not be verified.";
    case "QWEN_SWAP_GROWTH":
      return "Swap grew by more than 1024 MiB during synthesis.";
    case "QWEN_MEMORY_DURING":
      return "Memory pressure exceeded the synthesis budget.";
    case "QWEN_DISK_DURING":
      return "Scratch space fell below 25 GiB during synthesis.";
    case "QWEN_RUNTIME":
      return "The approved Qwen runtime, model, reference or qualified fingerprint is unavailable or changed.";
    case "QWEN_TIMEOUT":
      return "Qwen exceeded its synthesis time limit.";
    case "QWEN_AUDIO":
      return "Qwen produced missing, invalid or clipped PCM audio.";
    case "QWEN_SYNTHESIS":
      return "Qwen synthesis failed. Inspect the local worker diagnostic.";
    default:
      return undefined;
  }
}
export function mediaStatus(state: MediaState) {
  if (mediaActive(state) && state.media?.cancelRequestedAt)
    return "Cancellation requested";
  switch (state.media?.status) {
    case "queued":
      return qwenMediaIssue(state.media.errorCode)
        ? "Waiting for Qwen host resources"
        : "Queued";
    case "running":
      return "Preparing narration and captions";
    case "completed":
      return state.manifestId
        ? "Media prepared"
        : "Completed — manifest unavailable";
    case "failed":
      return "Media preparation failed";
    case "cancelled":
      return "Media preparation cancelled";
    default:
      return "Ready to prepare media";
  }
}
export function matchesMediaManifest(
  state: MediaState,
  manifest: VideoManifest,
) {
  const board = state.revision.storyboard;
  return (
    state.revision.status === "approved" &&
    state.media?.status === "completed" &&
    manifest.id === state.manifestId &&
    manifest.revisionId === state.revision.id &&
    manifest.projectId === state.revision.projectId &&
    !!board &&
    manifest.scenes.length === board.scenes.length &&
    manifest.scenes.every(
      (entry, i) =>
        entry.scene.id === board.scenes[i]?.id &&
        JSON.stringify(entry.scene) === JSON.stringify(board.scenes[i]) &&
        !!entry.audioAssetId &&
        !!entry.audioDurationMs &&
        entry.captions.length > 0,
    )
  );
}
