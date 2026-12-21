import type { DiagramRect } from "./object-diagram-layout.ts";

// Shared foreground art envelope. The maximum transient focus scale is
// reserved here, so neither the illustration nor its pulse can cross its
// allocated actor lane or the external route corridor.
export function foregroundArtworkSize(region: DiagramRect, maxScale = 1.12) {
  return Math.min(region.width, region.height) / maxScale;
}

export function foregroundFlowActor(rect: DiagramRect, portrait: boolean) {
  const { x, y, width: w, height: h } = rect;
  // Portrait: foreground subject and captioned actor on a single row.
  // Landscape: stacked subject, labels and two inventory rows.
  const artRegion = portrait
    ? { x: x + w * 0.035, y: y + h * 0.06, width: w * 0.43, height: h * 0.88 }
    : { x: x + w * 0.1, y: y + h * 0.02, width: w * 0.8, height: h * 0.48 };
  const labelX = x + w * (portrait ? 0.725 : 0.5);
  const titleY = y + h * (portrait ? 0.24 : 0.59);
  const roleY = y + h * (portrait ? 0.41 : 0.7);
  const inventory = portrait
    ? { x: x + w * 0.49, y: y + h * 0.49, width: w * 0.48, height: h * 0.48 }
    : { x: x + w * 0.13, y: y + h * 0.72, width: w * 0.74, height: h * 0.26 };
  const labelWidth = w * (portrait ? 0.48 : 0.94);
  return {
    artRegion,
    artSize: foregroundArtworkSize(artRegion),
    artX: artRegion.x + artRegion.width / 2,
    artY: artRegion.y + artRegion.height / 2,
    labelX,
    titleY,
    roleY,
    labelWidth,
    titleSize: h * (portrait ? 0.19 : 0.115),
    roleSize: h * (portrait ? 0.13 : 0.085),
    inventory,
  };
}

export function foregroundInventorySize(region: DiagramRect) {
  // Three columns and two rows; reserve 12% of each cell as whitespace.
  return Math.min(region.width / 3, region.height / 2) * 0.88;
}

export function foregroundInventorySlot(region: DiagramRect, index: number) {
  return {
    x: region.x + (((index % 3) + 0.5) * region.width) / 3,
    y: region.y + ((Math.floor(index / 3) + 0.5) * region.height) / 2,
  };
}
