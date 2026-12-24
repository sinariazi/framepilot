import { useId } from "react";
import { EditorialNarrativeShot } from "./EditorialNarrativeShot.tsx";
import { RoughIllustration } from "./RoughIllustration.tsx";
import { CinematicProp } from "./CinematicProp.tsx";
import type {
  IllustratedCompositionV1,
  Theme,
  VideoFormat,
  IllustratedAssetAppearanceV1,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { fitIllustratedText } from "./illustrated-text-v1.ts";
import { subtitleLayout } from "./layout.ts";
import type { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";

type States = ReturnType<ReturnType<typeof compileIllustratedMotionV1>["at"]>;
type Person = Extract<IllustratedAssetAppearanceV1, { kind: "person" }>;
const ink = "#3e3935";
const wardrobe = [
  "#66847a",
  "#c38d51",
  "#ab6c62",
  "#70879b",
  "#93806e",
  "#586984",
  "#a67890",
  "#8a9060",
];
export function storybookActorLook(id: string) {
  let hash = 2166136261;
  for (const char of id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return {
    shirt: wardrobe[hash % wardrobe.length]!,
    hair: ["#544740", "#3e3935", "#8a6047", "#735c4b"][(hash >>> 8) % 4]!,
    skin: ["#f7e7ce", "#e6bd91", "#c58e69", "#efd1ab"][(hash >>> 16) % 4]!,
    haircut: (hash >>> 24) % 3,
  };
}

// Renderer-owned original figure artwork. Stable wardrobe by identity,
// limited poses, no copied reference characters or generated SVG.
function EssayPerson({
  id,
  appearance,
  walking = false,
  emphasis = false,
  facing = 0,
}: {
  id: string;
  appearance: Person;
  walking?: boolean;
  emphasis?: boolean;
  facing?: -1 | 0 | 1;
}) {
  const { expression, pose } = appearance;
  const look = storybookActorLook(id);
  const shirt = look.shirt;
  const gaze = facing * 5;
  const happy = expression === "happy",
    sad = expression === "sad",
    confused = expression === "confused",
    determined = expression === "determined";
  const mouth = happy
    ? "M-14 -231Q0 -213 14 -231"
    : sad
      ? "M-14 -223Q0 -237 14 -223"
      : confused
        ? "M-12 -225Q-2 -231 12 -226"
        : "M-12 -227Q0 -224 12 -227";
  const left =
    pose === "thinking"
      ? "M-27 -186Q-55 -158 -40 -135L-13 -216"
      : pose === "concerned"
        ? "M-27 -186Q-55 -154 -31 -136L12 -159"
        : "M-28 -187Q-44 -153 -49 -119";
  const right =
    pose === "pointing"
      ? "M28 -187Q46 -163 91 -185"
      : pose === "explaining"
        ? "M28 -187Q55 -149 72 -169"
        : pose === "concerned"
          ? "M28 -187Q55 -154 31 -137L-12 -158"
          : "M28 -187Q44 -153 49 -119";
  return (
    <g
      data-storybook-actor={id}
      data-expression={expression}
      data-pose={pose}
      data-storybook-facing={facing}
      data-storybook-wardrobe={shirt}
      stroke={ink}
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse
        cx="0"
        cy="3"
        rx="48"
        ry="9"
        stroke="none"
        fill="#55483d"
        opacity={emphasis ? 0.23 : 0.12}
      />
      <path
        d={
          walking
            ? "M-17 -98L-28 -50 -60 -5 -39 -1 -4 -43 10 -77M14 -98L36 -53 61 -6 82 -5 54 -63 30 -110"
            : "M-23 -110L-28 -8 -44 -3 -12 -3 -4 -86 9 -86 19 -3 50 -3 33 -10 28 -110"
        }
        fill="#656d6a"
      />
      <path
        d="M-23 -202Q0 -213 23 -202L34 -113Q0 -102 -34 -113Z"
        fill={shirt}
      />
      <path d={left} fill="none" strokeWidth="12" stroke={ink} />
      <path d={left} fill="none" strokeWidth="8" stroke={shirt} />
      <path d={right} fill="none" strokeWidth="12" stroke={ink} />
      <path d={right} fill="none" strokeWidth="8" stroke={shirt} />
      <path
        d="M-39 -250Q-39 -289 0 -292Q39 -290 40 -250Q39 -209 0 -208Q-40 -210 -39 -250Z"
        fill={look.skin}
      />
      <path
        d={
          look.haircut === 0
            ? "M-38 -259Q-48 -295 -2 -299Q36 -301 42 -270Q17 -270 0 -284Q-12 -266 -38 -259Z"
            : look.haircut === 1
              ? "M-40 -255Q-50 -289 -22 -296Q3 -307 30 -294Q49 -281 40 -258L29 -273Q0 -261 -29 -277Z"
              : "M-39 -256Q-45 -289 -25 -296Q-13 -308 4 -300Q26 -308 39 -288L40 -259Q22 -279 9 -280Q-6 -263 -39 -256Z"
        }
        fill={look.hair}
      />
      <circle cx={-14 + gaze} cy="-252" r="3.2" fill={ink} stroke="none" />
      <circle cx={14 + gaze} cy="-252" r="3.2" fill={ink} stroke="none" />
      <path
        d={
          sad
            ? "M-23 -260L-7 -267M7 -267L23 -260"
            : determined
              ? "M-23 -266L-7 -260M7 -260L23 -266"
              : confused
                ? "M-23 -267Q-15 -274 -7 -264M7 -263L23 -263"
                : "M-23 -264Q-15 -269 -7 -264M7 -264Q15 -269 23 -264"
        }
        fill="none"
      />
      <path d={mouth} fill="none" />
      <path d="M0 -248l-3 9 5 1" strokeWidth="2" fill="none" />
    </g>
  );
}

// Opt-in editorial staging; legacy compositions retain their original renderer.
function EditorialEnvironment({
  setting,
  height,
}: {
  setting: string;
  height: number;
}) {
  const garden = setting === "garden";
  const night = setting === "night";
  return (
    <g
      data-editorial-environment={setting}
      transform={`scale(1 ${height / 500})`}
      stroke="#67574b"
      strokeWidth={2}
      strokeLinejoin="round"
    >
      <rect
        width={1000}
        height={500}
        fill={garden ? "#d8dfc9" : night ? "#566171" : "#e8d5b9"}
        stroke="none"
      />
      {garden ? (
        <>
          <circle cx={800} cy={95} r={48} fill="#e9bc76" stroke="none" />
          <path d="M0 260Q200 100 460 260T1000 220V500H0Z" fill="#a8b598" />
          <path d="M0 350Q300 220 600 330T1000 300V500H0Z" fill="#849a7b" />
          <path
            d="M200 500Q280 390 800 320L850 320Q440 420 650 500Z"
            fill="#d9c6a2"
          />
          {[80, 920].map((x) => (
            <g key={x} transform={`translate(${x} 330)`}>
              <path d="M0 0L10 -200" stroke="#84694f" strokeWidth={16} />
              <path
                d="M-85 -145Q-120 -230 -30 -250Q20 -310 70 -240Q135 -210 75 -140Z"
                fill="#627f65"
              />
            </g>
          ))}
        </>
      ) : (
        <>
          <path d="M0 350H1000V500H0Z" fill="#b49a80" />
          {[0, 200, 400, 600, 800, 1000].map((x) => (
            <path key={x} d={`M500 350L${x} 500`} opacity={0.25} />
          ))}
          <rect
            x={650}
            y={35}
            width={275}
            height={205}
            rx={4}
            fill={night ? "#28384d" : "#adc8c6"}
            strokeWidth={8}
          />
          <circle cx={850} cy={95} r={28} fill="#f2d69a" stroke="none" />
          <path
            d="M655 205L730 145 810 200 920 150V235H655Z"
            fill="#8fa48f"
            stroke="none"
          />
          <path d="M787 35V240M650 138H925" strokeWidth={6} />
          <path
            d="M630 20Q660 100 625 250H580V20ZM945 20Q915 100 950 250H990V20Z"
            fill="#ae7867"
          />
          <rect x={35} y={45} width={170} height={230} fill="#b18c69" />
          {[110, 180, 250].map((y) => (
            <g key={y}>
              <path d={`M40 ${y}H200`} strokeWidth={5} />
              {[55, 80, 105, 130, 155].map((x, i) => (
                <rect
                  key={x}
                  x={x}
                  y={y - 45 + (i % 2) * 8}
                  width={18}
                  height={45 - (i % 2) * 8}
                  fill={["#637f78", "#b56e60", "#d5b46d"][i % 3]}
                />
              ))}
            </g>
          ))}
          <ellipse
            cx={500}
            cy={430}
            rx={360}
            ry={45}
            fill="#d5b69a"
            stroke="none"
          />
          <path
            d="M90 365V280Q90 250 120 250H300Q330 250 330 280V365Z"
            fill="#82958a"
          />
          <rect x={75} y={315} width={270} height={65} rx={20} fill="#94a69a" />
          <path d="M105 380V400M315 380V400" strokeWidth={9} />
        </>
      )}
    </g>
  );
}

export function PsychologyStorybookV1({
  composition,
  theme,
  format,
  states,
  revealedActions,
}: {
  composition: IllustratedCompositionV1;
  theme: Theme;
  format: VideoFormat;
  states?: States;
  revealedActions?: ReadonlySet<string>;
}) {
  const id = useId();
  const plan = composition.storybook;
  if (!plan) throw Error("Storybook plan required.");
  const w = 1000,
    h = (format.height * 1000) / format.width,
    portrait = format.height > format.width;
  const bottom = (subtitleLayout(format).top * 1000) / format.width;
  const title = fitIllustratedText(
    composition.title.toUpperCase(),
    900,
    portrait ? 60 : 42,
    2,
  );
  const direction = plan.direction;
  if (direction?.editorial && direction.shot)
    return (
      <EditorialNarrativeShot
        composition={composition}
        format={format}
        states={states}
        revealedActions={revealedActions}
      />
    );
  const editorial = direction?.editorial === true;
  const top =
    direction?.heading === "none"
      ? 28
      : title.lines.length * (title.size + 8) + (portrait ? 32 : 22);
  const stageH = bottom - top - 15;
  const floor = top + stageH * 0.87;
  const night = plan.setting === "night",
    garden = plan.setting === "garden";
  const paper = theme.background;
  const sceneBg = night
    ? "#485467"
    : garden
      ? "#dce4d1"
      : plan.setting === "room"
        ? "#ead6b9"
        : "#eadac4";
  const people = composition.objects
    .map((object, i) => ({ object, state: states?.[i] }))
    .filter(({ object }) => object.kind === "person");
  const count = people.length,
    reflection = plan.composition === "reflection",
    obstacle = plan.composition === "obstacle",
    journey = plan.composition === "journey";
  const twoRows = portrait && count >= 3 && plan.composition === "group";
  const conversation = plan.composition === "conversation";
  const scale = Math.min(
    (stageH * (twoRows ? 0.35 : portrait ? 0.7 : 0.88)) / 310,
    (reflection ? 520 : 880) / (Math.max(1, twoRows ? 2 : count) * 175),
    portrait ? (conversation ? 1.72 : 2.45) : 1.75,
  );
  const slots = people.map((_, i) => {
    const row = twoRows && i >= 2 ? 1 : 0,
      n = twoRows ? (row ? count - 2 : 2) : count,
      j = twoRows ? i - row * 2 : i;
    const x = direction?.prop
      ? 310
      : reflection
        ? 350
        : obstacle
          ? count === 1
            ? 410
            : 200 + (j * 420) / (count - 1)
          : conversation
            ? 330 + j * 340
            : n === 1
              ? 500
              : n === 2
                ? 260 + j * 480
                : 150 + (j * 700) / (n - 1);
    const y = twoRows
      ? top + stageH * (row ? 0.88 : 0.46)
      : journey
        ? floor -
          stageH * 0.07 -
          stageH * 0.12 * (count === 1 ? 0 : i / (count - 1))
        : floor;
    const facing: -1 | 0 | 1 = conversation
      ? i === 0
        ? 1
        : -1
      : obstacle || journey
        ? 1
        : 0;
    // Keep head/gesture inside the existing clip, including bounded cue motion.
    const boundedScale = Math.min(
      scale * (direction?.framing === "medium" ? 1.15 : 1),
      (y - top - 10) / 310,
      (x - 48) / 100,
      (952 - x) / 100,
    );
    return { x, y, scale: boundedScale, facing };
  });
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={composition.title}
      data-psychology-storybook="1"
      data-storybook-composition={plan.composition}
      data-storybook-setting={plan.setting}
      style={{ width: "100%", height: "100%", display: "block" }}
    >
      <defs>
        <clipPath id={id + "-scene"}>
          <rect x="36" y={top} width="928" height={stageH} rx="8" />
        </clipPath>
      </defs>
      <rect width={w} height={h} fill={paper} />
      {direction?.heading !== "none" &&
        title.lines.map((line, i) => (
          <text
            key={i}
            x="500"
            y={24 + title.size + i * (title.size + 8)}
            fontFamily="Trebuchet MS, Arial, sans-serif"
            fontSize={title.size}
            fontWeight="800"
            letterSpacing="1.5"
            fill={theme.foreground}
            textAnchor="middle"
          >
            {line}
          </text>
        ))}
      <g clipPath={`url(#${id}-scene)`}>
        <rect x="36" y={top} width="928" height={stageH} fill={sceneBg} />
        {editorial && (
          <g transform={`translate(0 ${top})`}>
            <EditorialEnvironment setting={plan.setting} height={stageH} />
          </g>
        )}
        {!editorial &&
          (garden ? (
            <g>
              <circle
                cx="814"
                cy={top + stageH * 0.15}
                r="37"
                fill="#e9c17b"
                stroke="#b09b71"
                strokeWidth="2"
              />
              <path
                d={`M36 ${top + stageH * 0.56}Q210 ${top + stageH * 0.24} 410 ${top + stageH * 0.56}T964 ${top + stageH * 0.47}V${top + stageH}H36Z`}
                fill="#b5c4a0"
              />
              <path
                d={`M36 ${top + stageH * 0.73}Q260 ${top + stageH * 0.51} 550 ${top + stageH * 0.72}T964 ${top + stageH * 0.62}V${top + stageH}H36Z`}
                fill="#d2c49b"
              />
              {[95, 902].map((x, i) => (
                <g
                  key={x}
                  transform={`translate(${x} ${top + stageH * 0.58}) scale(${portrait ? 1.1 : 0.7})`}
                >
                  <path d="M0 0L-4 -113" stroke="#84694f" strokeWidth="10" />
                  <path
                    d="M-55 -93Q-64 -151 -15 -157Q4 -191 37 -156Q82 -145 53 -99Q29 -64 -55 -93Z"
                    fill={i ? "#b69c67" : "#7f9872"}
                    stroke="#747e60"
                    strokeWidth="3"
                  />
                </g>
              ))}
            </g>
          ) : plan.setting === "room" || night ? (
            <g>
              <rect
                x="664"
                y={top + stageH * 0.07}
                width="230"
                height={stageH * 0.36}
                rx="5"
                fill={night ? "#263549" : "#a8c6c7"}
                stroke={night ? "#a39580" : "#9d876f"}
                strokeWidth="6"
              />
              {night ? (
                <circle
                  cx="833"
                  cy={top + stageH * 0.18}
                  r="24"
                  fill="#efdbab"
                />
              ) : (
                <path
                  d={`M680 ${top + stageH * 0.35}l76-45 82 44 43-25v44H680z`}
                  fill="#9ba98a"
                />
              )}
              <path
                d={`M779 ${top + stageH * 0.07}v${stageH * 0.36}M664 ${top + stageH * 0.25}h230`}
                stroke="#9d876f"
                strokeWidth="5"
              />
              <rect
                x="36"
                y={top + stageH * 0.76}
                width="928"
                height={stageH * 0.24}
                fill={night ? "#666270" : "#b6a08b"}
              />
              <ellipse
                cx="500"
                cy={floor}
                rx="365"
                ry={stageH * 0.1}
                fill={night ? "#81798a" : "#d6b79c"}
                opacity=".8"
              />
            </g>
          ) : (
            <path
              d={`M36 ${top + stageH * 0.75}Q300 ${top + stageH * 0.7} 550 ${top + stageH * 0.76}T964 ${top + stageH * 0.73}V${top + stageH}H36Z`}
              fill="#c6a58b"
            />
          ))}
        {!editorial && plan.artworkStyle === "rough-illustration-v1" && (
          <g data-storybook-artwork="rough-illustration-v1">
            <RoughIllustration
              identity={`environment:${plan.setting}:floor`}
              shape={{
                kind: "line",
                x1: 48,
                y1: floor,
                x2: 952,
                y2: floor,
              }}
              options={{
                stroke: night ? "#a39580" : "#8f775e",
                strokeWidth: 2,
                roughness: 1.1,
              }}
              opacity={0.65}
            />
            {(plan.setting === "room" || night) && (
              <RoughIllustration
                identity={`environment:${plan.setting}:window`}
                shape={{
                  kind: "rectangle",
                  x: 664,
                  y: top + stageH * 0.07,
                  width: 230,
                  height: stageH * 0.36,
                }}
                options={{
                  stroke: night ? "#a39580" : "#9d876f",
                  strokeWidth: 3,
                  roughness: 1.2,
                }}
              />
            )}
            {garden && (
              <RoughIllustration
                identity="environment:garden:sun"
                shape={{
                  kind: "ellipse",
                  x: 814,
                  y: top + stageH * 0.15,
                  width: 74,
                  height: 74,
                }}
                options={{
                  stroke: "#b09b71",
                  strokeWidth: 2,
                  roughness: 1.1,
                }}
              />
            )}
          </g>
        )}
        {journey && (
          <path
            d={`M90 ${floor + 25}C300 ${floor - 85} 640 ${floor + 40} 900 ${floor - stageH * 0.23}`}
            fill="none"
            stroke="#a89775"
            strokeWidth="62"
            opacity=".8"
          />
        )}
        {obstacle && (
          <g data-storybook-metaphor="barrier">
            <path
              d={`M740 ${floor}V${floor - stageH * 0.42}H896V${floor}Z`}
              fill="#b49a7d"
              stroke="#75634e"
              strokeWidth="3"
            />
            {[0.12, 0.24, 0.36].map((p) => (
              <path
                key={p}
                d={`M740 ${floor - stageH * p}H896`}
                stroke="#8f775e"
                strokeWidth="3"
              />
            ))}
          </g>
        )}
        {people.map(({ object, state }, i) => {
          const appearance = state?.appearance ?? object.appearance;
          if (appearance?.kind !== "person")
            throw Error("Storybook actor appearance missing.");
          const slot = slots[i]!;
          return (
            <g
              key={object.id}
              data-cartoon-object={object.id}
              data-facing-world={slot.facing}
              transform={`translate(${slot.x} ${slot.y}) scale(${slot.scale})`}
            >
              <g
                transform={`translate(${(state?.shake ?? 0) * 0.35} 0) rotate(${(state?.rotation ?? 0) * 0.15}) scale(${Math.min(1.02, state?.scale ?? 1)})`}
              >
                <g transform={slot.facing === -1 ? "scale(-1 1)" : undefined}>
                  <EssayPerson
                    id={object.id}
                    appearance={appearance}
                    walking={journey}
                    emphasis={!!state?.emphasis}
                    facing={slot.facing === 0 ? 0 : 1}
                  />
                </g>
              </g>
            </g>
          );
        })}
        {direction?.prop &&
          (() => {
            const prop = direction.prop;
            const revealed = revealedActions?.has(prop.revealActionId) ?? false;
            const size = Math.min(1.05, stageH / 320);
            return (
              <g
                data-narrative-prop={prop.kind}
                data-revealed={revealed}
                transform={`translate(720 ${top + stageH * 0.49}) scale(${size})`}
              >
                {!editorial && (
                  <rect
                    x={-150}
                    y={-145}
                    width={300}
                    height={290}
                    rx={24}
                    fill={paper}
                    stroke={ink}
                    strokeWidth={2}
                  />
                )}
                {editorial && (
                  <g stroke={ink} strokeWidth={4}>
                    <path d="M-165 125H165L145 155H-145Z" fill="#a77b56" />
                    <path d="M-130 155V220M130 155V220" strokeWidth={12} />
                  </g>
                )}
                {!editorial &&
                  plan.artworkStyle === "rough-illustration-v1" && (
                    <RoughIllustration
                      identity={`prop:${prop.kind}:panel`}
                      shape={{
                        kind: "rectangle",
                        x: -150,
                        y: -145,
                        width: 300,
                        height: 290,
                      }}
                      options={{
                        stroke: ink,
                        strokeWidth: 1.5,
                        roughness: 1.1,
                      }}
                    />
                  )}
                {prop.kind === "phone" ? (
                  <g stroke={ink} strokeWidth={3} strokeLinejoin="round">
                    <rect
                      x={-67}
                      y={-122}
                      width={134}
                      height={244}
                      rx={18}
                      fill={theme.foreground}
                    />
                    <rect
                      x={-56}
                      y={-103}
                      width={112}
                      height={202}
                      rx={8}
                      fill="#fff9ef"
                    />
                    <path
                      d="M-42 -76H37Q44 -76 44 -68V-35Q44 -28 37 -28H-27L-42 -16Z"
                      fill="#b5c4a0"
                    />
                    <path
                      d="M-30 -62H27M-30 -48H12"
                      fill="none"
                      strokeWidth={2}
                    />
                    {revealed && (
                      <g>
                        <circle cx={0} cy={38} r={25} fill="#ead6b9" />
                        <path d="M0 21V39L12 47" fill="none" />
                        <text
                          x={0}
                          y={78}
                          textAnchor="middle"
                          fontSize={15}
                          stroke="none"
                          fill={ink}
                        >
                          No reply
                        </text>
                      </g>
                    )}
                    <path d="M-15 110H15" stroke={paper} />
                  </g>
                ) : prop.kind === "notebook" ? (
                  <g>
                    <CinematicProp
                      kind="notebook"
                      background={paper}
                      foreground={ink}
                      accent={theme.accent}
                    />
                    {revealed && (
                      <g transform="translate(0 104)">
                        <rect
                          x={-115}
                          y={-23}
                          width={230}
                          height={42}
                          rx={8}
                          fill={paper}
                          stroke={ink}
                        />
                        <text
                          textAnchor="middle"
                          y={5}
                          fontSize={20}
                          fill={ink}
                        >
                          No new evidence
                        </text>
                      </g>
                    )}
                  </g>
                ) : (
                  <g>
                    <ExpressiveIllustratedAssetV1
                      kind="clock"
                      appearance={{ kind: "clock", state: "idle" }}
                      clockAngle={revealed ? 90 : 0}
                      background={paper}
                      foreground={ink}
                      accent={theme.accent}
                    />
                  </g>
                )}
              </g>
            );
          })()}
        {reflection &&
          (() => {
            const i = composition.objects.findIndex((o) => o.kind !== "person"),
              object = composition.objects[i]!,
              state = states?.[i],
              cx = 725,
              cy = top + stageH * 0.31,
              r = Math.min(155, stageH * 0.24);
            return (
              <g
                data-storybook-metaphor="reflection"
                data-cartoon-object={object.id}
              >
                <circle
                  cx={cx - r * 0.78}
                  cy={cy + r * 0.8}
                  r="10"
                  fill={paper}
                  stroke={ink}
                  strokeWidth="2"
                />
                <circle
                  cx={cx - r * 0.62}
                  cy={cy + r * 0.52}
                  r="17"
                  fill={paper}
                  stroke={ink}
                  strokeWidth="2"
                />
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={r}
                  ry={r * 0.83}
                  fill={paper}
                  stroke={ink}
                  strokeWidth={state?.emphasis ? 5 : 2.5}
                />
                <g transform={`translate(${cx} ${cy}) scale(${r / 155})`}>
                  <ExpressiveIllustratedAssetV1
                    kind={object.kind}
                    appearance={state?.appearance ?? object.appearance}
                    clockAngle={state?.clockAngle}
                    background={paper}
                    foreground={theme.foreground}
                    accent={theme.accent}
                  />
                </g>
              </g>
            );
          })()}
      </g>
    </svg>
  );
}
