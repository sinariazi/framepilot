import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { CalculateMetadataFunction } from "remotion";

type Cue = {
  startFrame: number;
  endFrame: number;
  caption: string;
  speechStartSample: number;
  speechEndSample: number;
};
export type SceneProps = { frames: number; fps: number; cues: Cue[]; frameOffset?: number };

const ink = "#263B3A";
const paper = "#F6ECDD";
const moss = "#517969";
const clay = "#C46B50";
const amber = "#E7B76B";
const blue = "#567487";
const shadow = "#DBCCB8";
const white = "#FFFAF1";
const font = "DejaVu Sans, Arial, sans-serif";
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const ramp = (t: number, a: number, b: number) => ease((t - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function Word({
  x,
  y,
  children,
  size = 38,
  fill = ink,
  anchor = "start",
  weight = 600,
}: {
  x: number;
  y: number;
  children: React.ReactNode;
  size?: number;
  fill?: string;
  anchor?: "start" | "middle" | "end";
  weight?: number;
}) {
  return (
    <text
      x={x}
      y={y}
      fontFamily={font}
      fontSize={size}
      fontWeight={weight}
      fill={fill}
      textAnchor={anchor}
    >
      {children}
    </text>
  );
}

function Person({
  x,
  y,
  scale = 1,
  mood = 0,
  reach = 0,
  seated = true,
  look = 0,
  opacity = 1,
}: {
  x: number;
  y: number;
  scale?: number;
  mood?: number;
  reach?: number;
  seated?: boolean;
  look?: number;
  opacity?: number;
}) {
  const h = 88 * reach;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} opacity={opacity}>
      <ellipse
        cx="0"
        cy={seated ? 367 : 450}
        rx="128"
        ry="17"
        fill={ink}
        opacity=".10"
      />
      {seated ? (
        <>
          <path
            d="M-112 114 Q-179 133 -169 237 L-149 328 M-125 222 H76 M-128 234 L-147 359 M55 234 L87 359"
            stroke={blue}
            strokeWidth="19"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d="M-53 169 Q-65 225 31 254 L103 256 L123 342 M-13 185 Q-18 228 81 233 L141 232 L164 331"
            stroke={ink}
            strokeWidth="54"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M102 351 H152 M146 340 H195"
            stroke={clay}
            strokeWidth="25"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <path
            d="M-47 168 L-54 303 L-76 424 M41 168 L62 303 L72 424"
            stroke={ink}
            strokeWidth="54"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d="M-92 434 H-36 M54 434 H113"
            stroke={clay}
            strokeWidth="29"
            strokeLinecap="round"
          />
        </>
      )}
      <g transform={`rotate(${-6 * mood} 0 90)`}>
        <path
          d="M-63 2 Q-104 10 -110 84 L-78 187 Q-14 208 75 182 L91 52 Q86 5 53 -3Z"
          fill={moss}
          stroke={ink}
          strokeWidth="4"
        />
        <path
          d="M-40 7 Q0 37 40 7"
          fill="none"
          stroke="#B1C6A7"
          strokeWidth="11"
          strokeLinecap="round"
        />
        <path
          d="M-75 38 Q-99 94 -68 140 L-27 155"
          fill="none"
          stroke="#416457"
          strokeWidth="34"
          strokeLinecap="round"
        />
        <path
          d={`M63 40 Q96 64 106 ${115 - h * 0.18} L${155 + h} ${151 - h * 0.6}`}
          stroke={moss}
          strokeWidth="36"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <ellipse cx={155 + h} cy={151 - h * 0.6} rx="24" ry="15" fill={clay} />
        <rect x="-20" y="-35" width="40" height="51" rx="15" fill={clay} />
        <g transform={`rotate(${look * 9 + mood * 5} 0 -81)`}>
          <ellipse
            cx="-3"
            cy="-93"
            rx="66"
            ry="80"
            fill={clay}
            stroke={ink}
            strokeWidth="4"
          />
          <ellipse cx="-61" cy="-85" rx="15" ry="21" fill={clay} />
          <path
            d="M-66 -85 Q-92 -171 -18 -184 Q64 -195 77 -124 Q39 -113 11 -144 Q-12 -103 -66 -85Z"
            fill={ink}
          />
          <path
            d="M-40 -95 l18 -3 M15 -99 l19 3"
            stroke={ink}
            strokeWidth="5"
            strokeLinecap="round"
            transform={`rotate(${-mood * 7} 0 -95)`}
          />
          <ellipse
            cx={-29 + look * 4}
            cy="-84"
            rx="4.5"
            ry={5 - 1.6 * Math.max(0, -mood)}
            fill={ink}
          />
          <ellipse
            cx={25 + look * 4}
            cy="-84"
            rx="4.5"
            ry={5 - 1.6 * Math.max(0, -mood)}
            fill={ink}
          />
          <path
            d="M1 -83 L7 -64 L-2 -63"
            stroke="#9D4A3A"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d={`M-18 -47 Q2 ${-47 - 19 * mood} 21 -47`}
            stroke={ink}
            strokeWidth="5"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d="M-44 -58 h12 M34 -58 h9"
            stroke="#E8A48A"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </g>
      </g>
    </g>
  );
}

