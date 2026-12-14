import { useMemo, useState } from "react";
import {
  AbsoluteFill,
  Img,
  getRemotionEnvironment,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import {
  resolveTechnicalContinuity,
  type TechnicalNodeState,
} from "@framepilot/schemas";
import type {
  IllustrationMotion,
  ResolvedScene,
  VideoManifest,
} from "@framepilot/schemas";
import { illustrationCamera } from "./illustration-camera.ts";
import { fadeOpacity } from "./animation.ts";
import { SceneView } from "./registry.tsx";
import { ManifestExecutionVisual } from "./ManifestExecutionVisual.tsx";
import { technicalSpatialLayout } from "./technical-spatial-layout.ts";
import type { TechnicalSpatialSlots } from "./object-diagram-layout.ts";
import { illustratedContinuity } from "./illustrated-continuity.ts";
import type { IllustratedInitialState } from "./illustrated-motion-v1.ts";
import { fitText, themeTokens } from "./layout.ts";
import {
  illustrationFileName,
  illustrationLayout,
  previewIllustrationPath,
  validateIllustratedManifest,
} from "./illustration-contracts.ts";

function IllustratedScene({
  entry,
  manifest,
  measured,
  initial,
  technicalState,
  technicalSpatial,
}: {
  entry: ResolvedScene;
  manifest: VideoManifest;
  measured?: VideoManifest;
  initial?: readonly IllustratedInitialState[];
  technicalState?: readonly TechnicalNodeState[];
  technicalSpatial?: TechnicalSpatialSlots;
}) {
  const frame = useCurrentFrame();
  const opacity =
    entry.transition.type === "fade"
      ? fadeOpacity(frame, entry.transition.durationFrames)
      : 1;
  const { theme, format } = manifest;
  const tokens = themeTokens(theme);
  const measuredEntry = measured?.scenes.find(
    (item) => item.scene.id === entry.scene.id,
  );
  const binding = entry.illustration;
  const asset = binding
    ? manifest.assets.find((item) => item.id === binding.assetId)
    : undefined;
  if (binding && (entry.scene.type !== "typography" || asset?.kind !== "image"))
    throw new Error("Invalid frozen illustration.");
  return (
    <AbsoluteFill style={{ backgroundColor: tokens.background, opacity }}>
      {measured && measuredEntry?.executionBinding ? (
        <ManifestExecutionVisual
          manifest={measured}
          entry={measuredEntry}
          frame={frame}
        />
      ) : binding &&
        asset?.kind === "image" &&
        entry.scene.type === "typography" ? (
        <IllustrationVisual
          entry={entry.scene.props}
          asset={asset}
          manifest={manifest}
          motion={binding.motion}
          frame={frame}
          durationInFrames={entry.durationInFrames}
        />
      ) : (
        <SceneView
          scene={entry.scene}
          theme={theme}
          format={format}
          durationInFrames={entry.durationInFrames}
          seed={manifest.seed}
          captions={measuredEntry?.captions ?? entry.captions}
          illustratedMotion={
            measured?.scenes.find((item) => item.scene.id === entry.scene.id)
              ?.illustratedMotion?.source
          }
          illustratedInitialState={initial}
          technicalState={technicalState}
          technicalSpatial={technicalSpatial}
        />
      )}
    </AbsoluteFill>
  );
}

function IllustrationVisual({
  entry,
  asset,
  manifest,
  motion,
  frame,
  durationInFrames,
}: {
  entry: { headline: string; subheadline?: string };
  asset: Extract<VideoManifest["assets"][number], { kind: "image" }>;
  manifest: VideoManifest;
  motion: IllustrationMotion | undefined;
  frame: number;
  durationInFrames: number;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) throw new Error("Verified illustration unavailable.");
  const { width, height } = manifest.format;
  const tokens = themeTokens(manifest.theme);
  const layout = illustrationLayout(width, height, asset.width, asset.height);
  const textWidth = width - 2 * layout.padding;
  const camera = illustrationCamera(motion, frame, durationInFrames);
  const imageSource = getRemotionEnvironment().isPlayer
    ? previewIllustrationPath(asset.id, asset.sha256)
    : staticFile(illustrationFileName(asset.id));
  return (
    <AbsoluteFill
      style={{ color: tokens.foreground, fontFamily: tokens.fontFamily }}
    >
      <div
        style={{
          position: "absolute",
          left: layout.padding,
          top: layout.padding,
          width: textWidth,
          height: layout.header,
          textAlign: "center",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          fontWeight: 700,
          fontSize: fitText(entry.headline, textWidth, layout.header, 56),
          overflowWrap: "anywhere",
          overflow: "hidden",
        }}
      >
        {entry.headline}
      </div>
      {motion === undefined || motion === "static" ? (
        <Img
          src={imageSource}
          alt="AI-generated illustration"
          onError={() => setFailed(true)}
          style={{
            position: "absolute",
            left: layout.left,
            top: layout.top,
            width: layout.width,
            height: layout.height,
            objectFit: "contain",
          }}
        />
      ) : (
        <div
          style={{
            position: "absolute",
            left: layout.left,
            top: layout.top,
            width: layout.width,
            height: layout.height,
            overflow: "hidden",
          }}
        >
          <Img
            src={imageSource}
            alt="AI-generated illustration"
            onError={() => setFailed(true)}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: layout.width,
              height: layout.height,
              objectFit: "contain",
              transformOrigin: "center",
              transform: `translateX(${camera.xFraction * layout.width}px) scale(${camera.scale})`,
            }}
          />
        </div>
      )}
      <div
        style={{
          position: "absolute",
          left: layout.padding,
          bottom: layout.padding,
          width: textWidth,
          height: layout.footer,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          gap: 6,
          overflow: "hidden",
          overflowWrap: "anywhere",
        }}
      >
        {entry.subheadline ? (
          <div
            style={{
              fontSize: fitText(
                entry.subheadline,
                textWidth,
                layout.footer * 0.65,
                32,
              ),
            }}
          >
            {entry.subheadline}
          </div>
        ) : null}
        <div style={{ fontSize: 24 }}>AI-generated illustration</div>
      </div>
    </AbsoluteFill>
  );
}

export function IllustratedComposition({
  manifest: input,
  measured,
}: {
  manifest: VideoManifest;
  measured?: VideoManifest;
}) {
  const manifest = useMemo(() => validateIllustratedManifest(input), [input]);
  const continuity = useMemo(
    () =>
      measured
        ? illustratedContinuity(measured)
        : new Map<string, readonly IllustratedInitialState[]>(),
    [measured],
  );
  const technical = useMemo(
    () => resolveTechnicalContinuity((measured ?? manifest).scenes).starts,
    [measured, manifest],
  );
  const spatial = useMemo(
    () => technicalSpatialLayout(measured ?? manifest),
    [measured, manifest],
  );
  return (
    <AbsoluteFill style={{ backgroundColor: manifest.theme.background }}>
      {manifest.scenes.map((entry) => (
        <Sequence
          key={entry.scene.id}
          from={entry.startFrame}
          durationInFrames={entry.durationInFrames}
        >
          <IllustratedScene
            entry={entry}
            manifest={manifest}
            measured={measured}
            initial={continuity.get(entry.scene.id)}
            technicalState={technical.get(entry.scene.id)}
            technicalSpatial={spatial.get(entry.scene.id)}
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}
