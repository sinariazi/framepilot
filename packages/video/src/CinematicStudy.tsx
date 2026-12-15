import { useId } from "react";
import type { WorldFrame } from "./CinematicEditorialStage.tsx";
import { ease, mix } from "./cinematic-motion.ts";
import { StudyScenery } from "./CinematicScenery.tsx";

type Frame = WorldFrame<"illustrated-study-v1" | "illustrated-study-v2">;
type Point = { x: number; y: number };
export type StudyCutaway = {
  focus: "desk" | "person" | "task" | "prop";
  highlight?: "task" | "prop";
  progress: number;
};
const rest = { x: 714, y: 460 };
const phoneRest = { x: 786, y: 460 };
const held = { x: 751, y: 352 };
const keyboard = { x: 575, y: 466 };
const move = (a: Point, b: Point, t: number): Point => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
});

export function studyPose(frame: Frame) {
  const { shot, previous, elapsed, progress } = frame;
  const action =
    shot.action === "notice-prop"
      ? "notice-phone"
      : shot.action === "use-prop"
        ? "use-phone"
        : shot.action;
  const t = progress(1.3);
  const lift = ease((t - 0.39) / 0.58);
  const touch = ease(t / 0.39);
  const setDown = ease(t / 0.62);
  const tap =
    Math.sin(elapsed * 16) *
    ease(t) *
    (frame.world === "illustrated-study-v2" && frame.task === "book" ? 0 : 1);
  const right =
    action === "pick-up"
      ? move(move(rest, phoneRest, touch), held, lift)
      : action === "use-phone"
        ? {
            x: held.x + Math.sin(elapsed * 2.4) * 2,
            y: held.y + Math.sin(elapsed * 1.8) * 2,
          }
        : action === "put-down"
          ? move(move(held, phoneRest, setDown), rest, ease((t - 0.65) / 0.35))
          : action === "start-work"
            ? move(
                rest,
                { x: keyboard.x + 11, y: keyboard.y + tap * 3 },
                ease(t),
              )
            : action === "gesture"
              ? move(rest, { x: 748, y: 405 }, ease(t))
              : rest;
  const phoneAttached =
    action === "use-phone" ||
    (action === "pick-up" && t >= 0.39) ||
    (action === "put-down" && t < 0.62);
  const gaze =
    action === "pick-up"
      ? mix(
          previous?.action === "notice-phone" ||
            previous?.action === "notice-prop"
            ? 0.8
            : -0.5,
          1,
          touch,
        )
      : action === "use-phone"
        ? 1
        : action === "put-down"
          ? 1 - setDown
          : action === "start-work"
            ? -ease(t)
            : action === "notice-phone"
              ? mix(-0.5, 0.8, ease(progress(0.65)))
              : -0.5;
  return {
    right,
    phone: phoneAttached ? right : phoneRest,
    phoneAttached,
    gaze,
    tilt: 5 * gaze,
    tap,
    work: action === "start-work" ? ease(t) : 0,
  };
}

const cameras = {
  room: { x: 626, y: 338, zoom: 1 },
  person: { x: 669, y: 348, zoom: 1.27 },
  phone: { x: 716, y: 365, zoom: 1.4 },
  prop: { x: 716, y: 365, zoom: 1.4 },
  task: { x: 610, y: 388, zoom: 1.32 },
} as const;

