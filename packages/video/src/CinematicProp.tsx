import { useId } from "react";
import type { ChannelEditorialAssetKind } from "@framepilot/schemas";

const kinds = [
  "notebook",
  "book",
  "mug",
  "attention",
  "gateway",
  "queue",
  "sensor",
] as const;
type Kind = (typeof kinds)[number];

export function isCinematicProp(kind: ChannelEditorialAssetKind): kind is Kind {
  return (kinds as readonly string[]).includes(kind);
}

// Original reusable vector art; nominal envelope ±132 units. Props use
// channel palette and deterministic local gradients, never external assets.
export function CinematicProp({
  kind,
  background,
  foreground,
  accent,
}: {
  kind: Kind;
  background: string;
  foreground: string;
  accent: string;
}) {
  const id = useId();
  const surface = `url(#${id}-surface)`;
  return (
    <g
      data-editorial-asset={kind}
      stroke={foreground}
      strokeWidth="3"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        <linearGradient id={id + "-surface"} x2="1" y2="1">
          <stop stopColor={accent} />
          <stop offset="1" stopColor={background} />
        </linearGradient>
      </defs>
      <ellipse
        cy="94"
        rx="100"
        ry="15"
        fill={foreground}
        opacity=".14"
        stroke="none"
      />
      {kind === "book" || kind === "notebook" ? (
        <>
          <path
            d="M-102-56Q-50-80 0-45Q50-80 102-56V61Q50 42 0 80Q-50 42-102 61Z"
            fill={surface}
          />
          <path
            d="M-92-64Q-50-78 0-42Q50-78 92-64V48Q50 33 0 68Q-50 33-92 48Z"
            fill={background}
          />
          <path
            d="M0-42V68M-75-37Q-40-45-14-23M-75-15Q-40-23-14-1M-75 7Q-40-1-14 21M14-23Q40-45 75-37M14-1Q40-23 75-15M14 21Q40-1 75 7"
            fill="none"
            stroke={accent}
          />
          {kind === "notebook" ? (
            <path d="M40 43L86-51 93-47 49 48 36 56Z" fill={accent} />
          ) : (
            <path d="M53-67V-17L64-25 75-17V-66" fill={accent} />
          )}
        </>
      ) : kind === "mug" ? (
        <>
          <path
            d="M54-29Q112-51 108 2Q104 44 61 39L60 23Q87 26 89 2Q91-17 64-12Z"
            fill={surface}
          />
          <path d="M-69-41Q-59 70 0 77Q60 70 69-41Z" fill={surface} />
          <ellipse cy="-41" rx="69" ry="26" fill={background} />
          <ellipse
            cy="-33"
            rx="53"
            ry="15"
            fill={foreground}
            fillOpacity=".45"
          />
          <path
            d="M-25-72Q-44-92-20-106M15-72Q0-89 21-105"
            stroke={accent}
            fill="none"
          />
          <path
            d="M-43-13L-33 42"
            stroke={foreground}
            opacity=".45"
            strokeWidth="6"
          />
        </>
      ) : kind === "attention" ? (
        <>
          <path d="M-105 0Q0-115 105 0Q0 115-105 0Z" fill={surface} />
          <circle r="49" fill={background} />
          <circle r="32" fill={accent} />
          <circle r="16" fill={foreground} />
          <circle cx="-9" cy="-13" r="7" fill={background} stroke="none" />
          <path
            d="M-95-69L-67-49M0-96V-67M95-69L67-49"
            stroke={accent}
            strokeWidth="5"
          />
        </>
      ) : kind === "gateway" ? (
        <>
          <path d="M-94 16L-52-19 94-8 56 34Z" fill={surface} />
          <path d="M-94 16V52L56 75V34L94-8V29L56 75Z" fill={background} />
          <path d="M-75 7V-75M75-1V-90" strokeWidth="8" />
          {[-65, -39, -13, 13].map((x, i) => (
            <rect
              key={x}
              x={x}
              y={36 + i * 3}
              width="17"
              height="9"
              rx="2"
              fill={accent}
            />
          ))}
        </>
      ) : kind === "queue" ? (
        <>
          {[-62, -18, 26].map((y, i) => (
            <g key={y} transform={`translate(0 ${y})`}>
              <path d="M-91-6L-36-31 94-12 37 15Z" fill={surface} />
              <path d="M-91-6V22L37 45V15L94-12V16L37 45Z" fill={background} />
              <circle
                cx="-65"
                cy="12"
                r="6"
                fill={i === 0 ? accent : foreground}
              />
              <path d="M-45 16L18 28" stroke={accent} strokeWidth="5" />
            </g>
          ))}
        </>
      ) : (
        <>
          <path d="M-65 63L-77-32 0-84 77-32 65 63 0 95Z" fill={surface} />
          <circle r="46" cy="-7" fill={background} />
          <circle r="27" cy="-7" fill={accent} fillOpacity=".42" />
          <circle r="10" cy="-7" fill={foreground} />
          <path
            d="M-50-66Q0-116 50-66M-29-53Q0-79 29-53"
            fill="none"
            stroke={accent}
          />
          <path d="M-31 61H31" stroke={accent} strokeWidth="7" />
        </>
      )}
    </g>
  );
}
