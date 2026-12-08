import {
  AbsoluteFill,
  Composition,
  registerRoot,
  useCurrentFrame,
} from "remotion";
import {
  compileIllustratedChoreographyV1,
  FormatSchema,
  ThemeSchema,
  type IllustratedChoreographyV1,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { activeCaption, CaptionLayer } from "./CaptionLayer.tsx";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import themeInput from "../../../examples/theme.json";

type PreviewProps = {
  choreography: IllustratedChoreographyV1;
  format: VideoFormat;
  theme: Theme;
};

const defaults: PreviewProps = {
  format: { width: 1920, height: 1080, fps: 30 },
  theme: ThemeSchema.parse(themeInput),
  choreography: {
    version: 1,
    revisionId: "fixture",
    sceneId: "fixture",
    audioAssetId: "fixture",
    audioSha256: "0".repeat(64),
    audioDurationMs: 1000,
    fps: 30,
    durationInFrames: 30,
    captions: [{ id: "c", startMs: 0, endMs: 1000, text: "Preview." }],
    composition: {
      version: 1,
      packVersion: 1,
      title: "Illustrated preview",
      layout: "comparison",
      objects: [
        { id: "client", kind: "browser", label: "Client" },
        { id: "server", kind: "server", label: "Server" },
      ],
      relationships: [],
    },
    cues: [
      {
        id: "focus",
        objectId: "client",
        type: "highlight",
        startCaptionId: "c",
        endCaptionId: "c",
      },
    ],
  },
};

function Preview({ choreography, format, theme }: PreviewProps) {
  const frame = useCurrentFrame();
  const caption = activeCaption(choreography.captions, frame, format.fps);
  return (
    <AbsoluteFill>
      <IllustratedCompositionVisualV1
        input={choreography.composition}
        format={format}
        theme={theme}
        choreography={choreography}
        frame={frame}
      />
      {caption && <CaptionLayer text={caption.text} format={format} />}
    </AbsoluteFill>
  );
}

// Dedicated private render entry, not registered in the production root.
function PreviewRoot() {
  return (
    <Composition
      id="FramePilotIllustratedPreviewV1"
      component={Preview}
      defaultProps={defaults}
      width={1920}
      height={1080}
      fps={30}
      durationInFrames={30}
      calculateMetadata={({ props }) => {
        const { source } = compileIllustratedChoreographyV1(
          props.choreography,
        );
        const format = FormatSchema.parse(props.format);
        if (source.fps !== format.fps)
          throw new Error("Preview format does not match narration.");
        return {
          ...format,
          durationInFrames: source.durationInFrames,
          props: {
            choreography: source,
            format,
            theme: ThemeSchema.parse(props.theme),
          },
        };
      }}
    />
  );
}

registerRoot(PreviewRoot);
