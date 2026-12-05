import type { DiagramObjectKind } from "@framepilot/schemas";

// Original fixed geometry in a shared 48x48 coordinate system.
// Every path is developer-authored and stays inside the icon viewport.
const glyphs = {
  generic: [
    "M8 15 L24 7 L40 15 L24 23 Z",
    "M8 15 V34 L24 42 L40 34 V15",
    "M24 23 V42",
  ],
  server: [
    "M7 6 H41 V20 H7 Z",
    "M7 28 H41 V42 H7 Z",
    "M13 13 H15 M13 35 H15",
    "M23 13 H34 M23 35 H34",
  ],
  database: [
    "M7 12 C7 3 41 3 41 12 C41 21 7 21 7 12 Z",
    "M7 12 V36 C7 45 41 45 41 36 V12",
    "M7 24 C7 33 41 33 41 24",
  ],
  cloud: ["M12 37 C2 37 2 22 12 21 C13 9 29 5 35 18 C47 17 47 37 36 37 Z"],
  api: ["M16 12 L5 24 L16 36", "M32 12 L43 24 L32 36", "M28 8 L20 40"],
  user: [
    "M24 5 A9 9 0 1 1 24 23 A9 9 0 1 1 24 5 Z",
    "M7 42 V37 C7 22 41 22 41 37 V42 Z",
  ],
  browser: [
    "M5 7 H43 V41 H5 Z",
    "M5 16 H43",
    "M10 11 H12 M17 11 H19 M24 11 H26",
    "M13 24 H35 M13 31 H29",
  ],
  computer: ["M5 6 H43 V34 H5 Z", "M24 34 V42 M14 42 H34", "M9 29 H39"],
  queue: [
    "M4 13 H44 V35 H4 Z",
    "M9 19 H15 V29 H9 Z",
    "M21 19 H27 V29 H21 Z",
    "M33 19 H39 V29 H33 Z",
  ],
  document: [
    "M10 5 H29 L39 15 V43 H10 Z",
    "M29 5 V15 H39",
    "M16 22 H33 M16 29 H33 M16 36 H27",
  ],
  tool: [
    "M30 7 C20 7 16 15 21 23 L7 36 C3 40 9 45 13 41 L27 28 C35 31 43 23 41 15 L32 22 L25 15 Z",
  ],
  memory: [
    "M5 10 H43 V35 H5 Z",
    "M10 16 H19 V27 H10 Z",
    "M29 16 H38 V27 H29 Z",
    "M11 35 V41 M18 35 V41 M30 35 V41 M37 35 V41",
  ],
  "ai-agent": [
    "M9 15 H39 Q43 15 43 20 V36 Q43 41 38 41 H10 Q5 41 5 36 V20 Q5 15 9 15 Z",
    "M24 15 V5 M19 5 H29",
    "M14 24 H17 M31 24 H34",
    "M17 33 H31",
  ],
} as const satisfies Record<DiagramObjectKind, readonly string[]>;

export function DiagramObjectGlyph({
  kind,
  x,
  y,
  size,
  color,
}: {
  kind: DiagramObjectKind;
  x: number;
  y: number;
  size: number;
  color: string;
}) {
  if (
    !Object.hasOwn(glyphs, kind) ||
    ![x, y, size].every(Number.isFinite) ||
    size <= 0 ||
    !/^#[0-9a-fA-F]{6}$/.test(color)
  ) {
    throw new Error("Invalid diagram object glyph.");
  }

  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      data-object-kind={kind}
    >
      <g
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {glyphs[kind].map((path) => (
          <path key={path} d={path} />
        ))}
      </g>
    </svg>
  );
}
