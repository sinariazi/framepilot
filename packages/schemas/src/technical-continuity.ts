import type { ResolvedScene } from "./manifest.ts";
import type {
  ObjectAnimationEvent,
  ObjectStatus,
} from "./object-animations.ts";

// Versioned, renderer-independent technical state. A world is an exact
// ordered graph and artwork roster, not a match inferred from a title.
export const TECHNICAL_CONTINUITY_VERSION = "adjacent-architecture-v1" as const;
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
): string | undefined {
  if (
    events.some((event) =>
      ["enter", "exit", "draw", "move"].includes(event.type),
    )
  )
    return "Persistent architecture requires fixed visible nodes and routes; use state and traffic actions.";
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

export function resolveTechnicalContinuity(scenes: readonly ResolvedScene[]) {
  const starts = new Map<string, readonly TechnicalNodeState[]>();
  const issues: { index: number; message: string }[] = [];
  let previous: { key: string; states: TechnicalNodeState[] } | undefined;
  for (const [index, entry] of scenes.entries()) {
    if (entry.choreography?.continuity !== TECHNICAL_CONTINUITY_VERSION) {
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
    const initial = previous && previous.key === key ? previous.states : [];
    const events = entry.choreography.objectAnimation.plan.events;
    const issue = technicalTrafficIssue(events, initial);
    if (issue) issues.push({ index, message: issue });
    starts.set(
      entry.scene.id,
      initial.map((item) => ({ ...item })),
    );
    previous = { key, states: terminal(events, initial) };
  }
  return { starts, issues, previous };
}

// Planning the next scene sees only the already compiled prefix. Unmarked
// history, a changed roster, or an interruption resets the world.
export function technicalInitialStates(
  scenes: readonly ResolvedScene[],
  sceneId: string,
): readonly TechnicalNodeState[] {
  const index = scenes.findIndex((entry) => entry.scene.id === sceneId);
  if (index < 0) return [];
  const key = worldKey(scenes[index]!);
  const { previous, issues } = resolveTechnicalContinuity(
    scenes.slice(0, index),
  );
  if (issues.length) throw Error("Invalid previous technical world.");
  return previous && key && previous.key === key
    ? previous.states.map((item) => ({ ...item }))
    : [];
}
