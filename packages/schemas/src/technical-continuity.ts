import type { ResolvedScene } from "./manifest.ts";
import type {
  ObjectAnimationEvent,
  ObjectStatus,
} from "./object-animations.ts";

// Versioned, renderer-independent technical state. V1 requires the exact
// ordered graph; V2 also retains exact shared identities across topology cuts.
export const TECHNICAL_CONTINUITY_VERSION = "adjacent-architecture-v1" as const;
export const TECHNICAL_TOPOLOGY_VERSION =
  "adjacent-architecture-topology-v2" as const;
export const TECHNICAL_ENTRANCE_VERSION =
  "adjacent-architecture-entrance-v3" as const;
export type TechnicalContinuityVersion =
  | typeof TECHNICAL_CONTINUITY_VERSION
  | typeof TECHNICAL_TOPOLOGY_VERSION
  | typeof TECHNICAL_ENTRANCE_VERSION;
export type TechnicalNodeState = { nodeId: string; status: ObjectStatus };

function worldKey(entry: ResolvedScene): string | undefined {
  const scene = entry.scene;
  if (
    entry.architectureArtwork?.version !== 2 ||
    scene.type !== "diagram" ||
    !("objectVersion" in scene.props) ||
    scene.props.transportPresentation
  )
    return undefined;
  const { nodes, groups, edges, layout } = scene.props;
  return JSON.stringify({
    nodes,
    groups,
    edges,
    layout,
    artwork: entry.architectureArtwork,
  });
}

export function unavailableTechnicalNode(status: ObjectStatus | undefined) {
  return status === "blocked" || status === "failed";
}

// This policy intentionally represents ordinary delivered traffic separately
// from an explicitly narrated limited recovery probe. It does not infer a
// successful response, capacity, or recovery from a probe.
export function technicalTrafficIssue(
  events: readonly ObjectAnimationEvent[],
  initial: readonly TechnicalNodeState[],
  entranceTargets?: readonly string[],
): string | undefined {
  if (
    events.some(
      (event) =>
        ["exit", "draw", "move"].includes(event.type) ||
        (event.type === "enter" && entranceTargets === undefined),
    )
  )
    return "Persistent architecture requires fixed visible nodes and routes; use state and traffic actions.";
  if (entranceTargets !== undefined) {
    const required = new Set(entranceTargets);
    if (
      required.size !== entranceTargets.length ||
      initial.some((item) => required.has(item.nodeId))
    )
      return "Invalid derived technical entrance targets.";
    const entrances = new Map<string, number>();
    for (const event of events) {
      if (event.type !== "enter") continue;
      if (!required.has(event.nodeId) || entrances.has(event.nodeId))
        return "Only newly introduced technical nodes may enter, exactly once.";
      entrances.set(event.nodeId, event.endFrame);
    }
    if (entrances.size !== required.size)
      return "Every newly introduced technical node requires a caption-anchored entrance.";
    for (const event of events) {
      if (event.type === "enter") continue;
      const targets =
        "nodeId" in event ? [event.nodeId] : [event.from, event.to];
      if (targets.some((id) => (entrances.get(id) ?? 0) > event.startFrame))
        return "Technical actions require a completed component entrance.";
    }
  }
  const states = events
    .filter((event) => event.type === "state")
    .sort((a, b) => a.startFrame - b.startFrame);
  const base = new Map(initial.map((item) => [item.nodeId, item.status]));
  const statusAt = (id: string, frame: number) =>
    states
      .filter((event) => event.nodeId === id && event.startFrame <= frame)
      .at(-1)?.status ?? base.get(id);
  for (const event of events) {
    if (event.type !== "packet" && event.type !== "probe") continue;
    const boundaries = [
      event.startFrame,
      ...states
        .filter(
          (state) =>
            (state.nodeId === event.from || state.nodeId === event.to) &&
            state.startFrame > event.startFrame &&
            state.startFrame < event.endFrame,
        )
        .map((state) => state.startFrame),
    ];
    for (const frame of boundaries) {
      const sender = statusAt(event.from, frame);
      const receiver = statusAt(event.to, frame);
      if (
        unavailableTechnicalNode(sender) ||
        (event.type === "packet" && unavailableTechnicalNode(receiver))
      )
        return "Ordinary delivered traffic cannot use a failed or blocked endpoint. Show rejection or recovery, or select a healthy route.";
      if (event.type === "probe" && sender !== "trial")
        return "Recovery probe requires the sender to remain in trial state.";
    }
  }
  return undefined;
}

function terminal(
  events: readonly ObjectAnimationEvent[],
  initial: readonly TechnicalNodeState[],
) {
  const states = new Map(initial.map((item) => [item.nodeId, item.status]));
  for (const event of [...events].sort((a, b) => a.startFrame - b.startFrame))
    if (event.type === "state") states.set(event.nodeId, event.status);
  return [...states].map(([nodeId, status]) => ({ nodeId, status }));
}

type PreviousTechnicalScene = {
  key: string;
  entry: ResolvedScene;
  version: TechnicalContinuityVersion;
  states: TechnicalNodeState[];
};

