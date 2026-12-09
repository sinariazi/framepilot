// Deterministic renderer-owned layout primitives. No model coordinates.
// The envelope includes the largest animated halo, stroke and state label.
export const EDITORIAL_OBJECT_RADIUS = 132;
export const EDITORIAL_LABEL_TAIL = 50;

export type EditorialPlacement = {
  x: number;
  y: number;
  scale: number;
  labelWidth: number;
};

export type EditorialRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
};

function validateRegion(region: EditorialRegion) {
  if (
    ![region.x, region.y, region.width, region.height].every(Number.isFinite) ||
    region.width <= 16 ||
    region.height <= EDITORIAL_LABEL_TAIL + 16
  )
    throw new Error("Invalid editorial content region.");
}

export function editorialObjectBounds(p: EditorialPlacement): EditorialRegion {
  const radius = EDITORIAL_OBJECT_RADIUS * p.scale;
  const halfWidth = Math.max(radius, p.labelWidth / 2);
  return {
    x: p.x - halfWidth,
    y: p.y - radius,
    width: 2 * halfWidth,
    height: 2 * radius + EDITORIAL_LABEL_TAIL,
  };
}

// Preserve the requested anchor and scale whenever the safe region permits.
// Otherwise shrink only as much as necessary and clamp the center.
export function fitEditorialPlacement(
  placement: EditorialPlacement,
  region: EditorialRegion,
): EditorialPlacement {
  validateRegion(region);
  if (
    ![placement.x, placement.y, placement.scale, placement.labelWidth].every(
      Number.isFinite,
    ) ||
    placement.scale <= 0 ||
    placement.labelWidth <= 0
  )
    throw new Error("Invalid editorial placement.");
  const pad = 8;
  const scale = Math.min(
    placement.scale,
    (region.width - 2 * pad) / (2 * EDITORIAL_OBJECT_RADIUS),
    (region.height - 2 * pad - EDITORIAL_LABEL_TAIL) /
      (2 * EDITORIAL_OBJECT_RADIUS),
  );
  const labelWidth = Math.min(placement.labelWidth, region.width - 2 * pad);
  const radius = EDITORIAL_OBJECT_RADIUS * scale;
  const halfWidth = Math.max(radius, labelWidth / 2);
  const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v));
  return {
    x: clamp(
      placement.x,
      region.x + pad + halfWidth,
      region.x + region.width - pad - halfWidth,
    ),
    y: clamp(
      placement.y,
      region.y + pad + radius,
      region.y + region.height - pad - radius - EDITORIAL_LABEL_TAIL,
    ),
    scale,
    labelWidth,
  };
}

// Shared overview and detail compositions, independent of subject/asset kind.
// Each cell owns its full conservative visual envelope, not just its center.
export function layoutEditorialObjects({
  region,
  count,
  portrait,
  focus,
}: {
  region: EditorialRegion;
  count: number;
  portrait: boolean;
  focus: number | null;
}): EditorialPlacement[] {
  validateRegion(region);
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > 4 ||
    (focus !== null &&
      (!Number.isInteger(focus) || focus < 0 || focus >= count))
  )
    throw new Error("Invalid editorial object roster.");
  const result: EditorialPlacement[] = [];
  function put(index: number, cell: EditorialRegion, scale: number) {
    result[index] = fitEditorialPlacement(
      {
        x: cell.x + cell.width / 2,
        y: cell.y + (cell.height - EDITORIAL_LABEL_TAIL) / 2,
        scale,
        labelWidth: cell.width - 16,
      },
      cell,
    );
  }
  if (focus !== null) {
    const others = Array.from({ length: count }, (_, i) => i).filter(
      (i) => i !== focus,
    );
    const main = portrait
      ? { ...region, height: region.height * 0.57 }
      : { ...region, width: region.width * 0.42 };
    put(focus, main, portrait ? 1.15 : 1.05);
    const rest = portrait
      ? {
          ...region,
          y: region.y + main.height,
          height: region.height - main.height,
        }
      : {
          ...region,
          x: region.x + main.width,
          width: region.width - main.width,
        };
    const cellWidth = rest.width / others.length;
    others.forEach((i, n) =>
      put(
        i,
        { ...rest, x: rest.x + n * cellWidth, width: cellWidth },
        0.72,
      ),
    );
  } else {
    const columns = portrait ? 2 : count;
    const rows = Math.ceil(count / columns);
    const cellWidth = region.width / columns;
    const cellHeight = region.height / rows;
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / columns);
      const inRow = Math.min(columns, count - row * columns);
      put(
        i,
        {
          x: region.x + ((i % columns) + (columns - inRow) / 2) * cellWidth,
          y: region.y + row * cellHeight,
          width: cellWidth,
          height: cellHeight,
        },
        0.92,
      );
    }
  }
  return result;
}
