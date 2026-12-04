import type { ReactNode } from "react";
import type {
  PresentationBoard,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { stagedProgress } from "./geometry.ts";
import { fitText, safeBounds, themeTokens } from "./layout.ts";

export function presentationLayout(format: VideoFormat, count: number) {
  const { width, height, portrait } = safeBounds(format);
  const gap = Math.round(Math.min(width, height) * 0.035);
  const figureWidth = portrait ? width : Math.floor((width - gap) * 0.34);
  const figureHeight = portrait ? Math.floor((height - gap) * 0.36) : height;
  const boardWidth = portrait ? width : width - gap - figureWidth;
  const boardHeight = portrait ? height - gap - figureHeight : height;
  const padding = Math.round(Math.min(boardWidth, boardHeight) * 0.06);
  const innerWidth = boardWidth - 2 * padding;
  const innerHeight = boardHeight - 2 * padding;
  const titleHeight = Math.floor(innerHeight * 0.25);
  const rowGap = Math.round(padding * 0.5);
  const rowHeight = Math.floor(
    (innerHeight - titleHeight - count * rowGap) / count,
  );
  const markerWidth = Math.round(Math.min(innerWidth, rowHeight) * 0.15);
  return {
    portrait,
    width,
    height,
    gap,
    figureWidth,
    figureHeight,
    boardWidth,
    boardHeight,
    padding,
    innerWidth,
    titleHeight,
    rowGap,
    rowHeight,
    markerWidth,
    textWidth: innerWidth - markerWidth - rowGap,
  };
}

export function PresentationStage({
  board,
  figure,
  theme,
  format,
  frame,
  durationInFrames,
}: {
  board: PresentationBoard;
  figure: ReactNode;
  theme: Theme;
  format: VideoFormat;
  frame: number;
  durationInFrames: number;
}) {
  const l = presentationLayout(format, board.points.length);
  const tokens = themeTokens(theme);
  return (
    <div
      style={{
        width: l.width,
        height: l.height,
        display: "flex",
        flexDirection: l.portrait ? "column" : "row",
        gap: l.gap,
        flexShrink: 0,
        alignItems: "center",
      }}
    >
      <div
        style={{
          width: l.figureWidth,
          height: l.figureHeight,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {figure}
      </div>
      <section
        aria-label="Presentation board"
        style={{
          width: l.boardWidth,
          height: l.boardHeight,
          boxSizing: "border-box",
          padding: l.padding,
          borderRadius: l.padding * 0.6,
          boxShadow: `inset 0 0 0 3px ${tokens.accent}`,
          display: "flex",
          flexDirection: "column",
          gap: l.rowGap,
          flexShrink: 0,
          fontFamily: tokens.fontFamily,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: l.titleHeight,
            flexShrink: 0,
            fontWeight: 700,
            fontSize: fitText(
              board.title,
              l.innerWidth,
              l.titleHeight,
              72,
              1.12,
            ),
            color: tokens.accent,
            lineHeight: 1.12,
            overflowWrap: "anywhere",
            display: "flex",
            alignItems: "center",
          }}
        >
          {board.title}
        </div>
        {board.points.map((point, index) => {
          const progress = stagedProgress(
            frame,
            durationInFrames,
            index,
            board.points.length,
            format.fps,
          );
          return (
            <div
              key={index}
              style={{
                height: l.rowHeight,
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                gap: l.rowGap,
                opacity: progress,
                transform: `translateY(${12 * (1 - progress)}px)`,
                borderTop: `1px solid ${tokens.accent}`,
                boxSizing: "border-box",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: l.markerWidth,
                  flexShrink: 0,
                  textAlign: "center",
                  fontSize: Math.min(42, l.markerWidth * 0.7),
                  fontWeight: 700,
                  color: tokens.accent,
                }}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontWeight: 600,
                  lineHeight: 1.18,
                  overflowWrap: "anywhere",
                  fontSize: fitText(
                    point,
                    l.textWidth,
                    l.rowHeight - 8,
                    52,
                    1.18,
                  ),
                }}
              >
                {point}
              </span>
            </div>
          );
        })}
      </section>
    </div>
  );
}
