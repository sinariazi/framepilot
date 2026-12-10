import type {
  CinematicFrame,
  VideoFormat,
  compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import { CinematicStudy, type StudyCutaway } from "./CinematicStudy.tsx";
import { SystemWorkspace } from "./SystemWorkspace.tsx";
import type { StateDirectedWorkspaceShot } from "./state-directed-workspace.ts";

type Composition = ReturnType<typeof compileChannelSemanticPlanV1>;
export type CinematicObject = ReturnType<Composition["at"]>["objects"][number];
export type WorldFrame<T extends CinematicFrame["world"]> = Extract<
  CinematicFrame,
  { world: T }
>;

export function CinematicEditorialStage({
  world,
  composition,
  format,
  frame,
  burnedIn,
  direction,
  studyCutaway,
  inspection,
  hideWorldLabels,
}: {
  world: CinematicFrame;
  composition: Composition;
  format: VideoFormat;
  frame: number;
  burnedIn: boolean;
  direction?: StateDirectedWorkspaceShot;
  studyCutaway?: StudyCutaway;
  inspection?: { subject: "controller" | "tool"; progress: number };
  hideWorldLabels?: boolean;
}) {
  const portrait = format.height > format.width;
  const { theme, captions } = composition.profile;
  const caption = burnedIn
    ? activeCaption(composition.source.captions, frame, format.fps)
    : undefined;
  const now = composition.at(frame);
  const clockIndex = now.objects.findIndex(({ kind }) => kind === "clock");
  const waitingFrames =
    clockIndex < 0
      ? 0
      : composition.phases.reduce(
          (total, phase) =>
            total +
            (phase.states[clockIndex] === "waiting"
              ? Math.max(
                  0,
                  Math.min(frame, phase.activeEndFrame) - phase.startFrame,
                )
              : 0),
          0,
        );
  return (
    <div
      data-cinematic-world={world.world}
      data-cinematic-camera={direction?.to ?? world.shot.camera}
      data-cinematic-polish={direction ? "state-directed-v1" : undefined}
      style={{
        position: "relative",
        width: format.width,
        height: format.height,
        overflow: "hidden",
        background: theme.background,
      }}
    >
      {world.world === "system-workspace-v1" ||
      world.world === "system-workspace-v2" ? (
        <SystemWorkspace
          shot={world}
          portrait={portrait}
          accent={theme.accent}
          title={composition.plan.title}
          state={now}
          direction={direction}
          inspection={inspection}
          hideWorldLabels={hideWorldLabels}
        />
      ) : (
        <CinematicStudy
          shot={world}
          portrait={portrait}
          clockProgress={Math.min(1, waitingFrames / (format.fps * 2.4))}
          hasClock={clockIndex >= 0}
          cutaway={studyCutaway}
        />
      )}
      {caption && (
        <BrandCaption
          text={caption.text}
          format={format}
          theme={theme}
          style={captions}
        />
      )}
    </div>
  );
}
