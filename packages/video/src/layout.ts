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

export function safeBounds(format: { width: number; height: number }) {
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
  const height = Math.round(format.height * 0.15);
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

export function chartViewport(
  format: VideoFormat,
  xLabel = "",
  yLabel = "",
  provenance = false,
  viewport?: { width: number; height: number },
) {
  const portrait = format.height > format.width;
  const bounds = viewport ? safeBounds(viewport) : undefined;
  const width = bounds?.width ?? (portrait ? 620 : 1000);
  const height = bounds
    ? Math.floor(bounds.height * 0.78 - 18)
    : portrait
      ? 850
      : 510;
  const axisFont = viewport ? (portrait ? 36 : 32) : CHART_AXIS_FONT_SIZE;
  const lineHeight = viewport
    ? Math.ceil(axisFont * 1.2)
    : CHART_AXIS_LINE_HEIGHT;
  const tickFont = viewport ? 34 : 15;
  if (viewport) {
    const top =
      40 + chartAxisLines(yLabel, width - 40, axisFont).length * lineHeight;
    const bottom =
      82 +
      chartAxisLines(xLabel, width - 40, axisFont).length * lineHeight +
      (provenance ? 38 : 0);
    return {
      width,
      height,
      plot: {
        x: 140,
        y: top,
        width: width - 200,
        height: height - top - bottom,
      },
      axisFont,
      lineHeight,
      tickFont,
    };
  }
  const top = Math.max(
    52,
    32 + chartAxisLines(yLabel, width - 40).length * CHART_AXIS_LINE_HEIGHT,
  );
  const bottom =
    Math.max(
      86,
      54 + chartAxisLines(xLabel, width - 40).length * CHART_AXIS_LINE_HEIGHT,
    ) + (provenance ? 34 : 0);
  return {
    width,
    height,
    axisFont,
    lineHeight,
    tickFont,
    plot: { x: 100, y: top, width: width - 150, height: height - top - bottom },
  };
}

export const CHART_AXIS_FONT_SIZE = 20;
export const CHART_AXIS_LINE_HEIGHT = 24;

// Preserve full label text (including unbroken words) at a fixed readable size.
export function chartAxisLines(
  text: string,
  width: number,
  fontSize = CHART_AXIS_FONT_SIZE,
): string[] {
  const capacity = Math.max(1, Math.floor(width / (fontSize * 1.05)));
  const rows: string[] = [];
  for (const paragraph of text.trim().split(/\s+/)) {
    let chars = Array.from(paragraph);
    const previous = rows.at(-1);
    if (
      previous &&
      Array.from(previous).length + 1 + chars.length <= capacity
    ) {
      rows[rows.length - 1] = previous + " " + paragraph;
      continue;
    }
    while (chars.length > capacity) {
      rows.push(chars.slice(0, capacity).join(""));
      chars = chars.slice(capacity);
    }
    if (chars.length) rows.push(chars.join(""));
  }
  return rows;
}

export function figureViewport(format: VideoFormat) {
  return format.height > format.width
    ? { x: 70, y: -10, width: 360, height: 470 }
    : { x: 0, y: 0, width: 500, height: 430 };
}
