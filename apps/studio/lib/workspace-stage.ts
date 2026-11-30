import type { RevisionDetailResponse } from "@framepilot/schemas";

export const workspaceStages = [
  "script",
  "media",
  "preview",
  "export",
] as const;
export type WorkspaceStage = (typeof workspaceStages)[number];

function stageJobSummary(job: {
  status: string;
  progress: number;
  cancelRequestedAt?: string | null;
}): string {
  const active = job.status === "running" || job.status === "queued";
  if (active && job.cancelRequestedAt) return "Cancellation requested";
  return active ? job.status + " · " + job.progress + "%" : job.status;
}

export function stageSummary(
  stage: WorkspaceStage,
  state: RevisionDetailResponse | null,
): string {
  if (!state) return stage === "export" ? "Project history" : "Select revision";
  const { revision, generation, media, render, manifestId } = state;
  const prepared = media?.status === "completed" && !!manifestId;
  if (stage === "script")
    return revision.status === "approved"
      ? "Approved"
      : generation?.status === "running" || generation?.status === "queued"
        ? stageJobSummary(generation)
        : revision.storyboard
          ? "Draft"
          : (generation?.status ?? "Not generated");
  if (stage === "media")
    return revision.status !== "approved"
      ? "Approve script first"
      : media
        ? media.status === "completed" && !manifestId
          ? "Manifest unavailable"
          : stageJobSummary(media)
        : "Ready to prepare";
  if (stage === "preview")
    return prepared ? "Prepared timeline" : "Prepare media first";
  return render
    ? render.status === "completed" && !state.exportId
      ? "Export unavailable"
      : stageJobSummary(render)
    : prepared
      ? "Ready to render"
      : "Project history";
}

export function initialWorkspaceStage(
  state: RevisionDetailResponse,
): WorkspaceStage {
  if (state.revision.status !== "approved") return "script";
  if (state.render || state.exportId) return "export";
  if (state.media?.status === "completed" && state.manifestId) return "preview";
  return "media";
}
