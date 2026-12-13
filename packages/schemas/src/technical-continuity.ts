import type { ResolvedScene } from "./manifest.ts";
import { architectureArtworkForDiagram } from "./diagram-objects.ts";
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
export const TECHNICAL_LIFECYCLE_VERSION =
  "adjacent-architecture-lifecycle-v4" as const;
export const TECHNICAL_DISCONNECT_VERSION =
  "adjacent-architecture-disconnect-v5" as const;
export const TECHNICAL_CAUSAL_VERSION =
  "adjacent-architecture-causal-v6" as const;
export type TechnicalContinuityVersion =
  | typeof TECHNICAL_CONTINUITY_VERSION
  | typeof TECHNICAL_TOPOLOGY_VERSION
  | typeof TECHNICAL_ENTRANCE_VERSION
  | typeof TECHNICAL_LIFECYCLE_VERSION
  | typeof TECHNICAL_DISCONNECT_VERSION
  | typeof TECHNICAL_CAUSAL_VERSION;
export type TechnicalLifecycleTargets = {
  exitTargets: readonly string[];
  drawTargets: readonly string[];
  disconnectTargets?: readonly string[];
  causalRecovery?: true;
};
export type TechnicalNodeState = {
  nodeId: string;
  status: ObjectStatus;
  probeCompleted?: true;
};

export function supportsTechnicalDisconnect(
  version: TechnicalContinuityVersion | undefined,
) {
  return (
    version === TECHNICAL_DISCONNECT_VERSION ||
    version === TECHNICAL_CAUSAL_VERSION
  );
}

type TechnicalWorld = Pick<ResolvedScene, "scene" | "architectureArtwork">;

