import { useId } from "react";
import type { CinematicBackdrop } from "@framepilot/schemas";

// Shared interchangeable environment layers; foreground actors and props
// retain their world coordinates. Original vector artwork only.
export function StudyScenery({ backdrop }: { backdrop: CinematicBackdrop }) {
  const id = useId(),
    cafe = backdrop === "rainy-cafe-v1";
  return (
    <g data-cinematic-backdrop={backdrop}>
      <defs>
        <linearGradient id={id + "-wall"} x2=".8" y2="1">
          <stop stopColor={cafe ? "#e6d9ba" : "#efd8ae"} />
          <stop offset="1" stopColor={cafe ? "#8b9b93" : "#a46c51"} />
        </linearGradient>
      </defs>
      <rect
        x="-250"
        y="-180"
        width="1720"
        height="1120"
        fill={`url(#${id}-wall)`}
      />
      {cafe ? (
        <g>
          <rect
            x="163"
            y="12"
            width="555"
            height="374"
            rx="18"
            fill="#687f89"
            stroke="#514e4a"
            strokeWidth="13"
          />
          <path
            d="M163 245L275 167 341 235 438 118 514 235 619 179 718 264V386H163Z"
            fill="#4f6873"
            opacity=".65"
          />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
            <path
              key={i}
              d={`M${190 + i * 43} ${35 + (i % 3) * 49}l-27 83m21 18l-19 56`}
              stroke="#d7e3dd"
              strokeWidth="3"
              opacity=".42"
            />
          ))}
          <path d="M440 12V386M163 188H718" stroke="#514e4a" strokeWidth="9" />
          <path d="M151 390H729" stroke="#ead3a6" strokeWidth="15" />
          <rect
            x="850"
            y="125"
            width="285"
            height="230"
            rx="8"
            fill="#4a5351"
            stroke="#714b3e"
            strokeWidth="7"
          />
          {[0, 1, 2, 3].map((i) => (
            <path
              key={i}
              d={`M875 ${161 + i * 42}h${200 - i * 18}`}
              stroke="#d6c6a4"
              strokeWidth="6"
              opacity=".66"
            />
          ))}
        </g>
      ) : (
        <g>
          {[0, 1, 2].map((row) => (
            <g key={row} transform={`translate(0 ${row * 142})`}>
              <rect
                x="150"
                y="10"
                width="1000"
                height="121"
                fill="#7e4c3b"
                opacity=".73"
              />
              {Array.from({ length: 27 }, (_, i) => (
                <g
                  key={i}
                  transform={`translate(${165 + i * 36} ${24 + (i % 4) * 6})`}
                >
                  <rect
                    width="29"
                    height={95 - (i % 4) * 6}
                    rx="3"
                    fill={["#62796a", "#b47758", "#d1aa76", "#756a73"][i % 4]}
                    stroke="#6b4c42"
                    strokeWidth="2"
                  />
                  <path
                    d="M4 13H25M4 19H25"
                    stroke="#e9d1a7"
                    strokeWidth="2"
                    opacity=".7"
                  />
                </g>
              ))}
              <path d="M143 131H1157" stroke="#553b35" strokeWidth="14" />
            </g>
          ))}
          <path
            d="M150 0V445M1150 0V445M650 0V445"
            stroke="#775140"
            strokeWidth="16"
          />
        </g>
      )}
      <path d="M-360 545H1540V890H-360z" fill={cafe ? "#968f80" : "#a46854"} />
      <path
        d="M160 850l400 -290M488 850l155 -290M910 850L780 560M1300 850L881 560"
        stroke="#785e52"
        opacity=".4"
        strokeWidth="4"
      />
    </g>
  );
}

export function EquipmentHall({
  width,
  height,
  accent,
}: {
  width: number;
  height: number;
  accent: string;
}) {
  return (
    <g data-cinematic-backdrop="equipment-hall-v1" opacity=".64">
      {[-0.18, 0.03, 0.24, 0.68, 0.89, 1.1].map((p, i) => (
        <g
          key={p}
          transform={`translate(${p * width} ${height * 0.13 + (i % 2) * 18})`}
        >
          <rect
            width={width * 0.18}
            height={height * 0.5}
            rx="10"
            fill="#122636"
            stroke="#375569"
            strokeWidth="4"
          />
          {Array.from({ length: 8 }, (_, n) => (
            <g key={n}>
              <rect
                x="10"
                y={14 + n * height * 0.056}
                width={width * 0.18 - 20}
                height={height * 0.044}
                rx="4"
                fill="#243f50"
                stroke="#517083"
                strokeWidth="1.5"
              />
              <circle
                cx="23"
                cy={23 + n * height * 0.056}
                r="3"
                fill={accent}
              />
              <path
                d={`M37 ${23 + n * height * 0.056}h${width * 0.09}`}
                stroke={accent}
                strokeWidth="2"
                opacity=".36"
              />
            </g>
          ))}
        </g>
      ))}
      {[-2, -1, 0, 1, 2, 3].map((i) => (
        <path
          key={i}
          d={`M${width * 0.5 + i * width * 0.08} ${height * 0.52}L${width * 0.5 + i * width * 0.4} ${height * 1.1}`}
          stroke={accent}
          strokeWidth="2"
          opacity=".19"
        />
      ))}
    </g>
  );
}
