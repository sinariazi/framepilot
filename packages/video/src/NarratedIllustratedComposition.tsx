import { useMemo } from "react";
import {
  AbsoluteFill,
  Html5Audio,
  getRemotionEnvironment,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import type { ResolvedScene, VideoManifest } from "@framepilot/schemas";
import { activeCaption, CaptionLayer } from "./CaptionLayer.tsx";
import {
  narrationFileName,
  previewNarrationPath,
  type MasterProps,
} from "./contracts.ts";
import { IllustratedComposition } from "./IllustratedComposition.tsx";
import { sceneScale } from "./layout.ts";
import { splitIllustratedNarration } from "./narrated-illustration-contracts.ts";

function AudioAndCaption({
  entry,
  manifest,
  burnedIn,
}: {
  entry: ResolvedScene;
  manifest: VideoManifest;
  burnedIn: boolean;
}) {
  const frame = useCurrentFrame();
  const cue = burnedIn
    ? activeCaption(entry.captions, frame, manifest.format.fps)
    : undefined;
  if (!entry.audioAssetId) throw new Error("Missing verified narration.");
  return (
    <>
      <Html5Audio
        src={
          getRemotionEnvironment().isPlayer
            ? previewNarrationPath(entry.audioAssetId)
            : staticFile(narrationFileName(entry.audioAssetId))
        }
      />
      {cue ? (
        <CaptionLayer
          text={cue.text}
          format={manifest.format}
          theme={manifest.theme}
        />
      ) : null}
    </>
  );
}

// Shared illustrated preview and isolated renderer qualification composition.
export function NarratedIllustratedComposition({
  manifest: input,
  captionMode,
}: MasterProps) {
  const split = useMemo(
    () =>
      captionMode === undefined
        ? undefined
        : splitIllustratedNarration(input, captionMode),
    [input, captionMode],
  );
  if (!split) return <IllustratedComposition manifest={input} />;
  const { manifest, visuals, narration } = split;
  const burnedIn = captionMode === "burned-in";
  return (
    <AbsoluteFill
      style={{ backgroundColor: manifest.theme.background, overflow: "hidden" }}
    >
      <AbsoluteFill
        style={{
          transform: burnedIn
            ? `scale(${sceneScale(manifest.format, true)})`
            : undefined,
          transformOrigin: "top center",
          overflow: "hidden",
        }}
      >
        <IllustratedComposition manifest={visuals} measured={narration} />
      </AbsoluteFill>
      {narration.scenes.map((entry) => (
        <Sequence
          key={entry.scene.id}
          from={entry.startFrame}
          durationInFrames={entry.durationInFrames}
        >
          <AudioAndCaption
            entry={entry}
            manifest={manifest}
            burnedIn={burnedIn}
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}
