import {
  cinematicSystemRole,
  type compileChannelSemanticPlanV1,
  type compileChannelEditorialLayoutV1,
} from "@framepilot/schemas";
import { ease } from "./cinematic-motion.ts";

type Composition = ReturnType<typeof compileChannelSemanticPlanV1>;
type Track = NonNullable<
  ReturnType<typeof compileChannelEditorialLayoutV1>["cinematic"]
>;
type Camera = "workspace" | "controller" | "exchange" | "tool";

export type StateDirectedWorkspaceShot = {
  from: Camera;
  to: Camera;
  mix: number;
  elapsed: number;
  drift: number;
};

// Preview-only visual interpretation of already validated states. No
// narration keyword rules, new semantic updates, invented transfers or
// modification of the authenticated model plan. Frame-addressable, so
// parallel rendering and arbitrary seeking produce the same result.
export function stateDirectedWorkspaceShot(
  composition: Composition,
  cinematic: Track,
  frame: number,
): StateDirectedWorkspaceShot {
  composition.at(frame);
  const { phases, plan, source } = composition;
  const controller = plan.objects.findIndex(
    ({ kind }) => cinematicSystemRole(kind) === "processor",
  );
  const tool = plan.objects.findIndex(
    ({ kind }) => cinematicSystemRole(kind) === "endpoint",
  );
  if (controller < 0 || tool < 0)
    throw new Error("State-directed preview requires system roles.");
  const cameraFor = (index: number): Camera =>
    index === controller ? "controller" : "tool";
  const active = phases.findIndex(
    (phase) => frame >= phase.startFrame && frame < phase.endFrame,
  );
  if (active < 0)
    return { from: "workspace", to: "workspace", mix: 1, elapsed: 0, drift: 0 };
  const targets: Camera[] = [];
  for (let i = 0; i <= active; i++) {
    const phase = phases[i]!;
    const prior = phases[i - 1];
    const authored = cinematic.at(phase.startFrame);
    if (authored.world !== "system-workspace-v2")
      throw new Error("State-directed preview requires system-workspace-v2.");
    // Always frame both endpoints for an active or held transfer. Never
    // ease out of a close-up during the actual packet delivery.
    if (phase.event) {
      targets.push("exchange");
      continue;
    }
    const selected = authored.shot.camera;
    if (i === 0 || selected === "controller" || selected === "tool") {
      targets.push(selected === "exchange" ? "workspace" : selected);
      continue;
    }
    // A real intake cue gets the establishing view and retains its
    // original authored time clock; it must not restart on a camera change.
    if (
      authored.shot.intake &&
      authored.shot.fromCaptionId === source.captions[i]!.id
    ) {
      targets.push("workspace");
      continue;
    }
    const roles = [controller, tool];
    const changed = roles.filter(
      (index) => phase.states[index] !== prior?.states[index],
    );
    const uncertain = changed.find((index) =>
      ["uncertain", "failed", "timed-out"].includes(phase.states[index]!),
    );
    if (uncertain !== undefined) {
      targets.push(cameraFor(uncertain));
    } else if (changed.length === 1) {
      targets.push(cameraFor(changed[0]!));
    } else if (prior?.event && roles.includes(prior.event.to)) {
      targets.push(cameraFor(prior.event.to));
    } else {
      const processing = roles.filter(
        (index) => phase.states[index] === "processing",
      );
      const previous = targets.at(-1);
      targets.push(
        processing.length === 1
          ? cameraFor(processing[0]!)
          : previous === "controller" || previous === "tool"
            ? previous
            : "workspace",
      );
    }
  }
  const phase = phases[active]!;
  const to = targets[active]!;
  const from = targets[active - 1] ?? to;
  const elapsed = Math.max(
    0,
    (Math.min(frame, phase.activeEndFrame - 1) - phase.startFrame) / source.fps,
  );
  const duration = Math.max(
    1 / source.fps,
    (phase.activeEndFrame - phase.startFrame - 1) / source.fps,
  );
  // Deterministic restrained push-in on active individual work; no
  // oscillation of the endpoints while a packet is in flight.
  const processing =
    phase.states[to === "controller" ? controller : tool] === "processing";
  const drift =
    (to === "controller" || to === "tool") && processing
      ? (0.025 * (1 + Math.sin((frame / source.fps) * 1.25))) / 2
      : 0;
  return {
    from,
    to,
    mix: phase.event ? 1 : ease(elapsed / Math.min(0.65, duration)),
    elapsed,
    drift,
  };
}
