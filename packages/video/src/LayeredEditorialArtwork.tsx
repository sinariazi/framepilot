import type { EditorialActivity } from "./editorial-rig-v1.ts";
import { useId } from "react";

const ink = "#51463d";
export function LayeredEnvironment({
  activity,
}: {
  activity: EditorialActivity;
}) {
  const id = useId();
  const garden = activity === "walking",
    kitchen = activity === "cooking",
    study = activity === "writing";
  return (
    <g data-layered-environment={activity}>
      <defs>
        <linearGradient id={`${id}-wall`} x2="0" y2="1">
          <stop stopColor={garden ? "#d9e7dc" : "#f5e8d1"} />
          <stop offset="1" stopColor={garden ? "#f1d8a5" : "#c8ad91"} />
        </linearGradient>
        <linearGradient id={`${id}-floor`} x2="0" y2="1">
          <stop stopColor="#b99b7c" />
          <stop offset="1" stopColor="#81674f" />
        </linearGradient>
        <linearGradient id={`${id}-glass`} x2="0" y2="1">
          <stop stopColor="#a5c5ce" />
          <stop offset="1" stopColor="#e5e3bf" />
        </linearGradient>
      </defs>
      <rect
        x={-1500}
        y={-1000}
        width={4000}
        height={3000}
        fill={`url(#${id}-wall)`}
        stroke="none"
      />
      {garden ? (
        <>
          <circle cx={775} cy={95} r={62} fill="#f2cb85" stroke="none" />
          {[0, 1, 2, 3].map((i) => (
            <path
              key={i}
              d={`M-1200 ${260 + i * 48}Q-100 ${90 + i * 65} 420 ${230 + i * 48}T2200 ${210 + i * 65}V1600H-1200Z`}
              fill={["#bacbc0", "#9db6a4", "#769b86", "#527d69"][i]}
              stroke="none"
            />
          ))}
          <path
            d="M-200 700Q310 400 650 335L735 335Q610 420 1400 700Z"
            fill="#d5b68c"
            stroke="none"
          />
          {Array.from({ length: 18 }, (_, i) => {
            const x = -100 + i * 72;
            const y = 380 + (i % 3) * 36;
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                <path
                  d="M0 15Q-12 -7 -19 -12M0 15Q10 -12 18 -15M0 15V-9"
                  stroke="#436c55"
                  strokeWidth={2}
                  fill="none"
                />
                <circle
                  cx={i % 2 ? 12 : -12}
                  cy={-12}
                  r={3}
                  fill="#e2b477"
                  stroke="none"
                />
              </g>
            );
          })}
          {[
            [-80, 280, 1.3],
            [145, 270, 0.8],
            [850, 260, 0.85],
            [1080, 300, 1.4],
          ].map(([x, y, s], i) => (
            <g key={i} transform={`translate(${x} ${y}) scale(${s})`}>
              <ellipse
                cy={105}
                rx={68}
                ry={13}
                fill="#405d4c"
                opacity={0.2}
                stroke="none"
              />
              <path d="M-9 100L-5 -80H8L12 100Z" fill="#79634e" />
              <path
                d="M0 0L-43 -52M0 -20L42 -70"
                stroke="#79634e"
                strokeWidth={9}
              />
              {[
                [-40, -85],
                [35, -90],
                [0, -135],
                [0, -55],
              ].map(([a, b], j) => (
                <ellipse
                  key={j}
                  cx={a}
                  cy={b}
                  rx={55}
                  ry={58}
                  fill={["#658d70", "#739b79", "#8cac81", "#577e65"][j]}
                  stroke="none"
                />
              ))}
            </g>
          ))}
        </>
      ) : (
        <>
          <path
            d="M-1500 350H2500V1600H-1500Z"
            fill={`url(#${id}-floor)`}
            stroke="none"
          />
          <path d="M-1500 345H2500" stroke="#8c725a" strokeWidth={12} />
          {Array.from({ length: 15 }, (_, i) => (
            <path
              key={i}
              d={`M${i * 100 - 200} 350L${i * 240 - 1300} 900`}
              stroke="#725d49"
              opacity={0.22}
              fill="none"
            />
          ))}
          {[390, 445, 530, 650].map((y) => (
            <path
              key={y}
              d={`M-1500 ${y}H2500`}
              stroke="#725d49"
              opacity={0.22}
            />
          ))}
          <rect
            x={665}
            y={38}
            width={280}
            height={245}
            rx={4}
            fill="#a68a70"
            stroke="none"
            opacity={0.3}
          />
          <rect
            x={650}
            y={25}
            width={280}
            height={245}
            fill={`url(#${id}-glass)`}
            stroke="#8b7058"
            strokeWidth={10}
          />
          <path
            d="M655 210L710 165 765 215 835 145 925 205V265H655Z"
            fill="#9aaf96"
            stroke="none"
          />
          <path d="M790 25V270M650 145H930" stroke="#8b7058" strokeWidth={8} />
          <path d="M640 15H940" stroke="#6e5948" strokeWidth={6} />
          <path
            d="M642 20Q675 130 646 270H612V20ZM938 20Q905 130 934 270H968V20Z"
            fill="#c68c73"
            stroke="#9b6b58"
          />
          <path
            d="M650 270L930 270 1130 480 760 480Z"
            fill="#fff1c8"
            opacity={0.17}
            stroke="none"
          />
          {kitchen ? (
            <>
              <rect
                x={25}
                y={185}
                width={320}
                height={160}
                rx={3}
                fill="#82958a"
              />
              <rect
                x={15}
                y={177}
                width={340}
                height={16}
                rx={4}
                fill="#e3d2b7"
              />
              {[35, 140, 245].map((x) => (
                <g key={x}>
                  <rect
                    x={x}
                    y={200}
                    width={95}
                    height={135}
                    rx={3}
                    fill="#9aada0"
                    stroke="#62776a"
                  />
                  <path d={`M${x + 65} 217h18`} strokeWidth={4} />
                </g>
              ))}
              <rect x={45} y={55} width={280} height={95} fill="#e7d8be" />
              {[50, 143, 236].map((x) => (
                <g key={x}>
                  <rect x={x} y={60} width={85} height={85} fill="#f2e5ce" />
                  <path d={`M${x + 58} 125h15`} strokeWidth={4} />
                </g>
              ))}
              <path d="M40 162H330" stroke="#bca58b" strokeWidth={3} />
              <path
                d="M72 175V155Q72 139 90 139Q105 139 105 153"
                fill="none"
                stroke="#667b79"
                strokeWidth={5}
              />
              <ellipse cx={110} cy={176} rx={40} ry={7} fill="#71817d" />
            </>
          ) : (
            <>
              <rect
                x={45}
                y={65}
                width={245}
                height={275}
                rx={3}
                fill="#8e7158"
              />
              <rect x={55} y={75} width={225} height={245} fill="#c3a484" />
              {[145, 225, 305].map((y) => (
                <path
                  key={y}
                  d={`M50 ${y}H285`}
                  stroke="#785e49"
                  strokeWidth={9}
                />
              ))}
              {Array.from({ length: 18 }, (_, i) => {
                const x = 65 + (i % 6) * 34,
                  y = 91 + Math.floor(i / 6) * 80,
                  h = 36 + (i % 3) * 7;
                return (
                  <g key={i}>
                    <rect
                      x={x}
                      y={y + 50 - h}
                      width={23}
                      height={h}
                      rx={2}
                      fill={["#718b82", "#ac735f", "#d1ab70", "#9a9e85"][i % 4]}
                    />
                    <path
                      d={`M${x + 4} ${y + 53 - h}v${h - 7}`}
                      stroke="#f2e4cc"
                      opacity={0.5}
                    />
                  </g>
                );
              })}
              <rect x={310} y={55} width={130} height={100} fill="#9a7a60" />
              <rect x={318} y={63} width={114} height={84} fill="#f4e7cd" />
              <path
                d="M328 135L360 95 382 120 416 85V135Z"
                fill="#9aaf96"
                stroke="none"
              />
              {study && (
                <>
                  <path
                    d="M310 335V230H355"
                    stroke="#6c5948"
                    strokeWidth={6}
                    fill="none"
                  />
                  <path d="M330 230L350 195H390L410 230Z" fill="#d6ad70" />
                </>
              )}
            </>
          )}
          <ellipse
            cx={875}
            cy={391}
            rx={58}
            ry={12}
            fill="#5b4b3b"
            opacity={0.18}
            stroke="none"
          />
          <path
            d="M875 345V260M875 305Q810 240 817 290Q840 320 875 305M875 285Q935 220 945 263Q925 300 875 285"
            fill="#739176"
            stroke="#52765d"
            strokeWidth={3}
          />
          <path d="M840 340H910L900 390H850Z" fill="#b8755d" />
          <path d="M840 350H910" stroke="#e1a58a" strokeWidth={5} />
        </>
      )}
    </g>
  );
}
export function CharacterDetail({ shirt }: { shirt: string }) {
  return (
    <g stroke={ink} strokeWidth={1.5} fill="none" opacity={0.75}>
      <path d="M-22 -246L0 -222 22 -246M0 -222V-130M-48 -190Q-38 -175 -40 -155M48 -190Q38 -175 40 -155" />
      <path d="M16 -201H40V-178Q28 -170 16 -178Z" fill={shirt} />
      {[-209, -184, -159].map((y) => (
        <circle key={y} cy={y} r={2.5} fill="#eadbc4" />
      ))}
    </g>
  );
}
export function LayeredInsert({
  shot,
  cut,
  frame,
  fps,
  x,
  y,
  width,
  height,
}: {
  shot: string;
  cut: boolean;
  frame: number;
  fps: number;
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  const t = frame / fps;
  const id = useId();
  return (
    <g
      data-layered-insert={shot}
      transform={`translate(${x} ${y}) scale(${Math.min(width / 800, height / 450)})`}
    >
      <defs>
        <linearGradient id={`${id}-desk`} x2="1" y2="1">
          <stop stopColor="#d9c09e" />
          <stop offset="1" stopColor="#a8886b" />
        </linearGradient>
      </defs>
      <rect
        x={-2000}
        y={-2000}
        width={4000}
        height={4000}
        fill={`url(#${id}-desk)`}
        stroke="none"
      />
      {Array.from({ length: 10 }, (_, i) => (
        <path
          key={i}
          d={`M-1000 ${i * 70 - 350}Q0 ${i * 70 - 380} 1000 ${i * 70 - 350}`}
          stroke="#886e55"
          opacity={0.12}
          fill="none"
        />
      ))}
      {shot === "phone" || shot === "kitchen" ? (
        <g transform="rotate(-10)">
          <rect
            x={-104}
            y={-182}
            width={208}
            height={390}
            rx={28}
            fill="#5d4d40"
            opacity={0.24}
            stroke="none"
          />
          <rect
            x={-105}
            y={-195}
            width={210}
            height={390}
            rx={28}
            fill="#34434a"
          />
          <rect
            x={-94}
            y={-181}
            width={188}
            height={359}
            rx={19}
            fill="#f8f2e6"
          />
          <path d="M-30 -170H30" stroke="#34434a" strokeWidth={8} />
          <rect
            x={-83}
            y={-144}
            width={166}
            height={45}
            rx={5}
            fill="#d4e0d4"
          />
          <circle cx={-60} cy={-122} r={13} fill="#78968a" />
          <path d="M-38 -126H55M-38 -115H15" stroke="#7b8d82" strokeWidth={4} />
          <path d="M-40 -76H75V-15H-40L-50 -5V-76Z" fill="#85aa98" />
          <path
            d="M-27 -60H60M-27 -45H50M-27 -30H20"
            stroke="#f6f1e4"
            strokeWidth={5}
          />
          <circle cy={60} r={35} fill="none" stroke="#ac8c70" strokeWidth={4} />
          <path
            d={`M0 60L${Math.sin(t) * 23} ${60 - Math.cos(t) * 23}`}
            strokeWidth={4}
          />
          <rect
            x={-78}
            y={130}
            width={156}
            height={30}
            rx={15}
            fill="#e3d9c8"
          />
          <circle cx={62} cy={145} r={9} fill="#85aa98" />
        </g>
      ) : shot === "writing" ? (
        <>
          <path
            d="M-315 -145L0 -120 315 -145 330 155 0 185 -330 155Z"
            fill="#6c5745"
            opacity={0.25}
            stroke="none"
          />
          <path
            d="M-300 -155L0 -130 300 -155 320 150 0 180 -320 150Z"
            fill="#a66d58"
          />
          <path
            d="M-288 -148Q-140 -155 0 -120Q140 -155 288 -148L300 140Q150 130 0 166Q-150 130 -300 140Z"
            fill="#fff5de"
          />
          <path d="M0 -120V166" stroke="#b49a7b" strokeWidth={4} />
          {Array.from({ length: 9 }, (_, i) => (
            <path
              key={i}
              d={`M-265 ${-105 + i * 26}H-25M25 ${-105 + i * 26}H265`}
              stroke="#b9aa91"
              opacity={0.6}
            />
          ))}
          {Array.from({ length: Math.min(9, Math.floor(t * 2)) }, (_, i) => (
            <g key={i}>
              <path
                d={`M-250 ${-100 + i * 26}q18 -10 36 0t36 0t36 0t36 0`}
                stroke="#a36553"
                strokeWidth={3}
                fill="none"
              />
              <circle cx={-265} cy={-100 + i * 26} r={3} fill="#a36553" />
            </g>
          ))}
          <path d="M240 115L315 -90 325 -86 250 120 237 130Z" fill="#557a70" />
        </>
      ) : (
        <>
          <circle r={93} fill="#c8d6c1" stroke="#789681" strokeWidth={3} />
          <path
            d="M-45 0Q-85 -45 -35 -68Q-5 -100 20 -65Q80 -65 45 -5Q80 45 20 65Q-10 95 -45 48Q-85 30 -45 0Z"
            fill="#9eb79f"
          />
          <path
            d="M0 -65V65M-35 -45Q-5 -20 -35 5M35 -45Q5 -20 35 5M-35 20Q-5 35 -30 55M35 20Q5 35 30 55"
            stroke="#668773"
            strokeWidth={4}
            fill="none"
          />
          {[-1, 1].map((side) => (
            <g key={side}>
              <path
                d={`M${side * 100} 0Q${side * 170} -130 ${side * 270} -80Q${side * 360} 0 ${side * 270} 80Q${side * 170} 130 ${side * 100} 0`}
                stroke="#a36553"
                strokeWidth={4}
                fill="none"
                strokeDasharray="8 5"
              />
              {[-1, 1].map((v) => (
                <g key={v} transform={`translate(${side * 245} ${v * 75})`}>
                  <rect
                    x={-40}
                    y={-24}
                    width={80}
                    height={48}
                    rx={8}
                    fill="#f8e9d1"
                  />
                  <path
                    d="M-25 -8H25M-25 5H12"
                    stroke="#a36553"
                    strokeWidth={3}
                  />
                </g>
              ))}
              <circle
                cx={side * (150 + 55 * Math.sin(t * 2))}
                cy={-55}
                r={9}
                fill="#a36553"
              />
            </g>
          ))}
        </>
      )}
      {cut && <circle cx={330} cy={-175} r={6} fill="#a36553" />}
    </g>
  );
}
