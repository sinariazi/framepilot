import { Composition, registerRoot, Sequence, useCurrentFrame } from "remotion";
import {
  compileChannelSemanticChoreographyV1,
  compileChannelEditorialLayoutV1,
  compileChannelSemanticPlanV1,
  FormatSchema,
  LIMITS,
} from "@framepilot/schemas";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";
import {
  compileExecutionPreview,
  isExecutionPlan,
} from "./ChannelExecutionStage.tsx";
import { MechanismWorld, mechanismTopology } from "./MechanismWorld.tsx";
import { CinematicMechanismWorld } from "./CinematicMechanismWorld.tsx";
import { StoryExemplar, validateStoryExemplar } from "./StoryExemplar.tsx";
import {
  QueueMechanism,
  compileQueueMechanism,
  type QueueMechanismProps,
} from "./QueueMechanism.tsx";

import {
  SynchronousTrace,
  compileSynchronousTrace,
  type SynchronousTraceProps,
} from "./SynchronousTrace.tsx";

type Props = {
  profile: unknown;
  reference: unknown;
  source: unknown;
  plan: unknown;
  format: unknown;
  choreography?: unknown;
  presentation?: unknown;
  layoutTrack?: unknown;
  captionMode?: "burned-in" | "sidecar";
};

function Preview(props: Props) {
  const frame = useCurrentFrame();
  return (
    <ChannelSemanticVisualFrame
      {...props}
      frame={frame}
      captionMode={props.captionMode ?? "burned-in"}
    />
  );
}

// Separate opt-in composition. Existing preview and master IDs retain
// their original rendering behavior and authenticated property identity.
function StateDirectedPreview(props: Props) {
  const frame = useCurrentFrame();
  return (
    <ChannelSemanticVisualFrame
      {...props}
      frame={frame}
      captionMode={props.captionMode ?? "burned-in"}
      stateDirectedPreview
    />
  );
}

function compilePreview(props: Props) {
  const compiled = compileChannelSemanticPlanV1(
    props.profile,
    props.reference,
    props.source,
    props.plan,
  );
  const motion =
    props.choreography === undefined
      ? null
      : compileChannelSemanticChoreographyV1(compiled, props.choreography);
  if (props.layoutTrack !== undefined) {
    if (props.presentation !== "editorial-v1" || !motion)
      throw new Error(
        "Editorial layout track requires editorial presentation and choreography.",
      );
    compileChannelEditorialLayoutV1(compiled, motion, props.layoutTrack);
  }
  if (
    props.presentation !== undefined &&
    (props.presentation !== "editorial-v1" || !motion)
  )
    throw new Error("Editorial presentation requires valid choreography.");
  const format = FormatSchema.parse(props.format);
  if (format.fps !== compiled.source.fps)
    throw new Error("Semantic preview frame rate mismatch.");
  return { compiled, format };
}

function compileMechanismPreview(props: Props) {
  const resolved = compilePreview(props);
  mechanismTopology(resolved.compiled);
  if (
    props.captionMode !== undefined &&
    props.captionMode !== "burned-in" &&
    props.captionMode !== "sidecar"
  )
    throw new Error("Invalid channel caption mode.");
  if (
    props.captionMode !== "sidecar" &&
    resolved.compiled.source.captions.some(({ text }) => text.length > 120)
  )
    throw new Error("Burned-in caption exceeds 120 characters.");
  return resolved;
}

function MechanismPreview(props: Props) {
  const frame = useCurrentFrame();
  const { compiled, format } = compileMechanismPreview(props);
  return (
    <MechanismWorld
      composition={compiled}
      format={format}
      frame={frame}
      burnedIn={props.captionMode !== "sidecar"}
    />
  );
}

function CinematicMechanismPreview(props: Props) {
  const frame = useCurrentFrame();
  const { compiled, format } = compileMechanismPreview(props);
  return (
    <CinematicMechanismWorld
      composition={compiled}
      format={format}
      frame={frame}
      burnedIn={props.captionMode !== "sidecar"}
    />
  );
}

function compileStoryExemplar(props: Props) {
  const resolved = compileMechanismPreview(props);
  validateStoryExemplar(resolved.compiled);
  return resolved;
}

function StoryExemplarPreview(props: Props) {
  const frame = useCurrentFrame();
  const { compiled, format } = compileStoryExemplar(props);
  return (
    <StoryExemplar
      composition={compiled}
      format={format}
      frame={frame}
      burnedIn={props.captionMode !== "sidecar"}
    />
  );
}