function Page({
  x,
  y,
  w = 250,
  h = 320,
  lines = 0,
  rotation = 0,
  opacity = 1,
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  lines?: number;
  rotation?: number;
  opacity?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotation})`} opacity={opacity}>
      <rect
        x="12"
        y="13"
        width={w}
        height={h}
        rx="9"
        fill={ink}
        opacity=".10"
      />
      <path
        d={`M0 0 H${w - 48} L${w} 48 V${h} H0Z`}
        fill={white}
        stroke={ink}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path
        d={`M${w - 48} 0 V48 H${w}`}
        fill={shadow}
        stroke={ink}
        strokeWidth="3"
      />
      <path
        d={`M28 52 H${w * 0.62}`}
        stroke={moss}
        strokeWidth="10"
        strokeLinecap="round"
      />
      {[0, 1, 2, 3, 4].map((i) => (
        <line
          key={i}
          x1={28}
          x2={w - 28}
          y1={100 + (i * (h - 114)) / 5}
          y2={100 + (i * (h - 114)) / 5}
          stroke={shadow}
          strokeWidth="3"
        />
      ))}
      <path
        d={`M29 100 H${29 + (w - 60) * clamp(lines)}`}
        stroke={ink}
        strokeWidth="7"
        strokeLinecap="round"
      />
    </g>
  );
}

function Phone({
  x,
  y,
  scale = 1,
  light = 1,
  down = false,
  scroll = 0,
  awake = 1,
}: {
  x: number;
  y: number;
  scale?: number;
  light?: number;
  down?: boolean;
  scroll?: number;
  awake?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <ellipse cx="50" cy="210" rx="66" ry="14" fill={ink} opacity=".15" />
      <rect width="100" height="195" rx="18" fill={ink} />
      <rect
        x="8"
        y="10"
        width="84"
        height="175"
        rx="12"
        fill={down ? blue : awake > 0 ? white : "#415856"}
      />
      {down ? (
        <circle cx="23" cy="27" r="8" fill={ink} />
      ) : (
        <g opacity={awake}>
          <rect
            x="15"
            y="21"
            width="70"
            height="29"
            rx="6"
            fill={amber}
            opacity={light}
          />
          {[0, 1, 2].map((i) => (
            <g
              key={i}
              transform={`translate(15 ${58 + i * 38 - (scroll % 1) * 14})`}
            >
              <rect
                width="70"
                height="29"
                rx="5"
                fill={i % 2 ? "#D5E4D9" : "#E8D8C0"}
              />
              <circle cx="12" cy="14" r="7" fill={i % 2 ? moss : clay} />
              <path
                d="M24 10 H60 M24 18 H48"
                stroke={ink}
                strokeWidth="3"
                opacity=".55"
              />
            </g>
          ))}
        </g>
      )}
    </g>
  );
}

function Clock({
  x,
  y,
  r = 90,
  minute = 0,
  dark = false,
}: {
  x: number;
  y: number;
  r?: number;
  minute?: number;
  dark?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill={dark ? blue : white} stroke={ink} strokeWidth="5" />
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
        <line
          key={i}
          y1={-r + 12}
          y2={-r + 25}
          stroke={dark ? white : ink}
          strokeWidth="4"
          transform={`rotate(${i * 30})`}
        />
      ))}
      <path
        d={`M0 0 V${-r * 0.43}`}
        stroke={dark ? white : ink}
        strokeWidth="8"
        strokeLinecap="round"
        transform="rotate(120)"
      />
      <path
        d={`M0 0 V${-r * 0.7}`}
        stroke={clay}
        strokeWidth="6"
        strokeLinecap="round"
        transform={`rotate(${minute})`}
      />
      <circle r="7" fill={ink} />
    </g>
  );
}

function Thread({
  x,
  y,
  scale = 1,
  knot = true,
  opacity = 1,
}: {
  x: number;
  y: number;
  scale?: number;
  knot?: boolean;
  opacity?: number;
}) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${scale})`}
      d={
        knot
          ? "M-205 34 C-112 31 -125 -85 -33 -73 C88 -62 70 89 -20 65 C-91 46 -88 -44 8 -33 C124 -20 110 86 205 38"
          : "M-205 34 C-119 34 -87 -25 -19 -25 S92 54 205 38"
      }
      stroke={clay}
      strokeWidth="13"
      strokeLinecap="round"
      fill="none"
      opacity={opacity}
    />
  );
}

