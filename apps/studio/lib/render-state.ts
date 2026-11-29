import type {
  RevisionDetailResponse,
  ExportDetailResponse,
} from "@framepilot/schemas";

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
