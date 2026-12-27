import type { Scene, VideoFormat } from "@framepilot/schemas";
import { subtitleLayout } from "./layout.ts";

export type ContentViewport = { width: number; height: number };

// Use the same composition area for narrated preview and either export mode.
// The semantic output format is unchanged (routing, timing, media identity).
export function authoredContentViewport(
  scene: Scene,
  format: VideoFormat,
): ContentViewport | undefined {
  const supported =
    (scene.type === "illustrated-composition" &&
      scene.props.storybook?.direction?.motionStyle ===
        "directed-editorial-v1") ||
    (scene.type === "diagram" &&
      scene.actorArtwork?.version === 2 &&
      [
        "flow-v2",
        "comparison-v1",
        "comparison-v2",
        "state-sequence-v1",
      ].includes(scene.conceptualDetail?.kind ?? "")) ||
    ((scene.type === "bar-chart" || scene.type === "line-chart") &&
      !!scene.props.provenance);
  return supported
    ? { width: format.width, height: subtitleLayout(format).top }
    : undefined;
}

export function authoredViewBox(
  format: VideoFormat,
  viewport?: ContentViewport,
) {
  const portrait = format.height > format.width;
  const w = portrait ? 900 : 1600;
  return {
    w,
    h: viewport
      ? Math.floor((viewport.height * w) / viewport.width)
      : portrait
        ? 1320
        : 900,
  };
}

export function stateTableGeometry(w: number, h: number, rows: number) {
  const y = 175;
  const rowH = Math.floor((h - 110 - y - 85) / rows);
  return { x: 48, y, w: w - 96, rowH, labelW: w < 1000 ? 245 : 265 };
}

export function evidencePanelGeometry(w: number, h: number, count: number) {
  const portrait = w < 1000;
  const y = 270,
    margin = 52,
    gap = 22;
  const span = w - 2 * margin;
  return {
    y,
    width: portrait ? span : (span - (count - 1) * gap) / count,
    height: portrait ? (h - 100 - y - (count - 1) * gap) / count : h - 100 - y,
    gap,
  };
}