function Cup({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cy="95" rx="86" ry="13" fill={ink} opacity=".12" />
      <path
        d="M59 22 Q108 11 107 49 Q104 83 63 77"
        stroke={clay}
        strokeWidth="14"
        fill="none"
      />
      <path d="M-63 0 H63 L48 82 Q0 103 -48 82Z" fill={clay} />
      <ellipse rx="63" ry="15" fill="#834C3A" />
      <path
        d="M-18 -23 Q-36 -53 -13 -75 M18 -23 Q39 -57 17 -83"
        stroke={shadow}
        strokeWidth="7"
        strokeLinecap="round"
        fill="none"
      />
    </g>
  );
}

// A deliberately different camera distance, not an autonomous slide of the phone.
function ScrollingInsert({ p }: { p: number }) {
  const swipe = ramp(p, 0.77, 0.94);
  const offset = 112 * swipe;
  return (
    <>
      <rect y="138" width="1920" height="754" fill="#D6C1A3" />
      <Page x={1270} y={255} w={380} h={435} rotation={5} />
      <Word x={1450} y={795} anchor="middle" size={40}>Still unfinished</Word>
      <path d="M0 755 Q220 624 408 532 L755 492 Q829 477 861 537 L882 721 Q830 799 721 795 L414 876 H0Z" fill={moss} stroke={ink} strokeWidth="6" />
      <path d="M646 553 Q742 448 838 469 L897 522 L883 740 Q798 794 739 724 L677 667Z" fill={clay} stroke={ink} strokeWidth="5" />
      <g transform="translate(800 205)">
        <rect width="322" height="580" rx="43" fill={ink} />
        <rect x="17" y="21" width="288" height="538" rx="29" fill={white} />
        <defs>
          <clipPath id="opening-feed-clip"><rect x="29" y="86" width="264" height="430" rx="14" /></clipPath>
        </defs>
        <Word x={161} y={66} size={29} anchor="middle">Feed</Word>
        <g clipPath="url(#opening-feed-clip)">
          {[0, 1, 2, 3, 4].map((n) => (
            <g key={n} transform={`translate(31 ${91 + n * 126 - offset})`}>
              <rect width="260" height="112" rx="14" fill={n % 2 ? "#D5E4D9" : "#E8D8C0"} />
              <circle cx="45" cy="40" r="22" fill={n % 2 ? moss : clay} />
              <path d="M81 31 H229 M81 49 H191 M22 82 H230" stroke={ink} strokeWidth="7" strokeLinecap="round" opacity=".55" />
            </g>
          ))}
        </g>
        <path d="M117 541 H205" stroke={ink} strokeWidth="7" strokeLinecap="round" />
      </g>
      <g transform={`translate(0 ${-100 * swipe})`}>
        <path d="M690 665 Q739 607 791 601 L849 578 Q872 568 882 586 Q894 608 868 623 L808 654 Q775 699 735 711Z" fill={clay} stroke={ink} strokeWidth="5" strokeLinejoin="round" />
        <path d="M852 584 Q867 580 873 591" stroke="#E8A48A" strokeWidth="7" strokeLinecap="round" fill="none" />
      </g>
      <Clock x={320} y={313} r={86} minute={60} />
      <Word x={320} y={436} anchor="middle" size={36}>Ten minutes later</Word>
    </>
  );
}

