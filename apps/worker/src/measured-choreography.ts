import { isDeepStrictEqual } from "node:util";
import { proposeNarrationChoreography, type AiProvider } from "@framepilot/ai";
import {
  architectureArtworkForDiagram,
  requiresArchitectureArtwork,
  bindArchitectureArtwork,
  bindChoreography,
  type VideoManifest,
} from "@framepilot/schemas";

export function automaticallyChoreograph(
  entry: VideoManifest["scenes"][number],
) {
  const scene = entry.scene;
  return (
    scene.type === "diagram" &&
    "objectVersion" in scene.props &&
    ((scene.props.animation === "flow" && scene.props.edges.length > 0) ||
      requiresArchitectureArtwork(scene.props) ||
      architectureArtworkForDiagram(scene.props, 2) !== undefined) &&
    !scene.objectAnimation &&
    !entry.choreography
  );
}

// Only the live, qualified flow path is enabled automatically. Creator
// animation and all other scene types retain their existing behavior.
export async function planMeasuredChoreography(
  provider: AiProvider,
  manifest: VideoManifest,
  signal: AbortSignal,
  selected?: string,
): Promise<VideoManifest> {
  let next = manifest;
  for (const entry of manifest.scenes) {
    signal.throwIfAborted();
    if (
      selected ? entry.scene.id !== selected : !automaticallyChoreograph(entry)
    )
      continue;
    const scene = entry.scene;
    if (
      scene.type === "diagram" &&
      "objectVersion" in scene.props &&
      (requiresArchitectureArtwork(scene.props) ||
        architectureArtworkForDiagram(scene.props, 2))
    )
      next = bindArchitectureArtwork(next, scene.id, 2);
    const result = await proposeNarrationChoreography(
      provider,
      { manifest: next, sceneId: entry.scene.id },
      { signal },
    );
    signal.throwIfAborted();
    const bound = bindChoreography(
      next,
      entry.scene.id,
      { cues: result.cues },
      {
        origin: "ai",
        model: result.model,
        promptVersion: result.promptVersion,
      },
    );
    const resolved = bound.scenes.find(
      (item) => item.scene.id === entry.scene.id,
    );
    if (
      !isDeepStrictEqual(
        resolved?.choreography?.objectAnimation,
        result.objectAnimation,
      )
    )
      throw new Error("Choreography compiler result changed.");
    next = bound;
  }
  signal.throwIfAborted();
  return next;
}
