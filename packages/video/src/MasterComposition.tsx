import { useMemo } from "react";
import {
  AbsoluteFill,
  Sequence,
  useCurrentFrame,
  Html5Audio,
  staticFile,
  getRemotionEnvironment,
} from "remotion";
import {
  effectiveScene,
  resolveTechnicalContinuity,
  type TechnicalNodeState,
  type ResolvedScene,
  type VideoManifest,
} from "@framepilot/schemas";
import { fadeOpacity } from "./animation.ts";
import { authoredContentViewport } from "./authored-presentation.ts";
import { sceneScale } from "./layout.ts";
import {
  validateRenderManifest,
  validateNarratedManifest,
  narrationFileName,
  previewNarrationPath,
  type MasterProps,
  type CaptionMode,
} from "./contracts.ts";
import { SceneView } from "./registry.tsx";
import { ManifestExecutionVisual } from "./ManifestExecutionVisual.tsx";
import { technicalSpatialLayout } from "./technical-spatial-layout.ts";
import type { TechnicalSpatialSlots } from "./object-diagram-layout.ts";
import { illustratedContinuity } from "./illustrated-continuity.ts";
import type { IllustratedInitialState } from "./illustrated-motion-v1.ts";
import { activeCaption, CaptionLayer } from "./CaptionLayer.tsx";

function SceneLayer({
  entry,
  manifest,
  captionMode,
  initial,
  technicalState,
  technicalSpatial,
}: {
  entry: ResolvedScene;
  manifest: VideoManifest;
  captionMode?: CaptionMode;
  initial?: readonly IllustratedInitialState[];
  technicalState?: readonly TechnicalNodeState[];
  technicalSpatial?: TechnicalSpatialSlots;
}) {
  const frame = useCurrentFrame();
  const opacity =
    entry.transition.type === "fade"
      ? fadeOpacity(frame, entry.transition.durationFrames)
      : 1;
  const burn = captionMode === "burned-in";
  const scene = effectiveScene(entry);
  const contentViewport =
    captionMode !== undefined && !entry.executionBinding
      ? authoredContentViewport(scene, manifest.format)
      : undefined;
  const cue = burn
    ? activeCaption(entry.captions, frame, manifest.format.fps)
    : undefined;
  return (
    <AbsoluteFill
      style={{ overflow: "hidden", backgroundColor: manifest.theme.background }}
    >
      <AbsoluteFill
        style={{
          opacity,
          overflow: "hidden",
          height: contentViewport?.height,
          transform:
            burn && !contentViewport
              ? `scale(${sceneScale(manifest.format, true)})`
              : undefined,
          transformOrigin: "top center",
        }}
      >
        {entry.executionBinding ? (
          <ManifestExecutionVisual
            manifest={manifest}
            entry={entry}
            frame={frame}
          />
        ) : (
          <SceneView
            scene={scene}
            contentViewport={contentViewport}
            theme={manifest.theme}
            format={manifest.format}
            durationInFrames={entry.durationInFrames}
            seed={manifest.seed}
            captions={entry.captions}
            illustratedMotion={entry.illustratedMotion?.source}
            illustratedInitialState={initial}
            technicalState={technicalState}
            technicalSpatial={technicalSpatial}
          />
        )}
      </AbsoluteFill>
      {captionMode !== undefined && entry.audioAssetId ? (
        <Html5Audio
          src={
            getRemotionEnvironment().isPlayer
              ? previewNarrationPath(entry.audioAssetId)
              : staticFile(narrationFileName(entry.audioAssetId))
          }
        />
      ) : null}
      {burn && cue ? (
        <CaptionLayer
          text={cue.text}
          format={manifest.format}
          theme={manifest.theme}
        />
      ) : null}
    </AbsoluteFill>
  );
}

export function MasterComposition({
  manifest: input,
  captionMode,
}: MasterProps) {
  const manifest = useMemo(
    () =>
      captionMode === undefined
        ? validateRenderManifest(input)
        : validateNarratedManifest(input, captionMode),
    [input, captionMode],
  );
  const continuity = useMemo(() => illustratedContinuity(manifest), [manifest]);
  const technical = useMemo(
    () => resolveTechnicalContinuity(manifest.scenes).starts,
    [manifest],
  );
  const spatial = useMemo(() => technicalSpatialLayout(manifest), [manifest]);
  return (
    <AbsoluteFill
      style={{ backgroundColor: manifest.theme.background, overflow: "hidden" }}
    >
      {manifest.scenes.map((entry) => (
        <Sequence
          key={entry.scene.id}
          name={entry.scene.id}
          from={entry.startFrame}
          durationInFrames={entry.durationInFrames}
        >
          <SceneLayer
            entry={entry}
            manifest={manifest}
            captionMode={captionMode}
            initial={continuity.get(entry.scene.id)}
            technicalState={technical.get(entry.scene.id)}
            technicalSpatial={spatial.get(entry.scene.id)}
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}
