import type {
  IllustratedCompositionV1,
  VideoFormat,
} from "@framepilot/schemas";
import type { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";
import { storybookActorLook } from "./PsychologyStorybookV1.tsx";
import { subtitleLayout } from "./layout.ts";
type States = ReturnType<ReturnType<typeof compileIllustratedMotionV1>["at"]>;
const ink = "#3e3935";
export function EditorialNarrativeShot({
  composition,
  format,
  states,
  revealedActions,
}: {
  composition: IllustratedCompositionV1;
  format: VideoFormat;
  states?: States;
  revealedActions?: ReadonlySet<string>;
}) {
  const direction = composition.storybook!.direction!;
  const shot = direction.shot!;
  const cut =
    !!direction.cutActionId && !!revealedActions?.has(direction.cutActionId);
  const kitchen = shot === "kitchen" && cut,
    garden = shot === "walk";
  const actor = composition.objects[kitchen ? 1 : 0]!;
  const appearance = states?.[kitchen ? 1 : 0]?.appearance ?? actor.appearance;
  const expression =
    appearance?.kind === "person" ? appearance.expression : "neutral";
  const look = storybookActorLook(actor.id);
  const h = (format.height * 1000) / format.width,
    safe = (subtitleLayout(format).top * 1000) / format.width;
  const portrait = format.height > format.width;
  const zoom = portrait ? 0.98 : cut && shot === "phone" ? 1.12 : 1;
  const worried = expression === "confused" || expression === "sad";
  const desk = shot === "writing" || kitchen;
  return (
    <svg
      viewBox={`0 0 1000 ${h}`}
      style={{ width: "100%", height: "100%" }}
      role="img"
      aria-label={composition.title}
      data-editorial-shot={shot}
      data-cut={cut}
    >
      <rect width={1000} height={h} fill="#f3e9d7" />
      <svg
        x={0}
        y={0}
        width={1000}
        height={safe}
        viewBox="0 0 1000 500"
        preserveAspectRatio="xMidYMid slice"
        overflow="hidden"
      >
        <g
          transform={`translate(${500 * (1 - zoom)} ${250 * (1 - zoom)}) scale(${zoom})`}
          stroke={ink}
          strokeWidth={2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <rect
            width={1000}
            height={500}
            fill={garden ? "#d9dfc6" : "#e8d5b9"}
            stroke="none"
          />
          {garden ? (
            <>
              <circle cx={760} cy={95} r={55} fill="#eac17d" stroke="none" />
              <path d="M0 280Q220 100 490 260T1000 200V500H0Z" fill="#9eae8b" />
              <path d="M0 365Q280 230 600 340T1000 280V500H0Z" fill="#748f75" />
              <path
                d="M0 500Q330 360 720 330H820Q540 410 800 500Z"
                fill="#d5bb91"
              />
            </>
          ) : (
            <>
              <path d="M0 350H1000V500H0Z" fill="#b49a80" />
              <rect
                x={650}
                y={35}
                width={270}
                height={220}
                fill="#a8c6c7"
                strokeWidth={8}
              />
              <path d="M785 35V255M650 145H920" strokeWidth={6} />
              <path
                d="M655 210L730 155 810 205 915 150V250H655Z"
                fill="#8fa48f"
              />
              <path
                d="M45 340V260Q45 240 75 240H280Q310 240 310 270V340Z"
                fill="#81968a"
              />
              <rect
                x={30}
                y={300}
                width={295}
                height={65}
                rx={18}
                fill="#9baa95"
              />
              <path d="M65 365V390M290 365V390" strokeWidth={8} />
            </>
          )}
          {kitchen && (
            <g data-environment="kitchen">
              <rect x={0} y={250} width={330} height={170} fill="#a98b69" />
              <rect x={20} y={45} width={290} height={120} fill="#bca384" />
              <path d="M165 45V165M30 245H325" strokeWidth={5} />
              <rect x={720} y={275} width={280} height={145} fill="#a98b69" />
              <rect x={735} y={265} width={250} height={18} fill="#e9dcc8" />
            </g>
          )}
          <g
            transform="translate(500 435)"
            data-storybook-actor={actor.id}
            data-expression={expression}
          >
            <ellipse
              cy={5}
              rx={95}
              ry={13}
              fill="#65594c"
              opacity={0.2}
              stroke="none"
            />
            <path
              d={
                garden
                  ? "M-35 -130L-50 -65 -100 0H-65L0 -65 20 -115M20 -130L70 -60 100 0H130L95 -80 45 -135"
                  : "M-48 -130L-48 -8 -75 0H-15L0 -105 20 -8 60 0H90L58 -20 48 -130"
              }
              fill="#626c69"
            />
            <path
              d="M-24 -250L-60 -230Q-80 -190 -65 -125Q0 -105 65 -125L60 -230 24 -250Z"
              fill={look.shirt}
            />
            <path d="M-24 -265V-245Q0 -222 24 -245V-265" fill={look.skin} />
            <path
              d="M-20 -240L0 -222 20 -240M0 -222V-130"
              fill="none"
              opacity={0.5}
            />
            <path
              d="M-54 -226Q-80 -200 -85 -170L-35 -155"
              fill="none"
              stroke={ink}
              strokeWidth={24}
            />
            <path
              d="M-54 -226Q-80 -200 -85 -170L-35 -155"
              fill="none"
              stroke={look.shirt}
              strokeWidth={19}
            />
            <path
              d="M54 -226Q80 -200 85 -170L35 -155"
              fill="none"
              stroke={ink}
              strokeWidth={24}
            />
            <path
              d="M54 -226Q80 -200 85 -170L35 -155"
              fill="none"
              stroke={look.shirt}
              strokeWidth={19}
            />
            <ellipse cx={-35} cy={-155} rx={14} ry={10} fill={look.skin} />
            <ellipse cx={35} cy={-155} rx={14} ry={10} fill={look.skin} />
            <ellipse cx={-52} cy={-300} rx={10} ry={15} fill={look.skin} />
            <ellipse cx={52} cy={-300} rx={10} ry={15} fill={look.skin} />
            <path
              d="M-52 -330Q-48 -378 0 -378Q52 -378 53 -330L45 -286Q30 -256 0 -253Q-34 -256 -47 -286Z"
              fill={look.skin}
            />
            <path
              d={
                look.haircut === 0
                  ? "M-52 -321Q-75 -378 -15 -388Q45 -400 57 -350L47 -322 28 -352Q-5 -330 -52 -321Z"
                  : "M-52 -321Q-65 -385 0 -390Q65 -385 55 -322L38 -347Q0 -335 -35 -350Z"
              }
              fill={look.hair}
            />
            <path
              d={
                worried
                  ? "M-35 -325L-13 -335M13 -335L35 -325"
                  : "M-35 -330Q-24 -337 -13 -330M13 -330Q24 -337 35 -330"
              }
              fill="none"
              strokeWidth={4}
            />
            <ellipse cx={-23} cy={-316} rx={8} ry={5} fill="#fff7e8" />
            <ellipse cx={23} cy={-316} rx={8} ry={5} fill="#fff7e8" />
            <circle cx={-23} cy={-316} r={3.5} fill={ink} />
            <circle cx={23} cy={-316} r={3.5} fill={ink} />
            <path d="M0 -313L-5 -298 5 -297" fill="none" />
            <path
              d={
                worried
                  ? "M-15 -278Q0 -290 15 -278"
                  : "M-15 -282Q0 -270 15 -282"
              }
              fill="none"
              strokeWidth={3}
            />
            {shot === "phone" && (
              <g
                data-interaction="holding-phone"
                transform="translate(0 -167) rotate(-8)"
              >
                <rect
                  x={-23}
                  y={-45}
                  width={46}
                  height={82}
                  rx={7}
                  fill="#38434b"
                />
                <rect
                  x={-18}
                  y={-38}
                  width={36}
                  height={65}
                  rx={3}
                  fill="#e4ece4"
                />
                <path d="M-12 -22H12V-10H-12Z" fill="#82a99a" />
                {cut && <circle cx={0} cy={9} r={8} fill="none" />}
              </g>
            )}
          </g>
          {desk && (
            <g data-interaction={kitchen ? "cooking" : "writing"}>
              <path d="M275 310H725L800 365H200Z" fill="#bd9670" />
              <path d="M200 365H800V390H200Z" fill="#977253" />
              <path d="M230 390V500M770 390V500" strokeWidth={16} />
              {kitchen ? (
                <>
                  <ellipse cx={500} cy={335} rx={90} ry={25} fill="#46504c" />
                  <path d="M585 335H660" strokeWidth={12} />
                  <ellipse cx={500} cy={330} rx={55} ry={15} fill="#d8a85e" />
                  <path
                    d="M480 305Q465 285 485 270M520 305Q535 285 515 270"
                    fill="none"
                    stroke="#f5ebd9"
                    strokeWidth={5}
                  />
                </>
              ) : (
                <>
                  <path
                    d="M420 315L500 325 580 315 600 350 500 360 400 350Z"
                    fill="#f6ecd9"
                  />
                  <path
                    d="M500 325V360M430 332L480 338M520 338L570 332"
                    fill="none"
                  />
                  <path d="M535 320L565 295" strokeWidth={6} />
                  {Array.from({ length: cut ? 17 : 5 }, (_, i) => (
                    <g
                      key={i}
                      transform={`translate(${245 + (i % 6) * 28} ${315 + Math.floor(i / 6) * 12}) rotate(${(i % 3) * 9 - 9})`}
                    >
                      <rect width={24} height={18} fill="#e9d59e" />
                      <path d="M4 5H19M4 10H15" strokeWidth={1} />
                    </g>
                  ))}
                </>
              )}
            </g>
          )}
          {(shot === "thoughts" || (shot === "kitchen" && !cut)) && (
            <g
              data-narrative-metaphor="uncertainty"
              fill="none"
              stroke="#a65f50"
              strokeWidth={4}
            >
              {[0, 1, 2].map((i) => (
                <path
                  key={i}
                  d={`M${300 + i * 180} 150q-90 -95 20 -100t20 90q-100 30 -40 -60t80 45`}
                />
              ))}
            </g>
          )}
        </g>
      </svg>
    </svg>
  );
}
