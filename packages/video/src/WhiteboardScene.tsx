import type { Scene, VideoFormat, WhiteboardSymbol } from "@framepilot/schemas";
import { useCurrentFrame } from "remotion";
import type { SceneViewProps } from "./contracts.ts";
import { clamp01, frameProgress } from "./animation.ts";
import { fitText, safeBounds, themeTokens } from "./layout.ts";
import { SceneCanvas } from "./SceneCanvas.tsx";

type Whiteboard = Extract<Scene, { type: "whiteboard" }>;

// Trusted, fixed pen strokes; creative inputs can select a symbol, never a path.
export const whiteboardPaths = {
  observe: [
    "M64 32 A32 32 0 1 1 63.99 32 Z",
    "M88 88 L127 127 L116 138 L77 99",
  ],
  idea: [
    "M58 107 L58 94 C36 81 30 55 42 37 C55 17 89 17 102 37 C114 55 108 81 86 94 L86 107 Z",
    "M58 117 H86",
    "M64 127 H80",
    "M72 8 V16 M20 22 L29 31 M115 31 L124 22",
  ],
  action: ["M21 57 H85 V28 L130 72 L85 116 V87 H21 Z", "M9 46 H39 M9 98 H39"],
  check: ["M111 45 V122 H22 V22 H94", "M42 70 L62 90 L132 21"],
} as const satisfies Record<WhiteboardSymbol, readonly string[]>;

// Time allocation is scene-local. Complete in the first 80% (at most six
// seconds) and hold the finished drawing. One-frame scenes render complete.
export function whiteboardProgress(
  frame: number,
  duration: number,
  fps: number,
  index: number,
  count: number,
) {
  const end = Math.min(
    duration - 1,
    Math.floor(duration * 0.8),
    Math.round(fps * 6),
  );
  return frameProgress(
    frame,
    Math.floor((end * index) / count),
    Math.floor((end * (index + 1)) / count),
  );
}
export function whiteboardLayout(format: VideoFormat, count: number) {
  const { width, height, portrait } = safeBounds(format);
  const titleHeight = Math.floor(height * 0.16);
  const gap = Math.floor(Math.min(width, height) * 0.035);
  const bodyHeight = height - titleHeight - gap;
  const cellWidth = portrait
    ? width
    : Math.floor((width - (count - 1) * gap) / count);
  const cellHeight = portrait
    ? Math.floor((bodyHeight - (count - 1) * gap) / count)
    : bodyHeight;
  const padding = Math.floor(Math.min(cellWidth, cellHeight) * 0.06);
  const innerWidth = cellWidth - 2 * padding;
  const innerHeight = cellHeight - 2 * padding;
  const iconWidth = portrait ? Math.floor(innerWidth * 0.35) : innerWidth;
  const iconHeight = portrait ? innerHeight : Math.floor(innerHeight * 0.61);
  const labelWidth = portrait ? innerWidth - iconWidth - padding : innerWidth;
  const labelHeight = portrait
    ? innerHeight
    : innerHeight - iconHeight - padding;
  return {
    width,
    height,
    portrait,
    titleHeight,
    gap,
    bodyHeight,
    cellWidth,
    cellHeight,
    padding,
    innerWidth,
    innerHeight,
    iconWidth,
    iconHeight,
    labelWidth,
    labelHeight,
  };
}

export function WhiteboardVisual({
  scene,
  theme,
  format,
  durationInFrames,
  frame,
}: SceneViewProps<Whiteboard> & { frame: number }) {
  const { title, steps } = scene.props;
  const l = whiteboardLayout(format, steps.length);
  const tokens = themeTokens(theme);
  return (
    <SceneCanvas theme={theme} format={format}>
      <div
        style={{
          width: l.width,
          height: l.height,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          gap: l.gap,
        }}
      >
        <div
          style={{
            height: l.titleHeight,
            flexShrink: 0,
            fontWeight: 700,
            fontSize: fitText(title, l.width, l.titleHeight, 68, 1.12),
            lineHeight: 1.12,
            color: tokens.accent,
            overflowWrap: "anywhere",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
          }}
        >
          {title}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: l.portrait ? "column" : "row",
            gap: l.gap,
            justifyContent: "center",
            alignItems: "center",
            height: l.bodyHeight,
          }}
        >
          {steps.map((step, index) => {
            const progress = whiteboardProgress(
              frame,
              durationInFrames,
              format.fps,
              index,
              steps.length,
            );
            const paths = whiteboardPaths[step.symbol];
            const labelProgress = clamp01((progress - 0.45) / 0.55);
            return (
              <section
                key={index}
                aria-label={step.label}
                style={{
                  width: l.cellWidth,
                  height: l.cellHeight,
                  padding: l.padding,
                  boxSizing: "border-box",
                  flexShrink: 0,
                  display: "flex",
                  flexDirection: l.portrait ? "row" : "column",
                  gap: l.padding,
                  alignItems: "center",
                  boxShadow: `inset 0 3px 0 ${tokens.accent}`,
                  opacity: progress > 0 ? 1 : 0,
                }}
              >
                <div
                  style={{
                    width: l.iconWidth,
                    height: l.iconHeight,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <svg
                    viewBox="0 0 144 144"
                    role="img"
                    aria-label={step.symbol + " sketch"}
                    style={{
                      width: "100%",
                      height: "100%",
                      maxWidth: l.portrait
                        ? l.iconWidth
                        : Math.min(l.iconWidth, 440),
                    }}
                  >
                    {paths.map((d, i) => {
                      const strokeProgress = clamp01(
                        progress * paths.length - i,
                      );
                      return (
                        <path
                          key={i}
                          d={d}
                          pathLength={1}
                          strokeDasharray="1 1"
                          strokeDashoffset={1 - strokeProgress}
                          stroke={i === 0 ? tokens.foreground : tokens.accent}
                          strokeWidth={4.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          fill="none"
                          opacity={strokeProgress === 0 ? 0 : 1}
                        />
                      );
                    })}
                  </svg>
                </div>
                <div
                  style={{
                    width: l.labelWidth,
                    height: l.labelHeight,
                    flexShrink: 0,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    alignItems: l.portrait ? "flex-start" : "center",
                    textAlign: l.portrait ? "left" : "center",
                    opacity: labelProgress,
                    gap: 8,
                  }}
                >
                  <span
                    style={{
                      fontWeight: 700,
                      fontSize: 28,
                      color: tokens.accent,
                      lineHeight: 1,
                    }}
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span
                    style={{
                      width: "100%",
                      fontWeight: 600,
                      fontSize: fitText(
                        step.label,
                        l.labelWidth,
                        l.labelHeight - 36,
                        48,
                        1.18,
                      ),
                      lineHeight: 1.18,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {step.label}
                  </span>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </SceneCanvas>
  );
}

export function WhiteboardScene(props: SceneViewProps<Whiteboard>) {
  return <WhiteboardVisual {...props} frame={useCurrentFrame()} />;
}