function Room({
  morning = false,
  p = 0,
  returning = false,
}: {
  morning?: boolean;
  p?: number;
  returning?: boolean;
}) {
  const arrival = returning ? 1 : ramp(p, 0, 0.18);
  const notice = ramp(p, 0.23, 0.46);
  const touch = ramp(p, 0.49, 0.71);
  if (!returning && p >= 0.72) return <ScrollingInsert p={p} />;
  return (
    <>
      <path d="M0 700 H1920 V895 H0Z" fill="#E4D5BE" />
      <rect
        x="1160"
        y="160"
        width="560"
        height="410"
        rx="12"
        fill={morning ? "#F7D89B" : "#C7D6D5"}
        stroke={ink}
        strokeWidth="10"
      />
      <circle
        cx={morning ? 1280 : 1550}
        cy={morning ? 270 : 420}
        r="61"
        fill={amber}
      />
      <path
        d="M1160 465 Q1320 309 1430 435 Q1560 326 1720 442 V570 H1160Z"
        fill={morning ? "#C3B791" : "#95AAA4"}
      />
      <path d="M1440 160 V570 M1160 365 H1720" stroke={ink} strokeWidth="8" />
      <path
        d="M1095 152 H1780"
        stroke={ink}
        strokeWidth="12"
        strokeLinecap="round"
      />
      <path d="M1180 162 V571 H1110 V162Z" fill={clay} opacity=".22" />
      <Clock x={320} y={290} r={83} minute={returning ? 45 : 60 * ramp(p, 0.5, 0.71)} />
      <g transform={`translate(${-55 * (1 - arrival)} ${-30 * (1 - arrival)})`}>
        <Person
          x={650}
          y={460}
          scale={1.12}
          mood={returning ? -0.65 : 0.22 * notice - 0.5 * touch}
          reach={returning ? 0.92 : 0.9 * touch}
          look={returning ? 0 : -0.25 + 1.25 * notice}
        />
      </g>
      <path
        d="M760 613 H1710 L1810 668 H690Z"
        fill="#C5A47D"
        stroke={ink}
        strokeWidth="5"
      />
      <path d="M690 668 H1810 V706 H690Z" fill="#937252" />
      <path
        d="M760 706 V868 M1740 706 V868"
        stroke={ink}
        strokeWidth="24"
        strokeLinecap="round"
      />
      <Page
        x={returning ? 976 : 1070}
        y={455}
        w={293}
        h={214}
        lines={returning ? ramp(p, 0.12, 0.65) : 0}
        rotation={-5}
      />
      <Phone
        x={returning ? 1490 : 897}
        y={returning ? 569 : 514}
        scale={returning ? 0.48 : 0.73}
        down={returning}
        scroll={returning ? 0 : 2 * touch}
        awake={returning ? 1 : notice}
      />
      {!returning && (
        <g opacity={Math.sin(Math.PI * ramp(p, 0.22, 0.48))}>
          <path
            d="M977 497 l26 -34 M996 527 l38 -9 M945 493 l4 -37"
            stroke={amber}
            strokeWidth="12"
            strokeLinecap="round"
          />
        </g>
      )}
      <Cup x={1660} y={554} />
      {returning && <Thread x={1150} y={764} scale={0.65} knot={false} />}
    </>
  );
}

function Discomfort({ p }: { p: number }) {
  return (
    <>
      <circle cx="1290" cy="488" r="390" fill="#ECD9C6" />
      <g
        transform={`translate(${lerp(1350, 1240, p)} 235) rotate(${lerp(7, -3, p)})`}
      >
        <Page x={-190} y={0} w={380} h={500} />
        <Word x={0} y={423} anchor="middle" size={80} fill={clay}>
          ?
        </Word>
      </g>
      <Person
        x={510}
        y={430}
        scale={1.0}
        mood={ramp(p, 0.05, 0.7)}
        reach={0.12}
        look={1}
        seated={false}
      />
      <Thread x={899} y={545} scale={1.08} opacity={ramp(p, 0.28, 0.8)} />
      <Word x={1260} y={835} anchor="middle" size={36} fill={ink}>
        An uncomfortable beginning
      </Word>
    </>
  );
}

