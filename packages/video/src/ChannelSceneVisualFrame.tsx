import { compileChannelSceneArtifactV1 } from "@framepilot/schemas";
import { AutomaticStoryVisualV1 } from "./AutomaticStoryVisualV1.tsx";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import type { CaptionMode } from "./contracts.ts";
import { sceneScale } from "./layout.ts";

// Pure frame consumer for a frozen scene. No audio loading or approval here.
// Only the profile snapshot supplies visual identity and caption styling.
export function ChannelSceneVisualFrame({
  artifact: input,
  frame,
  captionMode,
}: {
  artifact: unknown;
  frame: number;
  captionMode: CaptionMode;
}) {
  const { artifact, compiled } = compileChannelSceneArtifactV1(input);
  if (captionMode !== "burned-in" && captionMode !== "sidecar")
    throw new Error("Invalid channel caption mode.");
  compiled.at(frame);
  const { format, source, plan, profileSnapshot } = artifact;
  const theme = compiled.theme;
  const burnedIn = captionMode === "burned-in";
  if (burnedIn && source.captions.some((cue) => cue.text.length > 120))
    throw new Error("Burned-in caption exceeds 120 characters.");
  const cue = burnedIn
    ? activeCaption(source.captions, frame, format.fps)
    : undefined;
  return (
    <div
      data-channel-profile={artifact.reference.presetId}
      data-channel-version={artifact.reference.presetVersion}
      style={{
        position: "relative",
        width: format.width,
        height: format.height,
        backgroundColor: theme.background,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `scale(${sceneScale(format, burnedIn)})`,
          transformOrigin: "top center",
        }}
      >
        <AutomaticStoryVisualV1
          source={source}
          plan={plan}
          theme={theme}
          format={format}
          frame={frame}
        />
      </div>
      {cue ? (
        <BrandCaption
          text={cue.text}
          format={format}
          theme={theme}
          style={profileSnapshot.captions}
        />
      ) : null}
    </div>
  );
}
