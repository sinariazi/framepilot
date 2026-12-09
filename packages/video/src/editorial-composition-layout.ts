import type { EditorialLayoutSelection } from "@framepilot/schemas";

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
      put(i, { ...rest, x: rest.x + n * cellWidth, width: cellWidth }, 0.72),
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

export type EditorialConnector = {
  from: number;
  to: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

export function layoutEditorialRelationship({
  region,
  portrait,
  selection,
}: {
  region: EditorialRegion;
  portrait: boolean;
  selection: EditorialLayoutSelection;
}) {
  validateRegion(region);
  const { layout, order } = selection;
  const count = order.length;
  if (
    ![
      "comparison",
      "cause-effect",
      "feedback-loop",
      "internal-mechanism",
      "character-story",
    ].includes(layout) ||
    count < 2 ||
    count > 4 ||
    new Set(order).size !== count ||
    order.some((i) => !Number.isInteger(i) || i < 0 || i >= count) ||
    (layout === "comparison" && count !== 2) ||
    (layout === "feedback-loop" && count < 3)
  )
    throw new Error("Invalid editorial relationship roster.");

  if (layout === "internal-mechanism" || layout === "character-story") {
    const gap = 28;
    const inset = 12;
    const lead = portrait
      ? { ...region, height: (region.height - gap) * 0.52 }
      : { ...region, width: (region.width - gap) * 0.42 };
    const rest = portrait
      ? {
          ...region,
          y: lead.y + lead.height + gap,
          height: region.height - lead.height - gap,
        }
      : {
          ...region,
          x: lead.x + lead.width + gap,
          width: region.width - lead.width - gap,
        };
    const placements: EditorialPlacement[] = [];
    const cells: EditorialRegion[] = [];
    const put = (index: number, cell: EditorialRegion, scale: number) => {
      cells[index] = cell;
      placements[index] = fitEditorialPlacement(
        {
          x: cell.x + cell.width / 2,
          y: cell.y + (cell.height - EDITORIAL_LABEL_TAIL) / 2,
          scale,
          labelWidth: cell.width - 16,
        },
        cell,
      );
    };
    const shrink = (box: EditorialRegion) => ({
      x: box.x + inset,
      y: box.y + inset,
      width: box.width - 2 * inset,
      height: box.height - 2 * inset,
    });
    put(order[0]!, shrink(lead), 1.4);
    const context = shrink(rest);
    const cellWidth = context.width / (count - 1);
    order.slice(1).forEach((index, n) =>
      put(
        index,
        {
          ...context,
          x: context.x + n * cellWidth,
          width: cellWidth,
        },
        0.82,
      ),
    );
    // Grouping is explicitly authored, not a physical cutaway or inferred causal event.
    return {
      placements,
      cells,
      connectors: [] as EditorialConnector[],
      group: rest,
      lead,
    };
  }

  const loop = layout === "feedback-loop";
  const stacked = portrait && count === 2;
  const grid = loop || (portrait && count > 2);
  const columns = stacked ? 1 : grid ? 2 : count;
  const rows = stacked || grid ? 2 : 1;
  const gap = 38;
  const cellWidth = (region.width - (columns - 1) * gap) / columns;
  const cellHeight = (region.height - (rows - 1) * gap) / rows;
  const placements: EditorialPlacement[] = [];
  const cells: EditorialRegion[] = [];
  const panoramicLoop =
    selection.spaciousLoop &&
    loop &&
    count === 3 &&
    !portrait &&
    region.height >= 210;

  const spatialOrder =
    selection.stablePair && layout === "cause-effect" && count === 2
      ? [0, 1]
      : order;
  spatialOrder.forEach((index, n) => {
    if (panoramicLoop) {
      // Stagger the center actor above the closing edge. Reserve the full
      // top label envelope before sizing the glyphs; the other two actors
      // sit at the bottom of their independent columns.
      const width = (region.width - 2 * gap) / 3;
      const cell = { ...region, x: region.x + n * (width + gap), width };
      cells[index] = cell;
      placements[index] = fitEditorialPlacement(
        {
          x: cell.x + width / 2,
          y: n === 1 ? cell.y : cell.y + cell.height,
          scale: Math.min(
            0.92,
            (cell.height - 108) / (3 * EDITORIAL_OBJECT_RADIUS),
          ),
          labelWidth: Math.min(width - 16, 230),
        },
        cell,
      );
      return;
    }
    // Snake ordering keeps each consecutive edge between adjacent cells.
    // The 3-node cycle is triangular, rather than inventing a fourth actor.
    const col = grid
      ? loop && count === 3 && n === 0
        ? 0.5
        : n < 2
          ? n
          : 3 - n
      : stacked
        ? 0
        : n;
    const row = grid
      ? loop && count === 3
        ? n === 0
          ? 0
          : 1
        : Math.floor(n / 2)
      : stacked
        ? n
        : 0;
    const adjustedCol = loop && count === 3 && n > 0 ? 2 - n : col;
    const cell = {
      x: region.x + adjustedCol * (cellWidth + gap),
      y: region.y + row * (cellHeight + gap),
      width: cellWidth,
      height: cellHeight,
    };
    cells[index] = cell;
    placements[index] = fitEditorialPlacement(
      {
        x: cell.x + cell.width / 2,
        y: cell.y + (cell.height - EDITORIAL_LABEL_TAIL) / 2,
        scale: layout === "comparison" ? 1.15 : 0.9,
        labelWidth: selection.trace
          ? Math.min(cell.width - 16, 230)
          : cell.width - 16,
      },
      cell,
    );
  });

  // Clip connector endpoints to conservative visual envelopes. The extra
  // clearance leaves room for the arrowhead and avoids text/glyph overlays.
  function connector(from: number, to: number): EditorialConnector {
    const a = editorialObjectBounds(placements[from]!);
    const b = editorialObjectBounds(placements[to]!);
    const ax = a.x + a.width / 2,
      ay = a.y + a.height / 2;
    const bx = b.x + b.width / 2,
      by = b.y + b.height / 2;
    const dx = bx - ax,
      dy = by - ay;
    const length = Math.hypot(dx, dy);
    const ux = dx / length,
      uy = dy / length;
    const exit = (box: EditorialRegion) =>
      Math.min(
        Math.abs(ux) > 1e-9 ? box.width / (2 * Math.abs(ux)) : Infinity,
        Math.abs(uy) > 1e-9 ? box.height / (2 * Math.abs(uy)) : Infinity,
      ) + 5;
    const start = exit(a),
      end = exit(b);
    if (!(length > start + end))
      throw new Error("Editorial connector has no clearance.");
    return {
      from,
      to,
      x1: ax + ux * start,
      y1: ay + uy * start,
      x2: bx - ux * end,
      y2: by - uy * end,
    };
  }
  const connectors =
    layout === "comparison"
      ? []
      : order.slice(1).map((to, i) => connector(order[i]!, to));
  if (loop) connectors.push(connector(order[count - 1]!, order[0]!));
  return { placements, cells, connectors, group: null, lead: null };
}

/** One pass over explicitly authored edges, never an inferred delivery or repeat. */
export function editorialTracePoint(
  connectors: readonly EditorialConnector[],
  progress: number,
) {
  if (
    !Number.isFinite(progress) ||
    progress < 0 ||
    progress > 1 ||
    connectors.length === 0
  )
    throw new Error("Invalid editorial trace.");
  const travel = progress * connectors.length;
  const index = Math.min(connectors.length - 1, Math.floor(travel));
  const edge = connectors[index]!;
  const t = travel - index;
  return {
    index,
    x: edge.x1 + (edge.x2 - edge.x1) * t,
    y: edge.y1 + (edge.y2 - edge.y1) * t,
    radius: Math.min(4, Math.hypot(edge.x2 - edge.x1, edge.y2 - edge.y1) / 6),
  };
}
