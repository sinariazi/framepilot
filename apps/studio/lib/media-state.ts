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
export function mediaStatus(state: MediaState) {
  if (mediaActive(state) && state.media?.cancelRequestedAt)
    return "Cancellation requested";
  switch (state.media?.status) {
    case "queued":
      return "Queued";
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
