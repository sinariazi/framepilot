import { z } from "zod";
import { cacheExamplePlan } from "./cache-worked-example.ts";
import { queueExamplePlan } from "./queue-worked-example.ts";
import { APPROVED_LOCAL_MODEL } from "./ai-models.ts";
import {
  ChannelExecutionPlanV1Schema,
  compileExecutionLayout,
} from "./channel-execution-plan.ts";
import { architectureArtworkForDiagram } from "./diagram-objects.ts";
import { FormatSchema } from "./primitives.ts";
import { SceneSchema, type Scene } from "./scenes.ts";
import { ThemeSchema } from "./storyboard.ts";
import { technicalTopologyCompatible } from "./technical-continuity.ts";
import {
  VisualPlanningSourceV1Schema,
  type VisualPlanningSourceV1,
} from "./visual-plan-v1.ts";
import type { ResolvedScene, VideoManifest } from "./manifest.ts";

// No model-authored source, format, profile, artwork identity or frame numbers.
export const EXECUTION_DIRECTOR_VERSION = "execution-director-1.0.0" as const;
export const COMPACT_CACHE_DIRECTOR_VERSION =
  "execution-director-cache-2.0.0" as const;
export const SEMANTIC_CACHE_DIRECTOR_VERSION =
  "execution-director-cache-3.0.0" as const;
export const FLAT_CACHE_DIRECTOR_VERSION =
  "execution-director-cache-4.0.0" as const;
export const DECLARATIVE_CACHE_DIRECTOR_VERSION =
  "execution-director-cache-5.0.0" as const;
export const AUTHORED_CACHE_DIRECTOR_VERSION =
  "execution-director-cache-authored-1.0.0" as const;
export const AUTHORED_QUEUE_DIRECTOR_VERSION =
  "execution-director-queue-authored-1.0.0" as const;