type VideoProps = {
  format: unknown;
  scenes: Props[];
  captionMode: "burned-in" | "sidecar";
};

function EditorialVideo({ scenes, captionMode }: VideoProps) {
  let from = 0;
  return scenes.map((scene) => {
    const source = scene.source as {
      sceneId: string;
      durationInFrames: number;
    };
    const start = from;
    from += source.durationInFrames;
    return (
      <Sequence
        key={source.sceneId}
        from={start}
        durationInFrames={source.durationInFrames}
      >
        <Preview {...scene} captionMode={captionMode} />
      </Sequence>
    );
  });
}

function QueueMechanismPreview(props: QueueMechanismProps) {
  const frame = useCurrentFrame();
  return <QueueMechanism input={props} frame={frame} />;
}

function SynchronousTracePreview(props: SynchronousTraceProps) {
  return <SynchronousTrace input={props} frame={useCurrentFrame()} />;
}

// Private qualification entry, never registered in production.
function Root() {
  return (
    <>
      <Composition
        id="FramePilotSynchronousTraceReview"
        component={SynchronousTracePreview}
        defaultProps={
          {
            format: { width: 1920, height: 1080, fps: 30 },
            theme: {
              schemaVersion: 1,
              id: "systems-of-tomorrow",
              name: "Systems of Tomorrow",
              background: "#101E30",
              foreground: "#E4EDF5",
              accent: "#6ED4DF",
              font: "sans",
            },
            durationInFrames: 277,
            captions: [],
            title: "A request that cannot finish",
            actors: {
              client: "Checkout",
              service: "Order service",
              dependency: "Inventory service",
            },
            code: [
              "POST /orders:",
              "  order = read_request()",
              "  await inventory.reserve(order)",
              "  return confirmation",
            ],
            receiveLine: 1,
            awaitLine: 2,
            requests: [
              { id: "Order A", start: 20, accepted: 40, call: 50, blocked: 70 },
            ],
          } satisfies SynchronousTraceProps
        }
        width={1920}
        height={1080}
        fps={30}
        durationInFrames={277}
        calculateMetadata={({ props }) => {
          const compiled = compileSynchronousTrace(props);
          return {
            ...compiled.format,
            durationInFrames: compiled.durationInFrames,
          };
        }}
      />
      <Composition
        id="FramePilotQueueMechanismReview"
        component={QueueMechanismPreview}
        defaultProps={
          {
            format: { width: 1920, height: 1080, fps: 30 },
            theme: {
              schemaVersion: 1,
              id: "systems-of-tomorrow",
              name: "Systems of Tomorrow",
              background: "#101E30",
              foreground: "#E4EDF5",
              accent: "#6ED4DF",
              font: "sans",
            },
            captions: [],
            initialBacklog: 0,
            jobsPerTile: 100,
            phases: [
              {
                frames: 30,
                title: "Illustrative queue",
                focus: "queue",
                rates: null,
              },
            ],
          } satisfies QueueMechanismProps
        }
        width={1920}
        height={1080}
        fps={30}
        durationInFrames={30}
        calculateMetadata={({ props }) => {
          const compiled = compileQueueMechanism(props);
          return {
            ...compiled.format,
            durationInFrames: compiled.durationInFrames,
          };
        }}
      />
      <Composition
        id="FramePilotChannelSemanticPreview"
        component={Preview}
        defaultProps={
          {
            profile: null,
            reference: null,
            source: null,
            plan: null,
            format: null,
          } as Props
        }
        width={1920}
        height={1080}
        fps={30}
        durationInFrames={60}
        calculateMetadata={({ props }) => {
          if (isExecutionPlan(props.plan)) {
            if (
              props.choreography !== undefined ||
              props.presentation !== undefined ||
              props.layoutTrack !== undefined
            )
              throw new Error(
                "Execution plans cannot use legacy presentation options.",
              );
            const { compiled, format } = compileExecutionPreview(
              props.profile,
              props.reference,
              props.source,
              props.plan,
              props.format,
              props.captionMode ?? "burned-in",
            );
            return { ...format, durationInFrames: compiled.durationInFrames };
          }
          const { compiled, format } = compilePreview(props);
          return {
            ...format,
            durationInFrames: compiled.source.durationInFrames,
          };
        }}
      />
      <Composition
        id="FramePilotChannelStateDirectedPreview"
        component={StateDirectedPreview}
        defaultProps={
          {
            profile: null,
            reference: null,
            source: null,
            plan: null,
            format: null,
          } as Props
        }
        width={1920}
        height={1080}
        fps={30}
        durationInFrames={60}
        calculateMetadata={({ props }) => {
          const { compiled, format } = compilePreview(props);
          const motion = compileChannelSemanticChoreographyV1(
            compiled,
            props.choreography,
          );
          const layout = compileChannelEditorialLayoutV1(
            compiled,
            motion,
            props.layoutTrack,
          );
          if (layout.cinematic?.track.world !== "system-workspace-v2")
            throw new Error(
              "State-directed preview requires system-workspace-v2.",
            );
          return {
            ...format,
            durationInFrames: compiled.source.durationInFrames,
          };
        }}
      />
      <Composition
        id="FramePilotChannelMechanismPreview"
        component={MechanismPreview}
        defaultProps={
          {
            profile: null,
            reference: null,
            source: null,
            plan: null,
            format: null,
          } as Props
        }
        width={1920}
        height={1080}
        fps={30}
        durationInFrames={60}
        calculateMetadata={({ props }) => {
          const { compiled, format } = compileMechanismPreview(props);
          return {
            ...format,
            durationInFrames: compiled.source.durationInFrames,
          };
        }}
      />
      <Composition
        id="FramePilotChannelCinematicMechanismPreview"
        component={CinematicMechanismPreview}
        defaultProps={
          {
            profile: null,
            reference: null,
            source: null,
            plan: null,
            format: null,
          } as Props
        }
        width={1920}
        height={1080}
        fps={30}
        durationInFrames={60}
        calculateMetadata={({ props }) => {
          const { compiled, format } = compileMechanismPreview(props);
          return {
            ...format,
            durationInFrames: compiled.source.durationInFrames,
          };
        }}
      />
      <Composition
        id="FramePilotChannelStoryExemplarPreview"
        component={StoryExemplarPreview}
        defaultProps={
          {
            profile: null,
            reference: null,
            source: null,
            plan: null,
            format: null,
          } as Props
        }
        width={1920}
        height={1080}
        fps={30}
        durationInFrames={60}
        calculateMetadata={({ props }) => {
          const { compiled, format } = compileStoryExemplar(props);
          return {
            ...format,
            durationInFrames: compiled.source.durationInFrames,
          };
        }}
      />
      <Composition
        id="FramePilotChannelEditorialReview"
        component={EditorialVideo}
        defaultProps={
          { scenes: [], format: null, captionMode: "sidecar" } as VideoProps
        }
        width={1920}
        height={1080}
        fps={30}
        durationInFrames={1}
        calculateMetadata={({ props }) => {
          const { scenes, captionMode } = props;
          const format = FormatSchema.parse(props.format);
          if (
            !Array.isArray(scenes) ||
            scenes.length === 0 ||
            scenes.length > LIMITS.maxScenes ||
            (captionMode !== "burned-in" && captionMode !== "sidecar")
          )
            throw new Error("Complete editorial review inputs required.");
          const seen = new Set<string>();
          let revision: string | undefined;
          let profile: string | undefined;
          let duration = 0;
          const resolved = scenes.map((scene) => {
            const { compiled, format: sceneFormat } = compilePreview(scene);
            const { source } = compiled;
            const profileKey = JSON.stringify(compiled.profile);
            if (
              scene.presentation !== "editorial-v1" ||
              scene.layoutTrack === undefined ||
              seen.has(source.sceneId) ||
              (revision !== undefined && revision !== source.revisionId) ||
              (profile !== undefined && profile !== profileKey) ||
              sceneFormat.width !== format.width ||
              sceneFormat.height !== format.height ||
              sceneFormat.fps !== format.fps ||
              (captionMode === "burned-in" &&
                source.captions.some(({ text }) => text.length > 120))
            )
              throw new Error("Incompatible editorial review scene.");
            seen.add(source.sceneId);
            revision = source.revisionId;
            profile = profileKey;
            duration += source.durationInFrames;
            return { ...scene, source };
          });
          if (duration > LIMITS.maxVideoSeconds * format.fps)
            throw new Error("Editorial review duration exceeds limits.");
          return {
            ...format,
            durationInFrames: duration,
            props: { ...props, scenes: resolved },
          };
        }}
      />
    </>
  );
}

registerRoot(Root);
