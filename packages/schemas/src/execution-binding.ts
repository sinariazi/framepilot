import { z } from "zod";
import { APPROVED_LOCAL_MODEL } from "./ai-models.ts";
import {
  ChannelExecutionPlanV1Schema,
  compileExecutionLayout,
} from "./channel-execution-plan.ts";
import { architectureArtworkForDiagram } from "./diagram-objects.ts";
import { FormatSchema } from "./primitives.ts";
import { SceneSchema } from "./scenes.ts";
import { ThemeSchema } from "./storyboard.ts";
import { technicalTopologyCompatible } from "./technical-continuity.ts";
import {
  VisualPlanningSourceV1Schema,
  type VisualPlanningSourceV1,
} from "./visual-plan-v1.ts";
import type { ResolvedScene, VideoManifest } from "./manifest.ts";

// No model-authored source, format, profile, artwork identity or frame numbers.
export const EXECUTION_DIRECTOR_VERSION = "execution-director-1.0.0" as const;
export const ExecutionBindingSchema = z.strictObject({
  version: z.literal(1),
  model: z.literal(APPROVED_LOCAL_MODEL),
  promptVersion: z.literal(EXECUTION_DIRECTOR_VERSION),
  source: VisualPlanningSourceV1Schema,
  scene: SceneSchema,
  format: FormatSchema,
  theme: ThemeSchema,
  plan: ChannelExecutionPlanV1Schema,
});
export type ExecutionBinding = z.infer<typeof ExecutionBindingSchema>;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export function executionSource(
  manifest: VideoManifest,
  entry: ResolvedScene,
): VisualPlanningSourceV1 {
  const audio = manifest.assets.find(
    (asset) => asset.id === entry.audioAssetId,
  );
  if (
    audio?.kind !== "audio" ||
    audio.mimeType !== "audio/wav" ||
    audio.durationMs !== entry.audioDurationMs
  )
    throw Error("Measured execution WAV required.");
  return VisualPlanningSourceV1Schema.parse({
    version: 1,
    revisionId: manifest.revisionId,
    sceneId: entry.scene.id,
    audioAssetId: audio.id,
    audioSha256: audio.sha256,
    audioDurationMs: audio.durationMs,
    captions: entry.captions,
    fps: manifest.format.fps,
    durationInFrames: entry.durationInFrames,
  });
}

function artworkEntry(entry: ResolvedScene): ResolvedScene {
  if (entry.scene.type !== "diagram" || !("objectVersion" in entry.scene.props))
    return entry;
  const artwork = architectureArtworkForDiagram(entry.scene.props, 2);
  return artwork ? { ...entry, architectureArtwork: artwork } : entry;
}

// Initial production scope deliberately excludes adjacent compatible worlds:
// the execution compiler does not yet inherit V1–V6 cross-scene state.
export function executionEligible(
  manifest: VideoManifest,
  entry: ResolvedScene,
): boolean {
  const scene = entry.scene;
  if (
    scene.type !== "diagram" ||
    !("objectVersion" in scene.props) ||
    scene.objectAnimation ||
    entry.choreography ||
    entry.illustratedMotion ||
    entry.illustration ||
    scene.props.transportPresentation ||
    scene.props.groups.length ||
    scene.props.nodes.length < 3 ||
    scene.props.nodes.length > 4 ||
    scene.props.title.length > 64 ||
    scene.props.nodes.some((n) => n.label.length > 32) ||
    !scene.props.nodes.some((n) => ["computer", "browser"].includes(n.kind)) ||
    !scene.props.nodes.some((n) => ["server", "api"].includes(n.kind)) ||
    !architectureArtworkForDiagram(scene.props, 2)
  )
    return false;
  const index = manifest.scenes.findIndex((e) => e.scene.id === scene.id);
  if (index < 0) return false;
  const current = artworkEntry(entry);
  const before = manifest.scenes[index - 1];
  const after = manifest.scenes[index + 1];
  if (
    (before && technicalTopologyCompatible(artworkEntry(before), current)) ||
    (after && technicalTopologyCompatible(current, artworkEntry(after)))
  )
    return false;
  try {
    executionSource(manifest, entry);
  } catch {
    return false;
  }
  return true;
}

export function compileBoundExecution(
  manifest: VideoManifest,
  entry: ResolvedScene,
  input: unknown,
) {
  const binding = ExecutionBindingSchema.parse(input);
  if (
    !executionEligible(manifest, entry) ||
    !same(binding.scene, entry.scene) ||
    !same(binding.source, executionSource(manifest, entry)) ||
    !same(binding.format, manifest.format) ||
    !same(binding.theme, manifest.theme) ||
    binding.plan.composition !== "architecture-v1" ||
    binding.plan.artworkPresentation !== "standard-v2"
  )
    throw Error("Stale or incompatible execution binding.");
  const scene = entry.scene;
  if (scene.type !== "diagram" || !("objectVersion" in scene.props))
    throw Error("Execution requires the approved semantic diagram.");
  const { nodes, edges, title } = scene.props;
  const plan = binding.plan;
  const approvedArtwork = architectureArtworkForDiagram(scene.props, 2);
  // Renderer must preserve exact approved actor roster, labels, ordered route
  // identities and catalog concepts. No hidden substitution of visual source.
  if (
    plan.title !== title ||
    !same(plan.routes, edges) ||
    !same(
      plan.actors.map(({ id, label }) => ({ id, label })),
      nodes.map(({ id, label }) => ({ id, label })),
    ) ||
    !same(entry.architectureArtwork, approvedArtwork)
  )
    throw Error("Execution changed approved graph or artwork.");
  const result = compileExecutionLayout(
    binding.source,
    plan,
    binding.format,
    "burned-in",
  );
  if (!same(result.compiled.artwork, approvedArtwork))
    throw Error("Execution changed catalog concept or role.");
  return result;
}

// Explicit void return avoids a recursive inference dependency on the manifest schema.
export function validateExecutionBinding(
  manifest: VideoManifest,
  entry: ResolvedScene,
): void {
  if (entry.executionBinding)
    compileBoundExecution(manifest, entry, entry.executionBinding);
}