export const ExecutionBindingSchema = z.strictObject({
  version: z.literal(1),
  model: z.literal(APPROVED_LOCAL_MODEL),
  promptVersion: z.enum([
    EXECUTION_DIRECTOR_VERSION,
    COMPACT_CACHE_DIRECTOR_VERSION,
    SEMANTIC_CACHE_DIRECTOR_VERSION,
    FLAT_CACHE_DIRECTOR_VERSION,
    DECLARATIVE_CACHE_DIRECTOR_VERSION,
    AUTHORED_CACHE_DIRECTOR_VERSION,
    AUTHORED_QUEUE_DIRECTOR_VERSION,
  ]),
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

function artworkEntry(
  scene: Scene,
): Pick<ResolvedScene, "scene" | "architectureArtwork"> {
  if (scene.type !== "diagram" || !("objectVersion" in scene.props))
    return { scene };
  const artwork = architectureArtworkForDiagram(scene.props, 2);
  return artwork ? { scene, architectureArtwork: artwork } : { scene };
}

// Shared pre-speech and measured eligibility. Never reset a continuing world.
export function executionSceneIssue(
  scenes: readonly Scene[],
  index: number,
): string | undefined {
  const scene = scenes[index];
  if (!scene || scene.type !== "diagram" || !("objectVersion" in scene.props))
    return "NOT_SEMANTIC_DIAGRAM";
  if (scene.visualIntent === "conceptual-v1") return "CONCEPTUAL_SCENE";
  if (scene.objectAnimation) return "CREATOR_ANIMATION";
  const { nodes, groups, title, transportPresentation } = scene.props;
  if (
    transportPresentation ||
    groups.length ||
    nodes.length < 3 ||
    nodes.length > 4 ||
    title.length > 64 ||
    nodes.some((n) => n.label.length > 32)
  )
    return "UNSUPPORTED_EXECUTION_ROSTER";
  if (!nodes.some((n) => ["computer", "browser"].includes(n.kind)))
    return "MISSING_CLIENT";
  if (!nodes.some((n) => ["server", "api"].includes(n.kind)))
    return "MISSING_SERVICE";
  if (!architectureArtworkForDiagram(scene.props, 2)) return "UNBOUND_ARTWORK";
  const current = artworkEntry(scene);
  const before = scenes[index - 1],
    after = scenes[index + 1];
  if (
    (before && technicalTopologyCompatible(artworkEntry(before), current)) ||
    (after && technicalTopologyCompatible(current, artworkEntry(after)))
  )
    return "ADJACENT_CONTINUITY";
  return undefined;
}

export function executionEligibilityIssue(
  manifest: VideoManifest,
  entry: ResolvedScene,
): string | undefined {
  if (entry.choreography || entry.illustratedMotion || entry.illustration)
    return "EXISTING_VISUAL_BINDING";
  const issue = executionSceneIssue(
    manifest.scenes.map((item) => item.scene),
    manifest.scenes.findIndex((e) => e.scene.id === entry.scene.id),
  );
  if (issue) return issue;
  try {
    executionSource(manifest, entry);
  } catch {
    return "MEASURED_SOURCE_INELIGIBLE";
  }
  return undefined;
}
export function executionEligible(
  manifest: VideoManifest,
  entry: ResolvedScene,
): boolean {
  return executionEligibilityIssue(manifest, entry) === undefined;
}

// Conservative topology preflight for an explicitly required worked example.
// This proves graph capability only. The actual model plan still needs causal,
// source and layout validation; no events or outcomes are synthesized here.
export function executionExampleReady(
  scenes: readonly Scene[],
  index: number,
): boolean {
  if (executionSceneIssue(scenes, index)) return false;
  const scene = scenes[index]!;
  if (
    scene.type !== "diagram" ||
    !("objectVersion" in scene.props) ||
    scene.props.animation !== "flow"
  )
    return false;
  const { nodes, edges } = scene.props;
  const clients = nodes.filter(
    (n) => n.kind === "computer" || n.kind === "browser",
  );
  const others = nodes.filter((n) => !clients.includes(n));
  if (clients.length < 1 || clients.length > 2) return false;
  const edge = (from: string, to: string) =>
    edges.some((e) => e.from === from && e.to === to);
  const pair = (a: string, b: string) => edge(a, b) && edge(b, a);
  const neighbors = (allowed: readonly (readonly [string, string])[]) =>
    edges.every((e) =>
      allowed.some(
        ([a, b]) =>
          (e.from === a && e.to === b) || (e.from === b && e.to === a),
      ),
    );
  for (const service of others.filter(
    (n) => n.kind === "server" || n.kind === "api",
  )) {
    if (!clients.every((client) => pair(client.id, service.id))) continue;
    const rest = others.filter((n) => n !== service);
    const clientPairs = clients.map(
      (client) => [client.id, service.id] as const,
    );
    if (
      rest.length === 1 &&
      rest[0]!.kind === "server" &&
      edge(service.id, rest[0]!.id) &&
      neighbors([...clientPairs, [service.id, rest[0]!.id]])
    )
      return true;
    if (rest.length !== 2) continue;
    const queue = rest.find((n) => n.kind === "queue");
    const worker = rest.find((n) => n.kind === "server");
    if (
      queue &&
      worker &&
      // The four-role queue contract cannot represent a narrated database.
      !/\b(?:database|data store|datastore)\b/i.test(scene.narration) &&
      edge(service.id, queue.id) &&
      edge(queue.id, worker.id) &&
      neighbors([...clientPairs, [service.id, queue.id], [queue.id, worker.id]])
    )
      return true;
    const database = rest.find((n) => n.kind === "database");
    const cache = rest.find((n) => n.kind === "server");
    if (
      database &&
      cache &&
      pair(service.id, cache.id) &&
      pair(service.id, database.id) &&
      neighbors([
        ...clientPairs,
        [service.id, cache.id],
        [service.id, database.id],
      ])
    )
      return true;
  }
  return false;
}
export function executionStoryboardIssue(
  scenes: readonly Scene[],
): string | undefined {
  if (scenes.some((_, index) => executionExampleReady(scenes, index)))
    return undefined;
  return "Execution example required: include one genuinely independent narrated worked example with a complete supported request/response, asynchronous queue/worker, or cache-aside graph. Preserve related scene identities. Keep all narrated participants and exact directed return routes in the example; no invented transitions.";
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
  if (scene.cacheExample) {
    if (
      binding.promptVersion !== AUTHORED_CACHE_DIRECTOR_VERSION ||
      !same(
        ChannelExecutionPlanV1Schema.parse(
          cacheExamplePlan(
            scene.id,
            scene.cacheExample,
            binding.source.captions,
          ),
        ),
        plan,
      )
    )
      throw Error("Execution differs from the pre-authored mechanism.");
  } else if (binding.promptVersion === AUTHORED_CACHE_DIRECTOR_VERSION)
    throw Error("Missing pre-authored mechanism.");
  if (scene.queueExample) {
    if (
      binding.promptVersion !== AUTHORED_QUEUE_DIRECTOR_VERSION ||
      !same(
        ChannelExecutionPlanV1Schema.parse(
          queueExamplePlan(title, scene.queueExample, binding.source.captions),
        ),
        plan,
      )
    )
      throw Error("Execution differs from the pre-authored queue mechanism.");
  } else if (binding.promptVersion === AUTHORED_QUEUE_DIRECTOR_VERSION)
    throw Error("Missing pre-authored queue mechanism.");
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
