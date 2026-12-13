import { useMemo } from "react";
import {
  AbsoluteFill,
  getRemotionEnvironment,
  Html5Audio,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import type {
  BrandCaptionStyle,
  BrandPreset,
  ResolvedScene,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { activeCaption } from "./CaptionLayer.tsx";
import { IllustratedComposition } from "./IllustratedComposition.tsx";
import {
  brandCompositionInputs,
  isBrandFadeStart,
  type BrandCompositionProps,
} from "./brand-composition-contracts.ts";
import { narrationFileName, previewNarrationPath } from "./contracts.ts";
import {
  fitText,
  safeBounds,
  sceneScale,
  subtitleLayout,
  themeTokens,
} from "./layout.ts";

export function brandCaptionTokens(style: BrandCaptionStyle, theme: Theme) {
  return {
    backgroundColor: style.background,
    color: style.foreground,
    fontFamily: themeTokens({ ...theme, font: style.font }).fontFamily,
    maximum: { compact: 36, standard: 48, large: 64 }[style.size],
  };
}

export function BrandCaption({
  text,
  format,
  theme,
  style,
}: {
  text: string;
  format: VideoFormat;
  theme: Theme;
  style: BrandCaptionStyle;
}) {
  const band = subtitleLayout(format);
  const { maximum, ...tokens } = brandCaptionTokens(style, theme);
  const size = fitText(
    text,
    format.width - band.side * 2 - 48,
    band.height - 20,
    maximum,
    1.18,
  );
  return (
    <div
      style={{
        position: "absolute",
        left: band.side,
        right: band.side,
        top: band.top,
        height: band.height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          ...tokens,
          maxWidth: "100%",
          maxHeight: "100%",
          overflow: "hidden",
          boxSizing: "border-box",
          padding: "10px 24px",
          borderRadius: 12,
          fontWeight: 600,
          fontSize: size,
          lineHeight: 1.18,
          textAlign: "center",
          overflowWrap: "anywhere",
        }}
      >
        {text}
      </div>
    </div>
  );
}

export function BrandTitleCard({
  card,
  theme,
  format,
}: {
  card: NonNullable<BrandPreset["intro"]>;
  theme: Theme;
  format: VideoFormat;
}) {
  const bounds = safeBounds(format);
  const tokens = themeTokens(theme);
  return (
    <AbsoluteFill
      style={{
        backgroundColor: tokens.background,
        color: tokens.foreground,
        fontFamily: tokens.fontFamily,
        padding: bounds.padding,
        boxSizing: "border-box",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        gap: 24,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: bounds.width,
          fontWeight: 700,
          fontSize: fitText(
            card.headline,
            bounds.width,
            bounds.height * 0.48,
            Math.min(96, bounds.width * 0.1),
            1.12,
          ),
          lineHeight: 1.12,
          overflowWrap: "anywhere",
        }}
      >
        {card.headline}
      </div>
      <div
        style={{
          width: Math.min(160, bounds.width * 0.2),
          height: 6,
          flexShrink: 0,
          backgroundColor: tokens.accent,
        }}
      />
      {card.subheadline ? (
        <div
          style={{
            width: bounds.width,
            fontSize: fitText(
              card.subheadline,
              bounds.width,
              bounds.height * 0.32,
              48,
              1.3,
            ),
            lineHeight: 1.3,
            overflowWrap: "anywhere",
          }}
        >
          {card.subheadline}
        </div>
      ) : null}
    </AbsoluteFill>
  );
}

function BrandAudio({
  entry,
  plan,
  burnedIn,
}: {
  entry: ResolvedScene;
  plan: BrandCompositionProps["plan"];
  burnedIn: boolean;
}) {
  const frame = useCurrentFrame();
  const { format, theme } = plan.content;
  const cue = burnedIn
    ? activeCaption(entry.captions, frame, format.fps)
    : undefined;
  if (!entry.audioAssetId) throw new Error("Missing verified brand narration.");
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
        <BrandCaption
          text={cue.text}
          format={format}
          theme={theme}
          style={plan.preset.captions}
        />
      ) : null}
    </>
  );
}

// Independent composition. No legacy composition routing or pixel changes.
export function BrandComposition({
  plan: input,
  captionMode,
}: BrandCompositionProps) {
  const { plan, visuals, narration } = useMemo(
    () => brandCompositionInputs(input, captionMode),
    [input, captionMode],
  );
  const frame = useCurrentFrame();
  const { theme, format } = plan.content;
  const burnedIn = captionMode === "burned-in";
  return (
    <AbsoluteFill
      style={{ backgroundColor: theme.background, overflow: "hidden" }}
    >
      {plan.preset.intro && plan.introFrames > 0 ? (
        <Sequence from={0} durationInFrames={plan.introFrames}>
          <BrandTitleCard
            card={plan.preset.intro}
            theme={theme}
            format={format}
          />
        </Sequence>
      ) : null}
      <Sequence
        from={plan.introFrames}
        durationInFrames={plan.content.durationInFrames}
      >
        <AbsoluteFill
          style={{
            transform: burnedIn
              ? `scale(${sceneScale(format, true)})`
              : undefined,
            transformOrigin: "top center",
            overflow: "hidden",
          }}
        >
          <IllustratedComposition manifest={visuals} measured={narration} />
        </AbsoluteFill>
      </Sequence>
      {/* Cover the scaled visual surface at zero opacity to prevent
          subpixel compositing seams. Keep asset loading and audio intact. */}
      {isBrandFadeStart(plan, frame) ? (
        <AbsoluteFill
          style={{ backgroundColor: theme.background, pointerEvents: "none" }}
        />
      ) : null}
      {narration?.scenes.map((entry, index) => (
        <Sequence
          key={entry.scene.id}
          from={plan.scenes[index]!.startFrame}
          durationInFrames={entry.durationInFrames}
        >
          <BrandAudio entry={entry} plan={plan} burnedIn={burnedIn} />
        </Sequence>
      ))}
      {plan.preset.outro && plan.outroFrames > 0 ? (
        <Sequence
          from={plan.introFrames + plan.content.durationInFrames}
          durationInFrames={plan.outroFrames}
        >
          <BrandTitleCard
            card={plan.preset.outro}
            theme={theme}
            format={format}
          />
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
}