function Relief({ p }: { p: number }) {
  return (
    <>
      <path d="M0 0 H1920 V895 H0Z" fill="#E6D8C7" />
      <circle cx="772" cy="476" r={375 + 40 * ramp(p, 0, 0.6)} fill="#F3D28E" />
      <circle cx="772" cy="476" r={310 + 25 * ramp(p, 0, 0.6)} fill="#F8E1A9" />
      <Person
        x={590}
        y={450}
        scale={1.05}
        mood={-ramp(p, 0.1, 0.6)}
        reach={0.65}
        look={1}
      />
      <Phone x={820} y={410} scale={1.25} scroll={p * 8} />
      <g opacity={lerp(0.75, 0.95, ramp(p, 0.45, 0.95))}>
        <Page x={1370} y={340} w={280} h={355} rotation={8} />
        <Word x={1520} y={780} anchor="middle" size={39}>
          Still unfinished
        </Word>
      </g>
      <Word x={735} y={850} anchor="middle" size={43} fill="#77522D">
        A moment of relief
      </Word>
    </>
  );
}

function Future({ p }: { p: number }) {
  const move = ramp(p, 0.12, 0.72);
  return (
    <>
      <path d="M0 0 H955 V895 H0Z" fill="#F4E8D4" />
      <path d="M965 0 H1920 V895 H965Z" fill="#CEDBD8" />
      <Word x={440} y={235} anchor="middle" size={54}>
        Today
      </Word>
      <Word x={1480} y={235} anchor="middle" size={54}>
        Tomorrow
      </Word>
      <path
        d="M160 706 Q960 470 1760 706"
        stroke={blue}
        strokeWidth="23"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M160 737 Q960 501 1760 737"
        stroke={ink}
        strokeWidth="5"
        fill="none"
        opacity=".4"
      />
      <Person
        x={390}
        y={482}
        scale={0.9}
        mood={-0.45}
        reach={0.5}
        seated={false}
      />
      <Person
        x={1470}
        y={482}
        scale={0.9}
        mood={0.3 + 0.7 * ramp(p, 0.35, 0.85)}
        reach={0.2}
        seated={false}
        look={-1}
      />
      <Clock x={1735} y={350} r={64} minute={lerp(15, 100, p)} dark />
      <Page
        x={lerp(560, 1190, move)}
        y={lerp(430, 440, move) - 150 * Math.sin(Math.PI * move)}
        w={186}
        h={235}
        rotation={lerp(-8, 8, move)}
      />
      <g opacity={ramp(p, 0.58, 0.9)}>
        <Page x={1220} y={650} w={140} h={174} rotation={-12} />
        <Page x={1295} y={680} w={140} h={174} rotation={8} />
        <Word x={1480} y={290} size={32} anchor="middle">
          Less time, same work
        </Word>
      </g>
      <path
        d="M750 331 H1157 M1130 307 L1157 331 L1130 355"
        stroke={clay}
        strokeWidth="9"
        strokeLinecap="round"
        fill="none"
      />
    </>
  );
}

function Loop({ p }: { p: number }) {
  const positions = [
    [960, 303],
    [1430, 510],
    [960, 730],
    [490, 510],
  ];
  const labels = ["Discomfort", "Delay", "Relief", "Renewed pressure"];
  const active = Math.min(3, Math.floor(p * 4));
  return (
    <>
      <ellipse
        cx="960"
        cy="510"
        rx="470"
        ry="220"
        fill="none"
        stroke="#DBCCB8"
        strokeWidth="15"
        strokeDasharray="9 17"
      />
      <path
        d="M960 303 C1220 303 1430 361 1430 510 C1430 659 1220 730 960 730 C700 730 490 659 490 510 C490 361 700 303 960 303"
        pathLength="1"
        stroke={clay}
        strokeWidth="11"
        strokeLinecap="round"
        strokeDasharray={`${Math.max(0.025, p)} 1`}
        fill="none"
      />
      <Person
        x={960}
        y={477}
        scale={0.32}
        mood={0.55}
        reach={0.05}
        seated={false}
      />
      {positions.map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <circle
            r="106"
            fill={i === active ? "#EBD0A3" : white}
            stroke={i === active ? clay : shadow}
            strokeWidth="5"
          />
          {i === 0 && <Thread x={0} y={-13} scale={0.37} />}
          {i === 1 && (
            <g>
              <Page x={-45} y={-68} w={91} h={120} />
              <path
                d="M-66 63 L66 -63"
                stroke={clay}
                strokeWidth="8"
                strokeLinecap="round"
              />
            </g>
          )}
          {i === 2 && <Phone x={-36} y={-72} scale={0.72} />}
          {i === 3 && <Clock x={0} y={0} r={72} minute={270} dark />}
          <Word
            x={0}
            y={i === 2 ? 132 : -130}
            anchor="middle"
            size={36}
            fill={i === active ? clay : ink}
          >
            {labels[i]}
          </Word>
        </g>
      ))}
    </>
  );
}