// Only explicitly recurring, unchanged identities carry state. A removed
// node is forgotten, and a later reappearance starts without inherited state.
function inherited(
  previous: PreviousTechnicalScene | undefined,
  entry: ResolvedScene,
  key: string | undefined,
  version: TechnicalContinuityVersion,
): TechnicalNodeState[] {
  if (!previous || !key || previous.version !== version) return [];
  if (previous.key === key) return previous.states.map((item) => ({ ...item }));
  if (version === TECHNICAL_CONTINUITY_VERSION) return [];
  if (!technicalTopologyCompatible(previous.entry, entry)) return [];
  const after = entry.scene;
  if (after.type !== "diagram" || !("objectVersion" in after.props)) return [];
  const ids = new Set(after.props.nodes.map((node) => node.id));
  return previous.states
    .filter((item) => ids.has(item.nodeId))
    .map((item) => ({ ...item }));
}

// Shared semantic boundary for state carryover and spatial projection.
// It deliberately does not require a node to have an explicit status.
export function technicalTopologyCompatible(
  previousEntry: ResolvedScene,
  nextEntry: ResolvedScene,
): boolean {
  if (!worldKey(previousEntry) || !worldKey(nextEntry)) return false;
  const before = previousEntry.scene;
  const after = nextEntry.scene;
  if (
    before.type !== "diagram" ||
    after.type !== "diagram" ||
    !("objectVersion" in before.props) ||
    !("objectVersion" in after.props)
  )
    return false;
  if (
    before.props.layout !== after.props.layout ||
    JSON.stringify(before.props.groups) !== JSON.stringify(after.props.groups)
  )
    return false;
  const oldNodes = new Map(before.props.nodes.map((node) => [node.id, node]));
  const oldArtwork = new Map(
    previousEntry.architectureArtwork?.nodes.map((node) => [
      node.nodeId,
      node.assetId,
    ]),
  );
  const newArtwork = new Map(
    nextEntry.architectureArtwork?.nodes.map((node) => [
      node.nodeId,
      node.assetId,
    ]),
  );
  const shared = after.props.nodes.filter((node) => oldNodes.has(node.id));
  if (
    !shared.length ||
    shared.some(
      (node) =>
        JSON.stringify(node) !== JSON.stringify(oldNodes.get(node.id)) ||
        oldArtwork.get(node.id) !== newArtwork.get(node.id),
    )
  )
    return false;
  const ids = new Set(shared.map((node) => node.id));
  if (
    before.props.nodes
      .filter((node) => ids.has(node.id))
      .some((node, index) => node.id !== shared[index]?.id)
  )
    return false;
  return true;
}

// Graph eligibility is independent of terminal status. An unbound preceding
// artwork scene is allowed during transactional caption/media replacement;
// it does not contribute operational state until rebound.
export function technicalEntranceTargets(
  scenes: readonly ResolvedScene[],
  sceneId: string,
): string[] {
  const index = scenes.findIndex((entry) => entry.scene.id === sceneId);
  if (index <= 0) return [];
  const previous = scenes[index - 1]!;
  const entry = scenes[index]!;
  if (
    previous.choreography &&
    previous.choreography.continuity !== TECHNICAL_ENTRANCE_VERSION
  )
    return [];
  if (!technicalTopologyCompatible(previous, entry)) return [];
  const before = previous.scene;
  const after = entry.scene;
  if (
    before.type !== "diagram" ||
    after.type !== "diagram" ||
    !("objectVersion" in before.props) ||
    !("objectVersion" in after.props) ||
    before.objectAnimation
  )
    return [];
  const ids = new Set(before.props.nodes.map((node) => node.id));
  return after.props.nodes
    .filter((node) => !ids.has(node.id))
    .map((node) => node.id);
}

export function resolveTechnicalContinuity(scenes: readonly ResolvedScene[]) {
  const starts = new Map<string, readonly TechnicalNodeState[]>();
  const issues: { index: number; message: string }[] = [];
  let previous: PreviousTechnicalScene | undefined;
  for (const [index, entry] of scenes.entries()) {
    const binding = entry.choreography;
    const version = binding?.continuity;
    if (
      !binding ||
      (version !== TECHNICAL_CONTINUITY_VERSION &&
        version !== TECHNICAL_TOPOLOGY_VERSION &&
        version !== TECHNICAL_ENTRANCE_VERSION)
    ) {
      previous = undefined;
      continue;
    }
    const key = worldKey(entry);
    if (!key) {
      issues.push({
        index,
        message:
          "Persistent technical state requires version-2 standard artwork.",
      });
      previous = undefined;
      continue;
    }
    const initial = inherited(previous, entry, key, version);
    const events = binding.objectAnimation.plan.events;
    const issue = technicalTrafficIssue(
      events,
      initial,
      version === TECHNICAL_ENTRANCE_VERSION
        ? technicalEntranceTargets(scenes, entry.scene.id)
        : undefined,
    );
    if (issue) issues.push({ index, message: issue });
    starts.set(
      entry.scene.id,
      initial.map((item) => ({ ...item })),
    );
    previous = { key, entry, version, states: terminal(events, initial) };
  }
  return { starts, issues, previous };
}

// Planning sees only the already compiled prefix. V1 requires the exact
// graph; V2 also accepts compatible changes in the adjacent roster or edges.
export function technicalInitialStates(
  scenes: readonly ResolvedScene[],
  sceneId: string,
  version: TechnicalContinuityVersion = TECHNICAL_CONTINUITY_VERSION,
): readonly TechnicalNodeState[] {
  const index = scenes.findIndex((entry) => entry.scene.id === sceneId);
  if (index < 0) return [];
  const key = worldKey(scenes[index]!);
  const { previous, issues } = resolveTechnicalContinuity(
    scenes.slice(0, index),
  );
  if (issues.length) throw Error("Invalid previous technical world.");
  return inherited(previous, scenes[index]!, key, version);
}
