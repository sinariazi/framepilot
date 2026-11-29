import type { Scene } from "@framepilot/schemas";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { entranceProgress, frameProgress, revealText } from "./animation.ts";
import type { SceneViewProps } from "./contracts.ts";
import {
  fitText,
  headlineFontSize,
  safeBounds,
  themeTokens,
} from "./layout.ts";

type Typography = Extract<Scene, { type: "typography" }>;

export function TypographyScene({
  scene,
  theme,
  format,
  durationInFrames,
}: SceneViewProps<Typography>) {
  const frame = useCurrentFrame();
  const tokens = themeTokens(theme);
  const bounds = safeBounds(format);
  const progress = entranceProgress(frame, format.fps, durationInFrames);
  const typing = frameProgress(
    frame,
    0,
    Math.min(durationInFrames - 1, Math.max(1, Math.round(format.fps * 1.5))),
  );
  const { headline, subheadline, animation } = scene.props;
  const fontSize = fitText(
    headline,
    bounds.width,
    bounds.height * (subheadline ? 0.55 : 0.85),
    headlineFontSize(headline, format),
    1.12,
  );
  const opacity = animation === "typewriter" ? 1 : progress;
  const transform =
    animation === "fade-up"
      ? `translateY(${(1 - progress) * 32}px)`
      : animation === "scale-in"
        ? `scale(${0.92 + progress * 0.08})`
        : "none";
  return (
    <AbsoluteFill
      style={{
        backgroundColor: tokens.background,
        color: tokens.foreground,
        fontFamily: tokens.fontFamily,
        overflow: "hidden",
        boxSizing: "border-box",
        padding: bounds.padding,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: bounds.width,
          maxHeight: bounds.height,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          gap: 28,
          overflow: "hidden",
          opacity,
          transform,
        }}
      >
        <div
          style={{
            width: "100%",
            fontSize,
            fontWeight: 700,
            lineHeight: 1.12,
            overflowWrap: "anywhere",
          }}
        >
          {animation === "typewriter" ? (
            <div style={{ position: "relative" }}>
              <span style={{ visibility: "hidden" }}>{headline}</span>
              <span style={{ position: "absolute", inset: 0 }}>
                {revealText(headline, typing)}
              </span>
            </div>
          ) : (
            headline
          )}
        </div>
        <div
          style={{
            width: Math.min(160, bounds.width * 0.2),
            height: 6,
            flexShrink: 0,
            backgroundColor: tokens.accent,
          }}
        />
        {subheadline ? (
          <div
            style={{
              width: "100%",
              fontSize: fitText(
                subheadline,
                bounds.width,
                bounds.height * 0.32,
                Math.min(48, fontSize * 0.56),
                1.3,
              ),
              lineHeight: 1.3,
              overflowWrap: "anywhere",
              opacity: progress,
            }}
          >
            {subheadline}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
}
