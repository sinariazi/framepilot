import {
  AbsoluteFill,
  Composition,
  registerRoot,
  useCurrentFrame,
} from "remotion";
import {
  compileVisualPlanV1,
  compileVisualPlanV2,
  FormatSchema,
  ThemeSchema,
  type Theme,
  type VideoFormat,
  type VisualPlanV1,
  type VisualPlanV2,
  type VisualPlanningSourceV1,
} from "@framepilot/schemas";
import { activeCaption, CaptionLayer } from "./CaptionLayer.tsx";
import { AutomaticStoryVisualV1 } from "./AutomaticStoryVisualV1.tsx";
import themeInput from "../../../examples/theme.json";

type Props = {
  source: VisualPlanningSourceV1;
  plan: VisualPlanV1 | VisualPlanV2;
  format: VideoFormat;
  theme: Theme;
};

const defaults: Props = {
  source: {
    version: 1,
    revisionId: "fixture",
    sceneId: "fixture",
    audioAssetId: "fixture",
    audioSha256: "0".repeat(64),
    audioDurationMs: 2000,
    fps: 30,
    durationInFrames: 60,
    captions: [
      { id: "a", startMs: 0, endMs: 1000, text: "Send." },
      { id: "b", startMs: 1000, endMs: 2000, text: "Process." },
    ],
  },
  plan: {
    version: 1,
    title: "Illustrative request",
    objects: [
      { kind: "browser", label: "Client" },
      { kind: "server", label: "Server" },
    ],
    beats: [
      { object: 0, action: "send", target: 1 },
      { object: 1, action: "process", target: null },
    ],
  },
  format: { width: 1920, height: 1080, fps: 30 },
  theme: ThemeSchema.parse(themeInput),
};

function Preview(props: Props) {
  const frame = useCurrentFrame();
  const caption = activeCaption(props.source.captions, frame, props.format.fps);
  return (
    <AbsoluteFill>
      <AutomaticStoryVisualV1 {...props} frame={frame} />
      {caption && (
        <CaptionLayer
          text={caption.text}
          format={props.format}
          theme={props.theme}
        />
      )}
    </AbsoluteFill>
  );
}

function Root() {
  return (
    <Composition
      id="FramePilotAutomaticStoryV1"
      component={Preview}
      defaultProps={defaults}
      width={1920}
      height={1080}
      fps={30}
      durationInFrames={60}
      calculateMetadata={({ props }) => {
        const { source, plan } =
          props.plan.version === 2
            ? compileVisualPlanV2(props.source, props.plan)
            : compileVisualPlanV1(props.source, props.plan);
        const format = FormatSchema.parse(props.format);
        if (format.fps !== source.fps)
          throw new Error("Visual plan and format frame rates differ.");
        return {
          ...format,
          durationInFrames: source.durationInFrames,
          props: {
            source,
            plan,
            format,
            theme: ThemeSchema.parse(props.theme),
          },
        };
      }}
    />
  );
}

registerRoot(Root);
