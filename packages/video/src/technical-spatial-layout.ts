import {
  ObjectDiagramPropsSchema,
  TECHNICAL_TOPOLOGY_VERSION,
  TECHNICAL_ENTRANCE_VERSION,
  TECHNICAL_LIFECYCLE_VERSION,
  TECHNICAL_DISCONNECT_VERSION,
  TECHNICAL_CAUSAL_VERSION,
  supportsTechnicalDisconnect,
  technicalLifecycleTargets,
  technicalEntranceTargets,
  technicalTopologyCompatible,
  type ObjectDiagramProps,
  type ResolvedScene,
  type VideoManifest,
} from "@framepilot/schemas";
import type { TechnicalSpatialSlots } from "./object-diagram-layout.ts";

function diagram(entry: ResolvedScene): ObjectDiagramProps | undefined {
  const scene = entry.scene;
  if (
    (entry.choreography?.continuity !== TECHNICAL_TOPOLOGY_VERSION &&
      entry.choreography?.continuity !== TECHNICAL_ENTRANCE_VERSION &&
      entry.choreography?.continuity !== TECHNICAL_LIFECYCLE_VERSION &&
      entry.choreography?.continuity !== TECHNICAL_DISCONNECT_VERSION &&
      entry.choreography?.continuity !== TECHNICAL_CAUSAL_VERSION) ||
    entry.architectureArtwork?.version !== 2 ||
    scene.type !== "diagram" ||
    !("objectVersion" in scene.props) ||
    scene.props.transportPresentation ||
    scene.props.groups.length
  )
    return undefined;
  return ObjectDiagramPropsSchema.parse({
    ...scene.props,
    artworkPresentation: entry.architectureArtwork,
  });
}

// A run reserves only its peak concurrent roster, not the union of every
// historical identity. Allocation is deterministic from the frozen manifest.
// No future object is inserted into the current visible graph.
export function technicalSpatialLayout(manifest: VideoManifest) {
  const result = new Map<string, TechnicalSpatialSlots>();
  let run: { entry: ResolvedScene; props: ObjectDiagramProps }[] = [];

  function flush() {
    if (
      run.length > 1 ||
      (run.length === 1 &&
        run[0]!.entry.choreography?.continuity === TECHNICAL_CAUSAL_VERSION &&
        run[0]!.entry.choreography.objectAnimation.plan.events.some(
          (event) =>
            event.type === "probe" ||
            (event.type === "state" && event.status === "trial"),
        )) ||
      (run.length === 1 &&
        (run[0]!.entry.choreography?.continuity ===
          TECHNICAL_LIFECYCLE_VERSION ||
          run[0]!.entry.choreography?.continuity ===
            TECHNICAL_DISCONNECT_VERSION ||
          run[0]!.entry.choreography?.continuity ===
            TECHNICAL_CAUSAL_VERSION) &&
        run[0]!.entry.choreography.objectAnimation.plan.events.some(
          (event) =>
            event.type === "enter" ||
            event.type === "exit" ||
            event.type === "draw" ||
            event.type === "disconnect",
        )) ||
      (run.length === 1 &&
        run[0]!.entry.choreography?.continuity === TECHNICAL_ENTRANCE_VERSION &&
        technicalEntranceTargets(manifest.scenes, run[0]!.entry.scene.id)
          .length > 0)
    ) {
      const template = run.reduce(
        (largest, item) =>
          item.props.nodes.length > largest.props.nodes.length ? item : largest,
        run[0]!,
      ).props;
      let previous = new Map<string, number>();
      for (const { entry, props } of run) {
        const next = new Map<string, number>();
        for (const node of props.nodes) {
          const slot = previous.get(node.id);
          if (slot !== undefined) next.set(node.id, slot);
        }
        const used = new Set(next.values());
        for (const node of props.nodes) {
          if (next.has(node.id)) continue;
          let slot = 0;
          while (used.has(slot)) slot++;
          if (slot >= template.nodes.length)
            throw new Error("Technical spatial capacity exceeded.");
          next.set(node.id, slot);
          used.add(slot);
        }
        result.set(entry.scene.id, {
          template,
          slots: props.nodes.map((node) => next.get(node.id)!),
          ...(entry.choreography?.continuity === TECHNICAL_ENTRANCE_VERSION ||
          entry.choreography?.continuity === TECHNICAL_LIFECYCLE_VERSION ||
          supportsTechnicalDisconnect(entry.choreography?.continuity)
            ? {
                entranceTargets: technicalEntranceTargets(
                  manifest.scenes,
                  entry.scene.id,
                  entry.choreography!.continuity,
                ),
              }
            : {}),
          ...(entry.choreography?.continuity === TECHNICAL_LIFECYCLE_VERSION ||
          supportsTechnicalDisconnect(entry.choreography?.continuity)
            ? {
                lifecycle: technicalLifecycleTargets(
                  manifest.scenes,
                  entry.scene.id,
                  entry.choreography!.continuity,
                ),
              }
            : {}),
        });
        previous = next;
      }
    }
    run = [];
  }

  for (const entry of manifest.scenes) {
    const props = diagram(entry);
    if (!props) {
      flush();
      continue;
    }
    const last = run.at(-1);
    if (
      last &&
      (last.entry.choreography?.continuity !== entry.choreography?.continuity ||
        !technicalTopologyCompatible(last.entry, entry))
    )
      flush();
    run.push({ entry, props });
  }
  flush();
  return result;
}