function worldKey(entry: TechnicalWorld): string | undefined {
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
  lifecycle?: TechnicalLifecycleTargets,
): string | undefined {
  if (
    events.some(
      (event) =>
        event.type === "move" ||
        (event.type === "disconnect" &&
          lifecycle?.disconnectTargets === undefined) ||
        (!lifecycle && (event.type === "exit" || event.type === "draw")) ||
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
  if (lifecycle) {
    const allowedExits = new Set(lifecycle.exitTargets);
    const allowedDraws = new Set(lifecycle.drawTargets);
    const exits = new Map<string, number>();
    const draws = new Set<string>();
    const disconnects = new Map<string, number>();
    for (const event of events) {
      if (event.type === "exit") {
        if (!allowedExits.has(event.nodeId) || exits.has(event.nodeId))
          return "Only departing technical nodes may exit, at most once.";
        exits.set(event.nodeId, event.startFrame);
      } else if (event.type === "draw") {
        const id = event.from + ":" + event.to;
        if (!allowedDraws.has(id) || draws.has(id))
          return "Only newly introduced technical routes may be drawn, at most once.";
        draws.add(id);
      } else if (event.type === "disconnect") {
        const id = event.from + ":" + event.to;
        if (!lifecycle.disconnectTargets?.includes(id) || disconnects.has(id))
          return "Only departing routes between surviving nodes may disconnect, at most once.";
        disconnects.set(id, event.startFrame);
      }
    }
    for (const event of events) {
      if (event.type === "exit") continue;
      if (
        "from" in event &&
        event.type !== "disconnect" &&
        event.endFrame >
          (disconnects.get(event.from + ":" + event.to) ?? Infinity)
      )
        return "Route actions must finish before disconnection begins.";
      const targets =
        "nodeId" in event ? [event.nodeId] : [event.from, event.to];
      if (targets.some((id) => (exits.get(id) ?? Infinity) < event.endFrame))
        return "Technical actions must finish before component exit begins.";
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
      if (
        lifecycle?.causalRecovery &&
        event.type === "packet" &&
        (sender === "trial" || receiver === "trial")
      )
        return "Ordinary traffic cannot use an endpoint in a recovery trial; use a limited probe or a healthy route.";
      if (event.type === "probe" && sender !== "trial")
        return "Recovery probe requires the sender to remain in trial state.";
    }
  }
  return lifecycle?.causalRecovery
    ? evaluateTechnicalRecovery(events, initial).issue
    : undefined;
}

// A completed probe is evidence of an attempt, not evidence of success.
// The result must remain a separately narrated state cue. This derived
// evidence follows the same identity and compatibility boundaries as state.
function evaluateTechnicalRecovery(
  events: readonly ObjectAnimationEvent[],
  initial: readonly TechnicalNodeState[],
): { states: TechnicalNodeState[]; issue?: string } {
  const states = new Map(initial.map((item) => [item.nodeId, { ...item }]));
  const attempts = new Map<string, number>();
  const trialEnds = new Map<string, number>();
  for (const item of initial) {
    if (item.status === "trial" && item.probeCompleted)
      attempts.set(item.nodeId, 0);
  }
  const fail = (issue: string) => ({ states: [...states.values()], issue });
  for (const event of [...events].sort((a, b) => a.startFrame - b.startFrame)) {
    if (event.type === "state") {
      const previous = states.get(event.nodeId)?.status;
      if (
        previous === "trial" &&
        (event.status === "ready" || event.status === "succeeded") &&
        (attempts.get(event.nodeId) ?? Infinity) > event.startFrame
      )
        return fail(
          "Recovery success requires a completed limited probe before the result.",
        );
      states.set(event.nodeId, { nodeId: event.nodeId, status: event.status });
      attempts.delete(event.nodeId);
      trialEnds.delete(event.nodeId);
      if (event.status === "trial") trialEnds.set(event.nodeId, event.endFrame);
    } else if (event.type === "probe") {
      if (
        (trialEnds.get(event.from) ?? 0) > event.startFrame ||
        events.some(
          (other) =>
            other.type === "state" &&
            other.nodeId === event.from &&
            other.startFrame < event.endFrame &&
            event.startFrame < other.endFrame,
        )
      )
        return fail(
          "A limited probe requires a completed trial-state cue and no concurrent sender state transition.",
        );
      if (attempts.has(event.from))
        return fail(
          "A recovery trial permits only one limited probe before a new narrated trial.",
        );
      attempts.set(event.from, event.endFrame);
    }
  }
  return {
    states: [...states.values()].map((item) =>
      item.status === "trial" && attempts.has(item.nodeId)
        ? { ...item, probeCompleted: true as const }
        : { nodeId: item.nodeId, status: item.status },
    ),
  };
}

function terminal(
  events: readonly ObjectAnimationEvent[],
  initial: readonly TechnicalNodeState[],
  version: TechnicalContinuityVersion,
) {
  if (version === TECHNICAL_CAUSAL_VERSION)
    return evaluateTechnicalRecovery(events, initial).states;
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
  previousEntry: TechnicalWorld,
  nextEntry: TechnicalWorld,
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
  version: TechnicalContinuityVersion = TECHNICAL_ENTRANCE_VERSION,
): string[] {
  const index = scenes.findIndex((entry) => entry.scene.id === sceneId);
  if (index <= 0) return [];
  const previous = scenes[index - 1]!;
  const entry = scenes[index]!;
  if (previous.choreography && previous.choreography.continuity !== version)
    return [];
  if (!technicalTopologyCompatible(previous, entry)) return [];
  const before = previous.scene;
  const after = entry.scene;
  if (
    before.type !== "diagram" ||
    after.type !== "diagram" ||
    !("objectVersion" in before.props) ||
    !("objectVersion" in after.props) ||
    before.objectAnimation ||
    (supportsTechnicalDisconnect(version) &&
      (before.props.groups.length > 0 || after.props.groups.length > 0))
  )
    return [];
  const ids = new Set(before.props.nodes.map((node) => node.id));
  return after.props.nodes
    .filter((node) => !ids.has(node.id))
    .map((node) => node.id);
}

// The Worker binds artwork sequentially. For a future unbound scene, derive
// the same standard-artwork eligibility without modifying the frozen graph.
// Explicit creator animation and marked policy changes are hard boundaries.
function lifecycleNeighbor(
  entry: ResolvedScene | undefined,
  deriveArtwork = false,
  version: TechnicalContinuityVersion = TECHNICAL_LIFECYCLE_VERSION,
): ResolvedScene | undefined {
  if (
    !entry ||
    (entry.choreography && entry.choreography.continuity !== version)
  )
    return undefined;
  const scene = entry.scene;
  if (
    scene.type !== "diagram" ||
    !("objectVersion" in scene.props) ||
    scene.objectAnimation
  )
    return undefined;
  if (entry.architectureArtwork) return entry;
  if (!deriveArtwork) return undefined;
  const artwork = architectureArtworkForDiagram(scene.props, 2);
  return artwork ? { ...entry, architectureArtwork: artwork } : undefined;
}

// Exits and draws are permissions, not obligations. A changed graph alone
// cannot establish that the current narration describes the change.
export function technicalLifecycleTargets(
  scenes: readonly ResolvedScene[],
  sceneId: string,
  version: TechnicalContinuityVersion = TECHNICAL_LIFECYCLE_VERSION,
): TechnicalLifecycleTargets {
  const index = scenes.findIndex((entry) => entry.scene.id === sceneId);
  const entry = scenes[index];
  if (
    !entry ||
    !worldKey(entry) ||
    entry.scene.type !== "diagram" ||
    !("objectVersion" in entry.scene.props) ||
    (supportsTechnicalDisconnect(version) &&
      entry.scene.props.groups.length > 0)
  )
    return {
      exitTargets: [],
      drawTargets: [],
      ...(supportsTechnicalDisconnect(version)
        ? { disconnectTargets: [] }
        : {}),
      ...(version === TECHNICAL_CAUSAL_VERSION
        ? { causalRecovery: true as const }
        : {}),
    };
  const props = entry.scene.props;
  const before =
    index > 0
      ? lifecycleNeighbor(scenes[index - 1], false, version)
      : undefined;
  const after = lifecycleNeighbor(scenes[index + 1], true, version);
  const drawTargets: string[] = [];
  const exitTargets: string[] = [];
  const disconnectTargets: string[] = [];
  if (
    before &&
    technicalTopologyCompatible(before, entry) &&
    before.scene.type === "diagram" &&
    "objectVersion" in before.scene.props
  ) {
    const old = new Set(
      before.scene.props.edges.map((edge) => edge.from + ":" + edge.to),
    );
    for (const edge of props.edges) {
      const id = edge.from + ":" + edge.to;
      if (!old.has(id)) drawTargets.push(id);
    }
  }
  if (
    after &&
    technicalTopologyCompatible(entry, after) &&
    after.scene.type === "diagram" &&
    "objectVersion" in after.scene.props
  ) {
    const next = new Set(after.scene.props.nodes.map((node) => node.id));
    for (const node of props.nodes)
      if (!next.has(node.id)) exitTargets.push(node.id);
    const nextEdges = new Set(
      after.scene.props.edges.map((edge) => edge.from + ":" + edge.to),
    );
    for (const edge of props.edges) {
      const id = edge.from + ":" + edge.to;
      if (next.has(edge.from) && next.has(edge.to) && !nextEdges.has(id))
        disconnectTargets.push(id);
    }
  }
  return {
    exitTargets,
    drawTargets,
    ...(supportsTechnicalDisconnect(version) ? { disconnectTargets } : {}),
    ...(version === TECHNICAL_CAUSAL_VERSION
      ? { causalRecovery: true as const }
      : {}),
  };
}

export function resolveTechnicalContinuity(
  scenes: readonly ResolvedScene[],
  end = scenes.length,
) {
  const starts = new Map<string, readonly TechnicalNodeState[]>();
  const issues: { index: number; message: string }[] = [];
  let previous: PreviousTechnicalScene | undefined;
  for (const [index, entry] of scenes.slice(0, end).entries()) {
    const binding = entry.choreography;
    const version = binding?.continuity;
    if (
      !binding ||
      (version !== TECHNICAL_CONTINUITY_VERSION &&
        version !== TECHNICAL_TOPOLOGY_VERSION &&
        version !== TECHNICAL_ENTRANCE_VERSION &&
        version !== TECHNICAL_LIFECYCLE_VERSION &&
        version !== TECHNICAL_DISCONNECT_VERSION &&
        version !== TECHNICAL_CAUSAL_VERSION)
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
      version === TECHNICAL_ENTRANCE_VERSION ||
        version === TECHNICAL_LIFECYCLE_VERSION ||
        supportsTechnicalDisconnect(version)
        ? technicalEntranceTargets(scenes, entry.scene.id, version)
        : undefined,
      version === TECHNICAL_LIFECYCLE_VERSION ||
        supportsTechnicalDisconnect(version)
        ? technicalLifecycleTargets(scenes, entry.scene.id, version)
        : undefined,
    );
    if (issue) issues.push({ index, message: issue });
    starts.set(
      entry.scene.id,
      initial.map((item) => ({ ...item })),
    );
    previous = {
      key,
      entry,
      version,
      states: terminal(events, initial, version),
    };
  }
  return { starts, issues, previous };
}

// Planning inherits state only from the compiled prefix. V4 may inspect
// the following frozen graph to validate permitted departures.
export function technicalInitialStates(
  scenes: readonly ResolvedScene[],
  sceneId: string,
  version: TechnicalContinuityVersion = TECHNICAL_CONTINUITY_VERSION,
): readonly TechnicalNodeState[] {
  const index = scenes.findIndex((entry) => entry.scene.id === sceneId);
  if (index < 0) return [];
  const key = worldKey(scenes[index]!);
  const { previous, issues } = resolveTechnicalContinuity(scenes, index);
  if (issues.length) throw Error("Invalid previous technical world.");
  return inherited(previous, scenes[index]!, key, version);
}
