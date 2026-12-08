import type { IllustratedAssetKindV1 } from "@framepilot/schemas";

export {
  ILLUSTRATED_ASSET_KINDS_V1,
  type IllustratedAssetKindV1,
} from "@framepilot/schemas";

// Original, renderer-owned artwork. Version 1 is immutable once qualified.
// The transport browser/server geometry is extracted without visual changes.
export type IllustratedAssetV1Props = {
  kind: IllustratedAssetKindV1;
  background: string;
  foreground: string;
  accent: string;
  clockAngle?: number;
};

// All artwork uses local coordinates centered near (0, 0), with a nominal
// 224-by-200 footprint. No external resources or arbitrary SVG are accepted.
export function IllustratedAssetV1({
  kind,
  background,
  foreground,
  accent,
  clockAngle,
}: IllustratedAssetV1Props) {
  if (
    ![background, foreground, accent].every((color) =>
      /^#[0-9a-f]{6}$/i.test(color),
    )
  )
    throw new Error("Invalid illustrated asset palette.");

  if (
    clockAngle !== undefined &&
    (!Number.isFinite(clockAngle) || kind !== "clock")
  )
    throw new Error("Invalid illustrated clock angle.");

  switch (kind) {
    case "browser":
      return (
        <g stroke={foreground} strokeWidth={5} strokeLinejoin="round">
          <rect
            x={-106}
            y={-86}
            width={212}
            height={145}
            rx={17}
            fill={background}
          />
          <path d="M-104 -49 H104" fill="none" />
          {[-84, -66, -48].map((cx) => (
            <circle
              key={cx}
              cx={cx}
              cy={-68}
              r={5}
              fill={accent}
              stroke="none"
            />
          ))}
          <rect
            x={-84}
            y={-27}
            width={80}
            height={60}
            rx={8}
            fill={accent}
            opacity={0.65}
            stroke="none"
          />
          <path
            d="M12 -19 H80 M12 2 H70 M12 23 H57"
            stroke={accent}
            strokeLinecap="round"
          />
          <path d="M-25 60 L-34 83 H34 L25 60" fill={foreground} />
          <path d="M-57 86 H57" strokeLinecap="round" />
        </g>
      );
    case "server":
      return (
        <g stroke={foreground} strokeWidth={5}>
          <rect
            x={-95}
            y={-87}
            width={190}
            height={176}
            rx={19}
            fill={background}
          />
          {[-64, -13, 38].map((y) => (
            <g key={y}>
              <rect
                x={-77}
                y={y}
                width={154}
                height={37}
                rx={8}
                fill={accent}
                fillOpacity={0.13}
              />
              <circle
                cx={-55}
                cy={y + 18.5}
                r={7}
                fill={accent}
                stroke="none"
              />
              <path
                d={`M-28 ${y + 13} H50 M-28 ${y + 24} H30`}
                stroke={accent}
                strokeWidth={4}
                strokeLinecap="round"
              />
            </g>
          ))}
        </g>
      );
    case "brain":
      return (
        <g stroke={foreground} strokeWidth={5} strokeLinejoin="round">
          <path
            d="M0 -70 C-31 -103 -69 -78 -74 -48 C-108 -39 -111 5 -87 24 C-93 62 -51 86 -23 69 Q-7 83 0 62 Q7 83 23 69 C51 86 93 62 87 24 C111 5 108 -39 74 -48 C69 -78 31 -103 0 -70 Z"
            fill={accent}
            fillOpacity={0.28}
          />
          <path
            d="M0 -70 V62 M-74 -48 Q-42 -47 -39 -17 M-87 24 Q-48 5 -26 31 M-39 -17 Q-13 -21 -15 -45 M74 -48 Q42 -47 39 -17 M87 24 Q48 5 26 31 M39 -17 Q13 -21 15 -45"
            fill="none"
            strokeLinecap="round"
          />
        </g>
      );
    case "clock":
      return (
        <g stroke={foreground} strokeWidth={5} strokeLinecap="round">
          <circle r={82} fill={background} />
          <circle r={70} fill={accent} fillOpacity={0.13} stroke="none" />
          <path d="M0 -64 V-52 M64 0 H52 M0 64 V52 M-64 0 H-52" />
          {clockAngle === undefined ? (
            <path d="M0 -42 V0 L35 19" fill="none" strokeWidth={8} />
          ) : (
            <>
              <path d="M0 0 L35 19" fill="none" strokeWidth={8} />
              <path
                d="M0 0 V-42"
                transform={`rotate(${clockAngle % 360})`}
                fill="none"
                strokeWidth={8}
              />
            </>
          )}
          <circle r={6} fill={accent} />
        </g>
      );
    case "person":
      return (
        <g stroke={foreground} strokeWidth={5} strokeLinejoin="round">
          <path
            d="M-91 86 V69 Q-87 27 -40 22 H40 Q87 27 91 69 V86 Z"
            fill={accent}
          />
          <path d="M-24 13 V31 Q0 54 24 31 V13" fill={background} />
          <ellipse cy={-29} rx={51} ry={62} fill={background} />
          <path
            d="M-49 -40 Q-60 -90 0 -93 Q60 -90 49 -40 Q27 -52 14 -68 Q-4 -46 -49 -40 Z"
            fill={foreground}
          />
          <path d="M-21 -23 H-16 M16 -23 H21" strokeLinecap="round" />
          <path d="M-13 0 Q0 11 13 0" fill="none" strokeLinecap="round" />
        </g>
      );
    default:
      throw new Error("Unknown illustrated asset version 1 kind.");
  }
}
