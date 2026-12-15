import type {
  BrandCaptionStyle,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { fitText, subtitleLayout, themeTokens } from "./layout.ts";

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