function Small({ p }: { p: number }) {
  const writing = ramp(p, 0.55, 0.95);
  return (
    <>
      <path d="M0 0 H1920 V895 H0Z" fill="#D6C1A3" />
      <g
        opacity={1 - ramp(p, 0, 0.5)}
        transform={`translate(${-220 * ramp(p, 0, 0.5)} 0)`}
      >
        <Page x={190} y={248} w={410} h={510} rotation={-10} />
        <Page x={270} y={213} w={410} h={510} rotation={-5} />
        <Page x={350} y={175} w={410} h={510} />
        <Word x={525} y={770} anchor="middle" size={38}>
          Finish everything?
        </Word>
      </g>
      <g transform={`translate(${lerp(930, 640, ramp(p, 0.1, 0.53))} 155)`}>
        <rect
          x="0"
          y="0"
          width="760"
          height="630"
          rx="15"
          fill={white}
          stroke={ink}
          strokeWidth="6"
        />
        <Word x={65} y={100} size={44}>
          Draft
        </Word>
        <path d="M65 132 H695" stroke={shadow} strokeWidth="4" />
        <rect x="52" y="220" width="654" height="100" rx="12" fill="#E5EDE1" />
        <path
          d="M65 290 H695 M65 390 H695 M65 490 H695"
          stroke={shadow}
          strokeWidth="4"
        />
        <path
          d="M70 282 Q102 250 134 281 T198 279 T262 281 T326 279 T390 281 T454 279 T518 281"
          pathLength="1"
          stroke={moss}
          strokeWidth="9"
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${writing} 1`}
        />
        <g
          transform={`translate(${70 + 448 * writing} ${280 + 5 * Math.sin(writing * 20)}) rotate(-39)`}
        >
          <path d="M0 0 L12 -31 L-12 -31Z" fill={ink} />
          <rect
            x="-13"
            y="-241"
            width="26"
            height="213"
            rx="8"
            fill={amber}
            stroke={ink}
            strokeWidth="3"
          />
          <rect x="-13" y="-252" width="26" height="25" rx="5" fill={clay} />
          <path
            d="M12 -86 Q75 -122 103 -84 L108 3 Q81 43 50 2 L20 -30"
            fill={clay}
            stroke={ink}
            strokeWidth="4"
          />
        </g>
        <Word x={380} y={590} anchor="middle" size={39} fill={moss}>
          One rough sentence
        </Word>
      </g>
    </>
  );
}

function Plan({ p }: { p: number }) {
  const move = ramp(p, 0.18, 0.67);
  return (
    <>
      <path d="M0 0 H1920 V895 H0Z" fill="#F3E6CB" />
      <circle cx="434" cy="432" r="230" fill="#F4D398" />
      <Clock x={385} y={400} r={100} minute={15} />
      <Cup x={555} y={506} />
      <Word x={450} y={745} size={47} anchor="middle">
        After breakfast
      </Word>
      <path
        d="M730 435 H1175 M1141 407 L1175 435 L1141 463"
        stroke={shadow}
        strokeWidth="15"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M730 435 H1175"
        pathLength="1"
        stroke={moss}
        strokeWidth="15"
        strokeLinecap="round"
        strokeDasharray={`${move} 1`}
      />
      <circle cx={lerp(730, 1175, move)} cy="435" r="19" fill={moss} />
      <Word x={953} y={382} anchor="middle" size={38} fill={moss}>
        Then
      </Word>
      <Person
        x={1275}
        y={435}
        scale={0.85}
        mood={-0.5}
        reach={0.85 * move}
        look={1}
      />
      <Page
        x={1490}
        y={442}
        w={200}
        h={265}
        lines={ramp(p, 0.66, 1)}
        rotation={-5}
      />
      <Word x={1465} y={850} size={46} anchor="middle">
        Write one sentence
      </Word>
    </>
  );
}

const wrap = (text: string) => {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && (line + " " + word).length > 62) {
      lines.push(line);
      line = word;
    } else line += (line ? " " : "") + word;
  }
  if (line) lines.push(line);
  return lines;
};
const titles = [
  "The unfinished report",
  "The weight of starting",
  "Relief now",
  "The cost moves forward",
  "The avoidance loop",
  "Make starting smaller",
  "Link cue to action",
  "Return without judgment",
];

export const Scene: React.FC<SceneProps> = ({ frames, cues, frameOffset = 0 }) => {
  const frame = useCurrentFrame() + frameOffset;
  if (!cues || cues.length !== 16 || !frames)
    return <AbsoluteFill style={{ background: paper }} />;
  const i = cues.findIndex((c) => frame >= c.startFrame && frame < c.endFrame);
  if (i < 0) throw new Error("Unmapped measured frame");
  const s = Math.floor(i / 2);
  const a = cues[s * 2],
    b = cues[s * 2 + 1];
  // Each half follows a measured sentence, not estimated individual word timestamps.
  const cue = cues[i];
  const speechStart = cue.speechStartSample / 800;
  const speechEnd = cue.speechEndSample / 800;
  const p =
    ((i % 2) +
      clamp((frame - speechStart) / Math.max(1, speechEnd - speechStart))) /
    2;
  const local = (frame - a.startFrame) / (b.endFrame - a.startFrame);
  const scene =
    s === 0 ? (
      <Room p={p} />
    ) : s === 1 ? (
      <Discomfort p={p} />
    ) : s === 2 ? (
      <Relief p={p} />
    ) : s === 3 ? (
      <Future p={p} />
    ) : s === 4 ? (
      <Loop p={p} />
    ) : s === 5 ? (
      <Small p={p} />
    ) : s === 6 ? (
      <Plan p={p} />
    ) : (
      <Room morning returning p={p} />
    );
  const lines = wrap(cue.caption);
  return (
    <AbsoluteFill style={{ background: paper }}>
      <svg
        viewBox="0 0 1920 1080"
        width="1920"
        height="1080"
        style={{ fontFamily: font }}
        role="img"
      >
        <defs>
          <clipPath id="story-area">
            <rect x="0" y="138" width="1920" height="754" />
          </clipPath>
        </defs>
        <g clipPath="url(#story-area)">{scene}</g>
        <rect width="1920" height="138" fill={paper} />
        <path d="M104 137 H1816" stroke={shadow} strokeWidth="2" />
        <Word x={104} y={50} size={24} fill={moss}>
          THE PSYCHOLOGY OF AVOIDANCE
        </Word>
        <Word x={104} y={110} size={55}>
          {s === 0 ? "Why we procrastinate" : titles[s]}
        </Word>
        <Word x={1816} y={99} size={27} anchor="end" fill={blue}>
          {String(s + 1).padStart(2, "0")} / 08
        </Word>
        <rect x="0" y="892" width="1920" height="188" fill={ink} />
        {lines.map((line, n) => (
          <Word
            key={n}
            x={960}
            y={lines.length === 1 ? 992 : 960 + n * 48}
            size={40}
            fill={white}
            anchor="middle"
            weight={500}
          >
            {line}
          </Word>
        ))}
        <rect
          x="104"
          y="1051"
          width="1712"
          height="5"
          rx="2.5"
          fill="#536866"
        />
        <rect
          x="104"
          y="1051"
          width={1712 * clamp((s + local) / 8)}
          height="5"
          rx="2.5"
          fill={amber}
        />
      </svg>
    </AbsoluteFill>
  );
};

export const calculateMetadata: CalculateMetadataFunction<SceneProps> = async ({
  props,
}) => ({
  durationInFrames: props.frames || 300,
  fps: 30,
  width: 1920,
  height: 1080,
});
