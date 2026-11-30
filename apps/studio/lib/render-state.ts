import type {
  RevisionDetailResponse,
  ExportDetailResponse,
  VideoManifest,
  RenderHistoryResponse,
} from "@framepilot/schemas";
import { matchesMediaManifest } from "./media-state";

type RenderState = Pick<
  RevisionDetailResponse,
  "revision" | "media" | "manifestId" | "render" | "exportId"
>;
export function renderActive(state: RenderState) {
  return (
    state.render?.status === "queued" || state.render?.status === "running"
  );
}
export function canRender(state: RenderState) {
  return (
    state.revision.status === "approved" &&
    !!state.revision.storyboard &&
    state.media?.status === "completed" &&
    !!state.manifestId &&
    !state.exportId &&
    (!state.render ||
      state.render.status === "failed" ||
      state.render.status === "cancelled")
  );
}
export function canCancelRender(state: RenderState) {
  return renderActive(state) && !state.render?.cancelRequestedAt;
}
export function matchesExport(
  state: RenderState,
  result: ExportDetailResponse,
) {
  return (
    state.render?.status === "completed" &&
    result.id === state.exportId &&
    result.jobId === state.render.id &&
    result.manifest.id === state.manifestId &&
    result.manifest.revisionId === state.revision.id &&
    result.manifest.projectId === state.revision.projectId &&
    !!result.artifacts &&
    result.artifacts.manifestSha256 === result.manifestSha256
  );
}

export function canSubmitSnapshot(
  state: RevisionDetailResponse,
  manifest: VideoManifest | null,
  blockedReason: string | null,
): manifest is VideoManifest {
  return (
    !blockedReason &&
    !!manifest &&
    canRender(state) &&
    matchesMediaManifest(state, manifest)
  );
}

export function exportStatus(state: RenderState): string {
  if (renderActive(state) && state.render?.cancelRequestedAt)
    return "Cancellation requested";
  switch (state.render?.status) {
    case "queued":
      return "Queued";
    case "running":
      return "Rendering";
    case "failed":
      return "Render failed";
    case "cancelled":
      return "Render cancelled";
    case "completed":
      return state.exportId ? "Render completed" : "Export reference missing";
    default:
      return canRender(state) ? "Ready to render" : "Media not ready";
  }
}

export function historyEntryScope(
  entry: RenderHistoryResponse["entries"][number],
  revisionId: string | undefined,
  jobId: string | undefined,
): "current" | "earlier" | "other" {
  if (entry.job.revisionId !== revisionId) return "other";
  return entry.job.id === jobId ? "current" : "earlier";
}
