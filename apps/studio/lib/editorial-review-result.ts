import { CreateNativeVideoRequestSchema } from "@framepilot/schemas";
export function parseEditorialReview(input: unknown) {
  if (!input || typeof input !== "object")
    throw new Error("Invalid review response");
  const value = input as Record<string, unknown>;
  if (
    value.editorialApproval !== false ||
    value.publication !== "HOLD" ||
    !Array.isArray(value.decisions) ||
    !Array.isArray(value.qualityWarnings)
  )
    throw new Error("Invalid review response");
  return {
    request: CreateNativeVideoRequestSchema.parse(value.request),
    decisions: value.decisions as unknown[],
    qualityWarnings: value.qualityWarnings as unknown[],
  };
}

import {
  authoredIllustratedCues,
  type CreateNativeVideoRequest,
} from "@framepilot/schemas";

// Complete external direction is executable input. Never send it to the planner.
// A partial board can still use the existing explicit local planning action.
export function reviewExternalDirection(request: CreateNativeVideoRequest) {
  const board = request.authoredStoryboard;
  if (
    !board ||
    request.automaticPrivateExport ||
    request.brief.documentaryVisualPolicy !== "authored-native-illustrated-v1"
  )
    throw new Error("Choose a manual illustrated storyboard.");
  const decisions = [];
  const qualityWarnings = [];
  let previous;
  for (const scene of board.scenes) {
    if (scene.type !== "illustrated-composition")
      throw new Error("Expected an illustrated scene.");
    const direction = scene.props.storybook?.direction;
    if (!direction) return null;
    // Resolve against text only. The worker resolves again against measured captions.
    try {
      authoredIllustratedCues(scene.props, [
        { id: "text-check", text: scene.narration, startMs: 0, endMs: 1 },
      ]);
    } catch {
      throw new Error("Check the spoken action phrases in " + scene.id + ".");
    }
    const plan = direction.compositionPlan;
    const staging = JSON.stringify([
      direction.shot,
      direction.narrativeVisual,
      plan?.environment,
      plan?.activity,
      plan?.performance,
    ]);
    if (previous === staging)
      qualityWarnings.push({ sceneId: scene.id, code: "REPEATED_STAGING" });
    previous = staging;
    decisions.push({
      sceneId: scene.id,
      title: scene.props.title,
      direction,
      actions: scene.props.authoredCharacterActions?.actions,
    });
  }
  return { request, decisions, qualityWarnings };
}

export async function checkProjectTitle(
  title: string,
  list: (
    cursor?: string,
  ) => Promise<{ projects: { title: string }[]; nextCursor: string | null }>,
) {
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await list(cursor);
    if (page.projects.some((project) => project.title === title))
      throw new Error(
        "This title already exists. Open the project in Videos or use a distinct title for a separate production.",
      );
    if (!page.nextCursor) return;
    if (seen.has(page.nextCursor))
      throw new Error("Project pagination did not advance.");
    cursor = page.nextCursor;
    seen.add(cursor);
  } while (cursor);
}
