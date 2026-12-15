import type { RevisionDetailResponse } from "@framepilot/schemas";

export function generationActive(state: RevisionDetailResponse) {
  return (
    state.generation?.status === "queued" ||
    state.generation?.status === "running"
  );
}
export function canGenerate(state: RevisionDetailResponse) {
  return (
    state.revision.status === "draft" &&
    !state.revision.storyboard &&
    (!state.generation ||
      state.generation.status === "failed" ||
      state.generation.status === "cancelled")
  );
}
export function canCancel(state: RevisionDetailResponse) {
  return generationActive(state) && !state.generation?.cancelRequestedAt;
}
export function generationStatus(state: RevisionDetailResponse): string {
  if (state.generation?.cancelRequestedAt && generationActive(state))
    return "Cancellation requested";
  if (state.revision.storyboard) return "Storyboard ready";
  switch (state.generation?.status) {
    case "queued":
      return "Queued";
    case "running":
      return "Generating storyboard";
    case "completed":
      return "Completed — storyboard unavailable";
    case "failed":
      return "Generation failed";
    case "cancelled":
      return "Generation cancelled";
    default:
      return "Ready to generate";
  }
}
export function generationFailure(
  state: RevisionDetailResponse,
): string | undefined {
  if (state.generation?.status !== "failed") return undefined;
  switch (state.generation.errorCode) {
    case "LEASE_EXPIRED":
      return "The worker lost its lease. Check the worker process before retrying.";
    case "INTERRUPTED":
      return "The worker was interrupted. Restart the worker and retry.";
    case "PERMANENT_FAILURE":
      return "Generation was blocked or could not produce a valid result. Check host resource readiness, the model, brief and worker terminal before retrying.";
    default:
      return "Generation failed after processing attempts. Check Ollama, the installed model, and the worker terminal before retrying.";
  }
}
