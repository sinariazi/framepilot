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

// Reserve a dedicated subtitle band without distorting the scene canvas.
export function subtitleLayout(format: VideoFormat) {
  const portrait = format.height > format.width;
  const bottom = Math.round(format.height * (portrait ? 0.1 : 0.035));
  const height = Math.round(format.height * (portrait ? 0.15 : 0.15));
  const side = Math.round(format.width * 0.08);
  return { side, bottom, height, top: format.height - bottom - height };
}

export function sceneScale(format: VideoFormat, burnedIn: boolean) {
  if (!burnedIn) return 1;
  return subtitleLayout(format).top / format.height;
}

// Conservative character-capacity estimate including explicit newlines and
// long unbroken words. No browser measurement or nondeterministic font loading.
export function fitText(
  text: string,
  width: number,
  height: number,
  maximum: number,
  lineHeight = 1.2,
): number {
  const lines = text.split("\n");
  for (let size = Math.max(1, Math.floor(maximum)); size > 1; size--) {
    const capacity = Math.max(1, Math.floor(width / (size * 1.05)));
    const count = lines.reduce((total, line) => {
      const words = line.split(/\s+/);
      let used = 0;
      let rows = 1;
      for (const word of words) {
        let length = Array.from(word).length;
        if (used && used + 1 + length > capacity) {
          rows++;
          used = 0;
        } else if (used) used++;
        while (length > capacity - used) {
          length -= capacity - used;
          rows++;
          used = 0;
        }
        used += length;
      }
      return total + rows;
    }, 0);
    if (count * size * lineHeight <= height) return size;
  }
  return 1;
}

export function diagramViewport(
  format: VideoFormat,
  layout: "horizontal" | "vertical" | "radial",
) {
  const portrait = format.height > format.width;
  return {
    width: portrait ? 600 : 1000,
    height: portrait ? 850 : 500,
    layout:
      portrait && layout === "horizontal" ? ("vertical" as const) : layout,
  };
}

export function chartViewport(format: VideoFormat) {
  const portrait = format.height > format.width;
  const width = portrait ? 620 : 1000;
  const height = portrait ? 850 : 510;
  return {
    width,
    height,
    plot: { x: 100, y: 22, width: width - 150, height: height - 150 },
  };
}
