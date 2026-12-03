import { useMemo, useState } from "react";
import {
  AbsoluteFill,
  Img,
  getRemotionEnvironment,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import type { ResolvedScene, VideoManifest } from "@framepilot/schemas";
import { fadeOpacity } from "./animation.ts";
import { SceneView } from "./registry.tsx";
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
}: {
  entry: ResolvedScene;
  manifest: VideoManifest;
}) {
  const frame = useCurrentFrame();
  const opacity =
    entry.transition.type === "fade"
      ? fadeOpacity(frame, entry.transition.durationFrames)
      : 1;
  const { theme, format } = manifest;
  const tokens = themeTokens(theme);
  const binding = entry.illustration;
  const asset = binding
    ? manifest.assets.find((item) => item.id === binding.assetId)
    : undefined;
  if (binding && (entry.scene.type !== "typography" || asset?.kind !== "image"))
    throw new Error("Invalid frozen illustration.");
  return (
    <AbsoluteFill style={{ backgroundColor: tokens.background, opacity }}>
      {binding &&
      asset?.kind === "image" &&
      entry.scene.type === "typography" ? (
        <IllustrationVisual
          entry={entry.scene.props}
          asset={asset}
          manifest={manifest}
        />
      ) : (
        <SceneView
          scene={entry.scene}
          theme={theme}
          format={format}
          durationInFrames={entry.durationInFrames}
          seed={manifest.seed}
        />
      )}
    </AbsoluteFill>
  );
}

function IllustrationVisual({
  entry,
  asset,
  manifest,
}: {
  entry: { headline: string; subheadline?: string };
  asset: Extract<VideoManifest["assets"][number], { kind: "image" }>;
  manifest: VideoManifest;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) throw new Error("Verified illustration unavailable.");
  const { width, height } = manifest.format;
  const tokens = themeTokens(manifest.theme);
  const layout = illustrationLayout(width, height, asset.width, asset.height);
  const textWidth = width - 2 * layout.padding;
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
      <Img
        src={
          getRemotionEnvironment().isPlayer
            ? previewIllustrationPath(asset.id, asset.sha256)
            : staticFile(illustrationFileName(asset.id))
        }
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
}: {
  manifest: VideoManifest;
}) {
  const manifest = useMemo(() => validateIllustratedManifest(input), [input]);
  return (
    <AbsoluteFill style={{ backgroundColor: manifest.theme.background }}>
      {manifest.scenes.map((entry) => (
        <Sequence
          key={entry.scene.id}
          from={entry.startFrame}
          durationInFrames={entry.durationInFrames}
        >
          <IllustratedScene entry={entry} manifest={manifest} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}
