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
import { PacketLossStoryVisualV1 } from "./PacketLossStoryVisualV1.tsx";
import { compilePacketLossStoryV1 } from "./packet-loss-story-v1.ts";
import { PsychologyStoryVisualV1 } from "./PsychologyStoryVisualV1.tsx";
import { compileProcrastinationPreviewV1 } from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json";

type PreviewProps = {
  choreography: IllustratedChoreographyV1;
  format: VideoFormat;
  theme: Theme;
  editorialRevision?: "packet-loss-v1" | "procrastination-v1";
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

function Preview({
  choreography,
  format,
  theme,
  editorialRevision,
}: PreviewProps) {
  const frame = useCurrentFrame();
  const caption = activeCaption(choreography.captions, frame, format.fps);
  return (
    <AbsoluteFill>
      {editorialRevision === "packet-loss-v1" ? (
        <PacketLossStoryVisualV1
          choreography={choreography}
          format={format}
          theme={theme}
          frame={frame}
        />
      ) : editorialRevision === "procrastination-v1" ? (
        <PsychologyStoryVisualV1
          choreography={choreography}
          format={format}
          theme={theme}
          frame={frame}
        />
      ) : (
        <IllustratedCompositionVisualV1
          input={choreography.composition}
          format={format}
          theme={theme}
          choreography={choreography}
          frame={frame}
        />
      )}
      {caption && (
        <CaptionLayer text={caption.text} format={format} theme={theme} />
      )}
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
        const { source } = compileIllustratedChoreographyV1(props.choreography);
        const format = FormatSchema.parse(props.format);
        if (source.fps !== format.fps)
          throw new Error("Preview format does not match narration.");
        if (props.editorialRevision === "packet-loss-v1")
          compilePacketLossStoryV1(source);
        else if (props.editorialRevision === "procrastination-v1")
          compileProcrastinationPreviewV1(source);
        else if (props.editorialRevision !== undefined)
          throw new Error("Unknown editorial preview revision.");
        return {
          ...format,
          durationInFrames: source.durationInFrames,
          props: {
            choreography: source,
            format,
            theme: ThemeSchema.parse(props.theme),
            editorialRevision: props.editorialRevision,
          },
        };
      }}
    />
  );
}

registerRoot(PreviewRoot);
