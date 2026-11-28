import type { Theme, VideoFormat } from "@framepilot/schemas";

const fonts: Record<Theme["font"], string> = {
  sans: "Arial, Helvetica, sans-serif",
  serif: "Georgia, Times New Roman, serif",
  mono: "Menlo, Consolas, monospace",
};

export function themeTokens(theme: Theme) {
  return {
    background: theme.background,
    foreground: theme.foreground,
    accent: theme.accent,
    fontFamily: fonts[theme.font],
  };
}

export function safeBounds(format: VideoFormat) {
  const padding = Math.round(Math.min(format.width, format.height) * 0.08);
  return {
    padding,
    width: format.width - 2 * padding,
    height: format.height - 2 * padding,
    portrait: format.height > format.width,
  };
}

export function headlineFontSize(text: string, format: VideoFormat): number {
  const { width, height } = safeBounds(format);
  // Conservative size for long strings; wrapping and clipping remain bounded.
  const chars = Math.max(1, Array.from(text).length);
  const size = Math.floor(
    Math.min(width * 0.11, height * 0.12, width / Math.sqrt(chars * 3.2)),
  );
  return Math.max(24, size);
}
