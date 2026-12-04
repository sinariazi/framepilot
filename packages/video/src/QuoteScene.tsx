import type { Scene, VideoFormat } from "@framepilot/schemas";
import { useCurrentFrame } from "remotion";
import type { SceneViewProps } from "./contracts.ts";
import { easeOutCubic, frameProgress } from "./animation.ts";
import { fitText, safeBounds, themeTokens } from "./layout.ts";
import { SceneCanvas } from "./SceneCanvas.tsx";

type Quote = Extract<Scene, { type: "quote" }>;

export function quoteLayout(format: VideoFormat) {
  const { width, height } = safeBounds(format);
  const contentWidth = Math.floor(width * 0.88);
  const gap = Math.floor(height * 0.025);
  const headingHeight = Math.floor(height * 0.12);
  const bodyHeight = Math.floor(height * 0.51);
  const footerHeight = height - headingHeight - bodyHeight - 2 * gap;
  const authorHeight = Math.floor((footerHeight - gap) * 0.46);
  const sourceHeight = footerHeight - gap - authorHeight;
  return {
    width,
    height,
    contentWidth,
    gap,
    headingHeight,
    bodyHeight,
    footerHeight,
    authorHeight,
    sourceHeight,
  };
}
export function quoteProgress(frame: number, duration: number, fps: number) {
  const end = Math.min(duration - 1, Math.round(fps * 1.3));
  const split = Math.floor(end * 0.25);
  return {
    text: easeOutCubic(frameProgress(frame, 0, Math.floor(end * 0.75))),
    footer: easeOutCubic(frameProgress(frame, split, end)),
  };
}

export function QuoteVisual({
  scene,
  theme,
  format,
  durationInFrames,
  frame,
}: SceneViewProps<Quote> & { frame: number }) {
  const p = scene.props;
  const l = quoteLayout(format);
  const tokens = themeTokens(theme);
  const progress = quoteProgress(frame, durationInFrames, format.fps);
  const attributed = p.mode === "quotation";
  const displayedText = attributed ? "“" + p.text + "”" : p.text;
  const label = attributed
    ? "Creator-supplied quotation · not verified"
    : "Key takeaway";
  return (
    <SceneCanvas theme={theme} format={format}>
      <div
        style={{
          width: l.width,
          height: l.height,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: l.gap,
        }}
      >
        <div
          style={{
            width: l.contentWidth,
            height: l.headingHeight,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            color: tokens.accent,
            fontWeight: 700,
            fontSize: fitText(label, l.contentWidth, l.headingHeight, 34, 1.15),
            lineHeight: 1.15,
            overflowWrap: "anywhere",
          }}
        >
          {label}
        </div>
        <div
          style={{
            width: l.contentWidth,
            height: l.bodyHeight,
            boxSizing: "border-box",
            paddingLeft: Math.floor(l.contentWidth * 0.04),
            borderLeft: `6px solid ${tokens.accent}`,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            opacity: progress.text,
          }}
        >
          <span
            style={{
              width: "100%",
              fontFamily: attributed
                ? "Georgia, Times New Roman, serif"
                : tokens.fontFamily,
              fontWeight: attributed ? 400 : 700,
              fontSize: fitText(
                displayedText,
                l.contentWidth - Math.floor(l.contentWidth * 0.04) - 6,
                l.bodyHeight,
                format.height > format.width ? 92 : 86,
                1.2,
              ),
              lineHeight: 1.2,
              overflowWrap: "anywhere",
            }}
          >
            {displayedText}
          </span>
        </div>
        <div
          style={{
            width: l.contentWidth,
            height: l.footerHeight,
            flexShrink: 0,
            opacity: progress.footer,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: l.gap,
          }}
        >
          {p.mode === "quotation" ? (
            <>
              <div
                style={{
                  height: l.authorHeight,
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  fontWeight: 700,
                  color: tokens.accent,
                  fontSize: fitText(
                    p.attribution,
                    l.contentWidth,
                    l.authorHeight,
                    44,
                    1.15,
                  ),
                  lineHeight: 1.15,
                  overflowWrap: "anywhere",
                }}
              >
                {p.attribution}
              </div>
              <div
                style={{
                  height: l.sourceHeight,
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "flex-start",
                  fontSize: fitText(
                    p.source,
                    l.contentWidth,
                    l.sourceHeight,
                    34,
                    1.18,
                  ),
                  lineHeight: 1.18,
                  overflowWrap: "anywhere",
                }}
              >
                {p.source}
              </div>
            </>
          ) : (
            <div
              aria-hidden="true"
              style={{
                width: Math.floor(l.contentWidth * 0.28),
                height: 6,
                background: tokens.accent,
              }}
            />
          )}
        </div>
      </div>
    </SceneCanvas>
  );
}

export function QuoteScene(props: SceneViewProps<Quote>) {
  return <QuoteVisual {...props} frame={useCurrentFrame()} />;
}
