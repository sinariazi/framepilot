import type { RevisionDetailResponse } from "@framepilot/schemas";

export const workspaceStages = [
  "script",
  "media",
  "preview",
  "export",
] as const;
export type WorkspaceStage = (typeof workspaceStages)[number];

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
        ? generation.status + " · " + generation.progress + "%"
        : revision.storyboard
          ? "Draft"
          : (generation?.status ?? "Not generated");
  if (stage === "media")
    return revision.status !== "approved"
      ? "Approve script first"
      : media
        ? media.status +
          (media.status === "running" || media.status === "queued"
            ? " · " + media.progress + "%"
            : "")
        : "Ready to prepare";
  if (stage === "preview")
    return prepared ? "Prepared timeline" : "Prepare media first";
  return render
    ? render.status +
        (render.status === "running" || render.status === "queued"
          ? " · " + render.progress + "%"
          : "")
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