// Original illustration, no external artwork. The sweep of the hair, face,
// teal clothing and anatomy are the fixed study variant of person-v1.
export function CinematicStudy({
  shot,
  portrait,
  clockProgress,
  hasClock = true,
  cutaway,
  storyFraming,
}: {
  shot: Frame;
  portrait: boolean;
  clockProgress: number;
  hasClock?: boolean;
  cutaway?: StudyCutaway;
  // Only the new scene-world adapter opts in. Existing cinematic output
  // retains its exact camera, scenery and prop behavior.
  storyFraming?: {
    kind: "portrait" | "desk";
    background: string;
    accent: string;
  };
}) {
  const ids = useId();
  const paint = (name: string) => `url(#${ids}-${name})`;
  const { right, phone, phoneAttached, gaze, tilt, tap, work } =
    studyPose(shot);
  const expression = shot.shot.expression;
  const configured = shot.world === "illustrated-study-v2";
  const cast = configured ? shot.cast : "person-v1-study";
  const task = configured ? shot.task : "laptop";
  const prop = configured ? shot.prop : "phone";
  const alternateCast = cast === "person-v2-study";
  const worry = expression === "sad" || expression === "confused";
  const happy = expression === "happy";
  const determined = expression === "determined";
  const dest = cameras[shot.shot.camera];
  const prev = cameras[shot.previous?.camera ?? shot.shot.camera];
  const camera = ease(shot.progress(0.82));
  const nativeCamera = {
    x: mix(prev.x, dest.x, camera),
    y: mix(prev.y, dest.y, camera),
    zoom: mix(prev.zoom, dest.zoom, camera),
  };
  // Keep the focus on the same actor and physical props, even during inserts.
  const targets = {
    desk: { x: 627, y: 389, zoom: portrait ? 0.96 : 1.12 },
    person: { x: 667, y: 351, zoom: portrait ? 1.28 : 1.5 },
    task: { x: 586, y: 410, zoom: portrait ? 1.41 : 1.92 },
    prop: {
      x: phone.x - (portrait ? 29 : 57),
      y: Math.min(402, phone.y - 23),
      zoom: portrait ? 1.46 : 1.86,
    },
  };
  const target = cutaway ? targets[cutaway.focus] : nativeCamera;
  const push = cutaway ? ease(cutaway.progress * 3.25) : 0;
  const zoom = mix(nativeCamera.zoom, target.zoom, push);
  const studio = storyFraming?.kind === "portrait";
  const h = storyFraming
    ? studio
      ? portrait
        ? 350
        : 270
      : portrait
        ? 600
        : 470
    : (portrait ? 758 : 680) / zoom;
  const w = h * (portrait ? 9 / 16 : 16 / 9);
  const cx = storyFraming
    ? studio
      ? portrait
        ? 675
        : 615
      : portrait
        ? 665
        : 640
    : mix(nativeCamera.x, target.x, push);
  const cy = storyFraming
    ? studio
      ? portrait
        ? 320
        : 315
      : portrait
        ? 405
        : 375
    : mix(nativeCamera.y, target.y, push);
  const sway = Math.sin(shot.elapsed * 2.1) * 1.1 + (worry ? 2 : 0);
  const blink = shot.elapsed % 3.8 > 3.64;
  const left = move({ x: 643, y: 467 }, { x: 549, y: 467 - tap * 2 }, work);

  const arm = (path: string, hand: Point) => (
    <g>
      <path
        d={path}
        fill="none"
        stroke={alternateCast ? "#49343f" : "#133b3b"}
        strokeWidth="28"
        strokeLinecap="round"
      />
      <path
        d={path}
        fill="none"
        stroke={alternateCast ? "#795965" : "#31685e"}
        strokeWidth="21"
        strokeLinecap="round"
      />
      <ellipse
        cx={hand.x}
        cy={hand.y}
        rx="13"
        ry="9"
        fill={alternateCast ? "#a86d50" : "#dc966d"}
        stroke="#8c4d43"
        strokeWidth="2"
      />
      <path
        d={`M${hand.x - 6} ${hand.y + 2} q7 -4 12 -1`}
        fill="none"
        stroke="#b26251"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </g>
  );
  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`${cx - w / 2} ${cy - h / 2} ${w} ${h}`}
      role="img"
      aria-label="Illustrated person at a desk"
      data-study-cutaway={cutaway?.focus}
      data-story-framing={storyFraming?.kind}
    >
      <defs>
        <linearGradient id={`${ids}-wall`} x2="0.88" y2="0.82">
          <stop stopColor="#f4dbae" />
          <stop offset="1" stopColor="#c98669" />
        </linearGradient>
        <linearGradient id={`${ids}-sky`} x2="0" y2="1">
          <stop stopColor="#824f67" />
          <stop offset=".65" stopColor="#ef9b7a" />
          <stop offset="1" stopColor="#f5c883" />
        </linearGradient>
        <linearGradient id={`${ids}-desk`} x2="0" y2="1">
          <stop stopColor="#a86141" />
          <stop offset="1" stopColor="#633b37" />
        </linearGradient>
        <radialGradient id={`${ids}-halo`}>
          <stop stopColor="#fdedb4" stopOpacity=".52" />
          <stop offset="1" stopColor="#f5ba88" stopOpacity="0" />
        </radialGradient>
        {cutaway?.highlight && (
          <radialGradient id={`${ids}-attention`}>
            <stop stopColor="#ffe6aa" stopOpacity=".84" />
            <stop offset="1" stopColor="#ffe6aa" stopOpacity="0" />
          </radialGradient>
        )}
        <pattern
          id={`${ids}-paper`}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="1" cy="2" r=".55" fill="#432b3a" opacity=".18" />
          <circle cx="4" cy="5" r=".4" fill="#fff5c3" opacity=".42" />
        </pattern>
        <clipPath id={`${ids}-window`}>
          <path d="M253 356V164a144 144 0 0 1 288 0v192z" />
        </clipPath>
      </defs>
      {configured && shot.backdrop !== "sunset-study-v1" ? (
        <StudyScenery backdrop={shot.backdrop} />
      ) : (
        <>
          <rect
            x="-250"
            y="-180"
            width="1720"
            height="1120"
            fill={paint("wall")}
          />
          <path d="M-360 545H1540V890H-360z" fill="#a46854" />
          <path d="M-280 544H1540v17H-280z" fill="#ad725d" />
          <path
            d="M160 850l400 -290M488 850l155 -290M910 850L780 560M1300 850L881 560"
            stroke="#8b5248"
            opacity=".4"
            strokeWidth="4"
          />
          <ellipse cx="530" cy="344" rx="475" ry="328" fill={paint("halo")} />
          <path
            d="M241 369V162a156 156 0 0 1 312 0v207z"
            fill="#9d5a50"
            opacity=".33"
            transform="translate(11 13)"
          />
          <g clipPath={paint("window")}>
            <rect x="250" y="12" width="295" height="348" fill={paint("sky")} />
            <circle cx="422" cy="205" r="52" fill="#ffdb9a" />
            <path
              d="M174 295l114-53 77 19 41 30 55-32 99-26 66 44v83H174z"
              fill="#9a5968"
            />
            <path
              d="M227 304l57 19 41-24 34 8 40-30 52 28 35-13 70 23v64H227z"
              fill="#674758"
            />
            <path
              d="M331 351v-27l28-11 34 15v23m56 2v-35l39-17 37 22v30"
              fill="#513b50"
            />
            <path
              d="M358 331v9m125-20v9m15 3v9"
              stroke="#edb780"
              strokeWidth="5"
            />
            <path
              d="M276 293l172-262 52 32-189 295z"
              fill="#ffd7a4"
              opacity=".09"
            />
          </g>
          <path
            d="M253 356V164a144 144 0 0 1 288 0v192zM397 23v332M255 212h284"
            fill="none"
            stroke="#743f3d"
            strokeWidth="10"
          />
          <path
            d="M239 358h319v15H239z"
            fill="#e1a97b"
            stroke="#894e44"
            strokeWidth="3"
          />
          <path
            d="M517 370l363 175h-395L300 372z"
            fill="#ffe4a8"
            opacity=".22"
          />
          <path
            d="M966 195h166v132H966z"
            fill="#8b504c"
            opacity=".25"
            transform="translate(10 13)"
          />
          <path
            d="M963 193h165v130H963z"
            fill="#a7624b"
            stroke="#784b47"
            strokeWidth="5"
          />
          <path d="M977 206h137v103H977z" fill="#f3cb92" />
          <path d="M977 281l45-40 29 24 22-34 41 45v32H977z" fill="#b57662" />
          <circle cx="1031" cy="234" r="11" fill="#edaa6c" />
        </>
      )}
      {(!configured || hasClock) && (
        <g transform="translate(808 205)">
          <circle cx="5" cy="8" r="44" fill="#884e47" opacity=".29" />
          <circle r="42" fill="#f2d5a7" stroke="#805043" strokeWidth="5" />
          <path
            d="M0 -33v7m33 26h-7M0 33v-7m-33-26h7M0 5v-21"
            stroke="#805043"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M0 0v-27"
            transform={`rotate(${68 + 118 * ease(clockProgress)})`}
            stroke="#b16659"
            strokeWidth="2.8"
          />
          <circle r="3" fill="#805043" />
        </g>
      )}
      <g transform="translate(286 460)">
        <path
          d="M-2 0q25-64 4-125m6 88q-42-42-48-78m51 72q29-50 47-69"
          fill="none"
          stroke="#455d48"
          strokeWidth="4"
        />
        <path
          d="M4-99q-42-4-55-41 39-2 55 41m6 20q11-52 48-61 8 38-48 61M-2-45q-43 1-52-43 41 1 52 43m14-4q21-39 51-35-5 35-51 35"
          fill="#68805c"
          stroke="#435944"
          strokeWidth="2"
        />
        <path
          d="M-29-9h63L24 42h-42z"
          fill="#b97153"
          stroke="#7d493e"
          strokeWidth="4"
        />
        <path d="M-32-14h68v13h-68z" fill="#d58c60" />
      </g>
      <ellipse
        cx="662"
        cy="598"
        rx="260"
        ry="45"
        fill="#623a3f"
        opacity=".22"
      />
      <path
        d="M718 367q61 1 62 70l-17 85h-93l14-120q3-29 34-35z"
        fill="#724952"
        stroke="#533841"
        strokeWidth="6"
      />
      <path
        d="M745 429v117l47 47m-47-47l-46 47M696 591h-18m113 0h19"
        fill="none"
        stroke="#65434a"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M644 467q-47 20-40 62l-16 46m104-104q-19 30-7 54l-14 56"
        fill="none"
        stroke="#4f424b"
        strokeWidth="33"
        strokeLinecap="round"
      />
      <path
        d="M582 567q-11 4-28 15-1 12 35 9l21-10-4-14m62 1q-21 7-30 17-2 12 31 8l19-9 1-13"
        fill="#423541"
      />
      {studio && (
        <g>
          <rect
            x={cx - w / 2}
            y={cy - h / 2}
            width={w}
            height={h}
            fill={storyFraming.background}
          />
          <ellipse
            cx={675}
            cy={330}
            rx={h * 0.41}
            ry={h * 0.41}
            fill={storyFraming.accent}
            opacity=".13"
          />
        </g>
      )}
      <g
        data-character-rig={cast}
        data-character-gaze={gaze}
        transform={`translate(0 ${sway})`}
      >
        <path
          d="M652 350h47l4 44-48 2z"
          fill={alternateCast ? "#92573f" : "#ca7e5d"}
          stroke="#824941"
          strokeWidth="3"
        />
        <path
          d="M657 375q19 24 43-3c45 13 59 51 39 104h-126c-20-52 8-94 44-101z"
          fill={alternateCast ? "#795965" : "#295d57"}
          stroke="#173d42"
          strokeWidth="5"
        />
        <path
          d="M639 395q-34 36-10 78h28q-13-40-4-83"
          fill={alternateCast ? "#a27c8c" : "#39796a"}
          opacity=".62"
        />
        <path
          d="M705 402q12 19 7 59m-68-4q22-4 36 0"
          fill="none"
          stroke="#7da185"
          strokeOpacity=".53"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <g transform={`translate(675 330) rotate(${tilt})`}>
          <path
            d="M-50 10c-22-12-19-74 0-91 22-24 73-25 98 0 18 18 20 57 8 81L37 29l-74 1z"
            fill="#462c36"
          />
          <path
            d="M-42-39q2-36 45-36 45 4 48 39L48 5Q44 43 7 49q-39-1-47-39z"
            fill={alternateCast ? "#a86d50" : "#e5a078"}
            stroke="#94544d"
            strokeWidth="3"
          />
          <path
            d="M-40-23q-15-8-16 6t17 19"
            fill={alternateCast ? "#965c43" : "#d58b69"}
            stroke="#94544d"
            strokeWidth="3"
          />
          <path
            d={
              alternateCast
                ? "M-48-25Q-65-57-40-82Q-54-110-17-114Q1-134 25-109Q65-112 63-75Q68-41 49-27Q29-42 23-63Q-8-48-48-25Z"
                : "M-10-69Q-23-33-46-27l-5-20q-9-33 10-48 54-23 84 14 13 19 11 44-24-9-37-35-13 16-27 3z"
            }
            fill="#51313a"
          />
          <path
            d="M-45-57q11-32 43-37M5-93q25 4 41 28"
            fill="none"
            stroke="#81534c"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d={
              worry
                ? "M-29 -22l17 -7m21 0l17 8"
                : determined
                  ? "M-29 -28l16 5m22 -1l17 -5"
                  : "M-28-25q8-6 15-2m24 0q8-5 15 1"
            }
            fill="none"
            stroke="#633941"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {[-21, 19].map((x) =>
            blink ? (
              <path
                key={x}
                d={`M${x - 6} -10q6 3 12 0`}
                fill="none"
                stroke="#593740"
                strokeWidth="3"
              />
            ) : (
              <g key={x}>
                <ellipse cx={x} cy="-10" rx="8" ry="5.6" fill="#fce4c2" />
                <ellipse
                  cx={x + 3.4 * gaze}
                  cy="-10"
                  rx="3.7"
                  ry="4.6"
                  fill="#4a3339"
                />
              </g>
            ),
          )}
          <path
            d={`M${4 + gaze * 3} -8q-8 12 1 14`}
            fill="none"
            stroke="#b26655"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <ellipse cx="-25" cy="8" rx="9" ry="4" fill="#d77f6d" opacity=".75" />
          <ellipse cx="33" cy="7" rx="8" ry="4" fill="#d77f6d" opacity=".75" />
          <path
            d={
              happy
                ? "M-9 19q13 13 26-2"
                : worry
                  ? "M-5 24q9-8 18-3"
                  : "M-5 21q9 2 17 0"
            }
            fill="none"
            stroke="#914848"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>
      </g>
      {!studio && (
        <>
          <path
            d="M402 483h459l-21 121h-18l8-101H433l-19 101h-20z"
            fill="#69453d"
          />
          <path
            d="M416 446h419l58 35H365z"
            fill="#d69c68"
            stroke="#8a5848"
            strokeWidth="3"
          />
          <path d="M365 481h528v20H365z" fill={paint("desk")} />
          <path
            d="M397 483h461m-372-17h251"
            stroke="#edbd84"
            opacity=".55"
            strokeWidth="2"
          />
          {cutaway?.highlight && (
            <ellipse
              data-study-highlight={cutaway.highlight}
              cx={cutaway.highlight === "task" ? 554 : phone.x}
              cy={cutaway.highlight === "task" ? 457 : phone.y + 2}
              rx={cutaway.highlight === "task" ? 123 : 53}
              ry={cutaway.highlight === "task" ? 39 : 28}
              fill={paint("attention")}
              opacity={0.28 + 0.72 * push}
            />
          )}
          {task === "laptop" ? (
            <g data-study-task="laptop">
              <path
                d="M469 446l30 29h145l-22-31z"
                fill="#685253"
                stroke="#483c45"
                strokeWidth="3"
              />
              <path d="M506 455l15 11h101l-12-11z" fill="#998485" />
              <path
                d="M474 446l-21-83 128-7 40 85z"
                fill="#355354"
                stroke="#32424a"
                strokeWidth="5"
              />
              <path d="M480 434l-16-64 110-6 35 69z" fill="#56827b" />
              <path
                d="M490 380l59-3m-54 13l72-3m-65 12l83-3"
                stroke="#a9b393"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M507 411l77-3"
                stroke="#d4c7a2"
                strokeWidth="3"
                strokeLinecap="round"
                opacity={0.28 + work * 0.7}
              />
              {work > 0.75 && (
                <path
                  d="M511 421l54-2"
                  stroke="#f8dfa7"
                  strokeWidth="3"
                  strokeLinecap="round"
                  opacity={0.55 + tap * 0.22}
                />
              )}
            </g>
          ) : (
            <g data-study-task={task}>
              <path
                d="M470 430L554 416 644 441 629 475 551 460 483 472Z"
                fill="#77504a"
                stroke="#69453d"
                strokeWidth="3"
              />
              <path
                d="M476 425L554 412 639 437 625 468 552 453 487 466Z"
                fill="#f3ddb6"
                stroke="#a9785b"
                strokeWidth="2"
              />
              {task !== "document" && (
                <path d="M554 412L552 453" stroke="#a9785b" strokeWidth="3" />
              )}
              <path
                d="M489 436l51-9m-45 19l43-8m28-8l53 15m-55-3l47 14"
                stroke="#8c9b88"
                strokeWidth="2.4"
              />
              {work > 0.4 && task !== "book" && (
                <path
                  d="M551 456l36-23 3 5-35 22Z"
                  fill="#5b4143"
                  stroke="#8a5848"
                  strokeWidth="2"
                />
              )}
            </g>
          )}
          {prop !== "mug" && (
            <>
              <path
                d="M822 446q25-16 38-2l-5 25q-16 9-30-1z"
                fill="#eed2a2"
                stroke="#9d664c"
                strokeWidth="2.5"
              />
              <ellipse
                cx="841"
                cy="443"
                rx="17"
                ry="6"
                fill="#5b4143"
                stroke="#e5b98d"
                strokeWidth="2"
              />
            </>
          )}
          {arm(`M640 ${394 + sway}Q609 444 ${left.x} ${left.y}`, left)}
          {arm(
            `M714 ${391 + sway}Q${Math.max(687, right.x + 24)} 438 ${right.x} ${right.y}`,
            right,
          )}
          {prop === "phone" ? (
            <g
              data-phone={phoneAttached ? "in-hand" : "on-desk"}
              transform={`translate(${phone.x} ${phone.y}) rotate(${phoneAttached ? -14 : -25}) ${phoneAttached ? "" : "scale(1 .5)"}`}
            >
              <rect
                x="-13"
                y="-21"
                width="26"
                height="43"
                rx="6"
                fill="#443843"
                stroke="#694750"
                strokeWidth="2.5"
              />
              <rect
                x="-9"
                y="-16"
                width="18"
                height="30"
                rx="3"
                fill={phoneAttached ? "#c9e2bb" : "#776266"}
              />
              {phoneAttached && (
                <path
                  d="M-5-10h10m-10 7h8m-8 7h10"
                  stroke="#6b987e"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
            </g>
          ) : prop === "mug" ? (
            <g
              data-study-prop="mug"
              data-prop-position={phoneAttached ? "in-hand" : "on-desk"}
              transform={`translate(${phone.x} ${phone.y})`}
            >
              <path
                d="M15-18Q42-27 40-5Q38 12 16 11"
                fill="none"
                stroke="#9d664c"
                strokeWidth="6"
              />
              <path
                d="M-22-22L-18 17Q0 29 18 17L22-22Z"
                fill="#eed2a2"
                stroke="#9d664c"
                strokeWidth="3"
              />
              <ellipse
                cy="-22"
                rx="22"
                ry="8"
                fill="#5b4143"
                stroke="#e5b98d"
                strokeWidth="3"
              />
            </g>
          ) : null}
        </>
      )}
      <rect
        x="-250"
        y="-180"
        width="1720"
        height="1120"
        fill={paint("paper")}
        opacity=".38"
        pointerEvents="none"
      />
    </svg>
  );
}
