import type { ContentViewport } from "./authored-presentation.ts";
import type { ReactNode } from "react";
import { AbsoluteFill } from "remotion";
import type { Theme, VideoFormat } from "@framepilot/schemas";
import { fitText, safeBounds, themeTokens } from "./layout.ts";

export function SceneCanvas({
  theme,
  format,
  title,
  fixedTitle = false,
  contentViewport,
  children,
}: {
  theme: Theme;
  format: VideoFormat;
  title?: string;
  fixedTitle?: boolean;
  contentViewport?: ContentViewport;
  children: ReactNode;
}) {
  const bounds = safeBounds(contentViewport ?? format);
  const tokens = themeTokens(theme);
  return (
    <AbsoluteFill
      style={{
        backgroundColor: tokens.background,
        color: tokens.foreground,
        fontFamily: tokens.fontFamily,
        padding: bounds.padding,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        overflow: "hidden",
        gap: 18,
      }}
    >
      {title ? (
        <div
          style={{
            flex: "0 0 auto",
            ...(fixedTitle
              ? {
                  height: bounds.height * 0.22,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }
              : {}),
            textAlign: "center",
            fontSize: fitText(
              title,
              bounds.width,
              bounds.height * 0.22,
              Math.min(58, bounds.width / 14),
              1.15,
            ),
            fontWeight: 700,
            lineHeight: 1.15,
            maxHeight: bounds.height * 0.22,
            overflow: "hidden",
            overflowWrap: "anywhere",
          }}
        >
          {title}
        </div>
      ) : null}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        {children}
      </div>
    </AbsoluteFill>
  );
}
