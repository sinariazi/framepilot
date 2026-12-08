import { Composition, registerRoot, useCurrentFrame } from "remotion";
import { compileChannelSceneArtifactV1 } from "@framepilot/schemas";
import { ChannelSceneVisualFrame } from "./ChannelSceneVisualFrame.tsx";

type Props = { artifact: unknown };

function Preview({ artifact }: Props) {
  const frame = useCurrentFrame();
  return (
    <ChannelSceneVisualFrame
      artifact={artifact}
      frame={frame}
      captionMode="burned-in"
    />
  );
}

// Isolated render entry, deliberately absent from the production registry.
function Root() {
  return (
    <Composition
      id="FramePilotChannelScenePreview"
      component={Preview}
      defaultProps={{ artifact: null } as Props}
      width={1920}
      height={1080}
      fps={30}
      durationInFrames={60}
      calculateMetadata={({ props }) => {
        const { artifact } = compileChannelSceneArtifactV1(props.artifact);
        return {
          ...artifact.format,
          durationInFrames: artifact.source.durationInFrames,
          props: { artifact },
        };
      }}
    />
  );
}

registerRoot(Root);
