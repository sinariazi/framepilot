import { Composition, registerRoot, useCurrentFrame } from "remotion";
import {
  compileChannelSemanticChoreographyV1,
  compileChannelEditorialLayoutV1,
  compileChannelSemanticPlanV1,
  FormatSchema,
} from "@framepilot/schemas";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";

type Props = {
  profile: unknown;
  reference: unknown;
  source: unknown;
  plan: unknown;
  format: unknown;
  choreography?: unknown;
  presentation?: unknown;
  layoutTrack?: unknown;
};

function Preview(props: Props) {
  const frame = useCurrentFrame();
  return (
    <ChannelSemanticVisualFrame
      {...props}
      frame={frame}
      captionMode="burned-in"
    />
  );
}

// Private qualification entry, never registered in production.
function Root() {
  return (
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
        const compiled = compileChannelSemanticPlanV1(
          props.profile,
          props.reference,
          props.source,
          props.plan,
        );
        const motion =
          props.choreography === undefined
            ? null
            : compileChannelSemanticChoreographyV1(
                compiled,
                props.choreography,
              );
        if (props.layoutTrack !== undefined) {
          if (props.presentation !== "editorial-v1" || !motion)
            throw new Error(
              "Editorial layout track requires editorial presentation and choreography.",
            );
          compileChannelEditorialLayoutV1(compiled, motion, props.layoutTrack);
        }
        if (
          props.presentation !== undefined &&
          (props.presentation !== "editorial-v1" ||
            props.choreography === undefined)
        )
          throw new Error(
            "Editorial presentation requires valid choreography.",
          );
        const format = FormatSchema.parse(props.format);
        if (format.fps !== compiled.source.fps)
          throw new Error("Semantic preview frame rate mismatch.");
        return {
          ...format,
          durationInFrames: compiled.source.durationInFrames,
        };
      }}
    />
  );
}

registerRoot(Root);
