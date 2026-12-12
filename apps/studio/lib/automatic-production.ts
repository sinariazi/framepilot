import type { RevisionDetailResponse } from "@framepilot/schemas";

export function automaticProductionState(state: RevisionDetailResponse) {
  const stages = [
    { label: "Storyboard", job: state.generation },
    { label: "Narration, subtitles and motion", job: state.media },
    { label: "Verified video export", job: state.render },
  ];
  const active = stages.find(
    ({ job }) => job?.status === "queued" || job?.status === "running",
  );
  const failed = stages.find(
    ({ job }) => job?.status === "failed" || job?.status === "cancelled",
  );
  const completed = state.render?.status === "completed" && !!state.exportId;
  const blocked =
    !active &&
    !failed &&
    !completed &&
    ((state.generation?.status === "completed" && !state.media) ||
      (state.media?.status === "completed" && !state.render));
  return { stages, active, failed, completed, blocked };
}
