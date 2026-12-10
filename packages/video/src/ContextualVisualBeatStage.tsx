import {
  cinematicSystemRole,
  type ChannelVisualBeatFrame,
  type CinematicFrame,
  type VideoFormat,
  type compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import { CinematicEditorialStage } from "./CinematicEditorialStage.tsx";
import type { StudyCutaway } from "./CinematicStudy.tsx";
import type { StateDirectedWorkspaceShot } from "./state-directed-workspace.ts";
import { ease } from "./cinematic-motion.ts";
import { themeTokens } from "./layout.ts";

type Composition = ReturnType<typeof compileChannelSemanticPlanV1>;
type Props = {
  world: CinematicFrame;
  composition: Composition;
  format: VideoFormat;
  frame: number;
  burnedIn: boolean;
  action: ChannelVisualBeatFrame;
};

type Note = { text: string; selected?: boolean; boundary?: boolean };

// A contextual insert looks at assets already staged by the compiled world.
// The same authored actor action and semantic state continue through the cut.
export function ContextualVisualBeatStage({
  world,
  composition,
  format,
  frame,
  burnedIn,
  action,
  fallback,
}: Props & { fallback: React.ReactNode }) {
  const { beat, progress, state, directed } = action;
  const isStudy =
    world.world === "illustrated-study-v1" ||
    world.world === "illustrated-study-v2";
  let studyCutaway: StudyCutaway | undefined;
  let direction: StateDirectedWorkspaceShot | undefined;
  let inspection:
    { subject: "controller" | "tool"; progress: number } | undefined;
  let notes: Note[] = [];

  if (beat.kind === "communication") {
    // Only the v2 workspace guarantees the event uses its fixed two ports.
    if (world.world !== "system-workspace-v2" || directed) return fallback;
    return (
      <CinematicEditorialStage
        world={world}
        composition={composition}
        format={format}
        frame={frame}
        burnedIn={burnedIn}
        direction={{
          from: "exchange",
          to: "exchange",
          mix: 1,
          elapsed: world.elapsed,
          drift: 0,
        }}
      />
    );
  }
  if (beat.kind === "establish") return fallback;

  if (isStudy) {
    const staged = (index: number) => {
      const { kind } = state.objects[index]!;
      const task =
        world.world === "illustrated-study-v2" ? world.task : "laptop";
      const prop =
        world.world === "illustrated-study-v2" ? world.prop : "phone";
      if (kind === task) return "task";
      if (kind === prop) return "prop";
      return null;
    };
    if (beat.kind === "choice") {
      const [a, b] = beat.options;
      const first = staged(a!);
      const second = staged(b!);
      if (!first || !second || first === second) return fallback;
      const physicalOrder = first === "task" ? [a!, b!] : [b!, a!];
      studyCutaway = {
        focus: "desk",
        highlight: staged(beat.selected)!,
        progress,
      };
      notes = physicalOrder.map((index) => ({
        text: state.objects[index]!.label,
        selected: index === beat.selected,
      }));
    } else if (beat.kind === "goal") {
      if (state.objects[beat.actor]!.kind !== "person") return fallback;
      studyCutaway = { focus: "person", progress };
      notes = [{ text: beat.assignment }];
    } else {
      const focus = staged(beat.object);
      if (!focus) return fallback;
      studyCutaway = { focus, highlight: focus, progress };
    }
  } else {
    if (beat.kind === "choice") return fallback;
    const object =
      state.objects[beat.kind === "goal" ? beat.actor : beat.object]!;
    const role = cinematicSystemRole(object.kind);
    if (role !== "processor" && role !== "endpoint") return fallback;
    const to = role === "processor" ? "controller" : "tool";
    direction = {
      from: world.shot.camera,
      to,
      mix: ease(progress * 3.25),
      elapsed: world.elapsed,
      drift: 0.11 * ease(progress),
    };
    if (beat.kind === "goal") notes = [{ text: beat.assignment }];
    if (beat.kind === "operation" && beat.action === "inspect")
      inspection = { subject: to, progress };
  }
  if (beat.kind === "operation")
    notes = [{ text: state.objects[beat.object]!.label }];
  if (beat.kind === "evidence")
    notes = [
      { text: beat.observed },
      { text: beat.limitation, boundary: true },
    ];

  const { theme } = composition.profile;
  const portrait = format.height > format.width;
  const size = portrait ? 42 : 40;
  return (
    <div
      data-contextual-beat={beat.kind}
      style={{
        position: "relative",
        width: format.width,
        height: format.height,
      }}
    >
      <CinematicEditorialStage
        world={world}
        composition={composition}
        format={format}
        frame={frame}
        burnedIn={burnedIn}
        direction={direction}
        studyCutaway={studyCutaway}
        inspection={inspection}
        hideWorldLabels
      />
      <div
        style={{
          position: "absolute",
          top: format.height * (portrait ? 0.085 : 0.095),
          left: format.width * 0.075,
          right: format.width * 0.075,
          display: "flex",
          justifyContent: beat.kind === "choice" ? "space-between" : undefined,
          flexDirection: beat.kind === "evidence" ? "column" : "row",
          alignItems: "start",
          gap: beat.kind === "evidence" ? 9 : 25,
          fontFamily: themeTokens(theme).fontFamily,
          pointerEvents: "none",
        }}
      >
        {notes.map(({ text, boundary, selected }, index) => (
          <div
            key={`${index}:${text}`}
            data-contextual-note={text}
            data-contextual-boundary={boundary}
            data-contextual-selected={selected}
            style={{
              color: theme.foreground,
              background: theme.background,
              borderInlineStart: `${boundary ? 2 : 5}px solid ${boundary ? theme.foreground : theme.accent}`,
              borderRadius: isStudy ? "0 9px 9px 0" : undefined,
              fontSize: boundary ? size * 0.85 : size,
              fontWeight: selected === false || boundary ? 560 : 730,
              letterSpacing: isStudy ? undefined : "0.015em",
              lineHeight: 1.16,
              padding: "10px 18px",
              opacity: selected === false ? 0.79 : 1,
              maxWidth:
                beat.kind === "choice" ? "47%" : portrait ? "88%" : "55%",
              overflowWrap: "anywhere",
            }}
          >
            {text}
          </div>
        ))}
      </div>
    </div>
  );
}
