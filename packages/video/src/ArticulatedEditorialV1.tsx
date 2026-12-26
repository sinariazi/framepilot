import type {
  IllustratedCompositionV1,
  VideoFormat,
} from "@framepilot/schemas";
import { storybookActorLook } from "./PsychologyStorybookV1.tsx";
import { subtitleLayout } from "./layout.ts";
import { editorialRig, type EditorialActivity } from "./editorial-rig-v1.ts";
import { RoughIllustration } from "./RoughIllustration.tsx";
import type { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";
type Motion = ReturnType<typeof compileIllustratedMotionV1>;
const ink = "#393632";
export function ArticulatedEditorialV1({
  composition,
  format,
  frame,
  motion,
}: {
  composition: IllustratedCompositionV1;
  format: VideoFormat;
  frame: number;
  motion?: Motion;
}) {
  const direction = composition.storybook!.direction!;
  const shot = direction.shot!;
  const cutEvent = motion?.events.find((e) => e.id === direction.cutActionId);
  const cut = !!cutEvent && frame >= cutEvent.startFrame;
  const returned =
    !!cutEvent &&
    !!motion?.events.some(
      (e) =>
        e.objectId === cutEvent.objectId &&
        e.type === "appearance" &&
        e.startFrame > cutEvent.startFrame &&
        e.startFrame <= frame,
    );
  const kitchen = shot === "kitchen" && cut && !returned;
  const actor = composition.objects[kitchen ? 1 : 0]!;
  const appearance =
    motion?.at(frame)[kitchen ? 1 : 0]?.appearance ?? actor.appearance;
  const expression =
    appearance?.kind === "person" ? appearance.expression : "neutral";
  const activity: EditorialActivity = kitchen
    ? "cooking"
    : shot === "phone"
      ? "phone"
      : shot === "writing"
        ? "writing"
        : shot === "walk"
          ? "walking"
          : "thinking";
  const rig = editorialRig(activity, frame, format.fps);
  const look = storybookActorLook(actor.id);
  const t = frame / format.fps,
    garden = activity === "walking",
    desk = activity === "writing" || activity === "cooking";
  const portrait = format.height > format.width;
  const h = (format.height * 1000) / format.width,
    safe = (subtitleLayout(format).top * 1000) / format.width;
  const zoom =
    1 + (cut && shot === "phone" ? 0.12 : 0) + 0.025 * Math.sin(t * 0.6);
  const worldWidth = portrait ? Math.min(1000, (500 * 1000) / safe) : 1000;
  const actorX =
    500 + (garden ? Math.sin(t * 0.35) * Math.min(110, worldWidth * 0.12) : 0);
  const worried = expression === "sad" || expression === "confused";
  const handX = rig.right[0]!,
    handY = rig.right[1]!;
  return (
    <svg
      viewBox={`0 0 1000 ${h}`}
      style={{ width: "100%", height: "100%" }}
      role="img"
      aria-label={composition.title}
      data-editorial-motion="articulated-editorial-v1"
      data-activity={activity}
      data-returned={returned}
    >
      <rect width={1000} height={h} fill="#f3e9d7" />
      <svg
        width={1000}
        height={safe}
        viewBox={`${500 - worldWidth / 2} 0 ${worldWidth} 500`}
        preserveAspectRatio="xMidYMid meet"
      >
        <g
          transform={`translate(${500 * (1 - zoom)} ${250 * (1 - zoom)}) scale(${zoom})`}
          stroke={ink}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect
            width={1000}
            height={500}
            fill={garden ? "#dce4ce" : "#eadbc4"}
            stroke="none"
          />
          {garden ? (
            <>
              <circle cx={735} cy={95} r={48} fill="#e8b76e" stroke="none" />
              <path
                d="M0 260Q200 100 480 250T1000 190V500H0Z"
                fill="#b4c3a2"
                stroke="none"
              />
              <path
                d="M0 340Q240 210 590 330T1000 260V500H0Z"
                fill="#809b83"
                stroke="none"
              />
              <path
                d="M100 500Q380 345 650 320H740Q540 410 900 500Z"
                fill="#d5b68b"
                stroke="none"
              />
              {[100, 240, 780, 930].map((x, i) => (
                <g key={x} transform={`translate(${x} ${280 + (i % 2) * 35})`}>
                  <path d="M0 50V-65" stroke="#80694e" strokeWidth={12} />
                  <ellipse
                    cy={-70}
                    rx={48}
                    ry={62}
                    fill="#698a70"
                    stroke="none"
                  />
                </g>
              ))}
            </>
          ) : (
            <>
              <path d="M0 350H1000V500H0Z" fill="#c1a68b" stroke="none" />
              {[0, 1, 2, 3, 4].map((i) => (
                <path
                  key={i}
                  d={`M${i * 250} 350L${500 + (i - 2) * 400} 500`}
                  opacity={0.13}
                />
              ))}
              <rect
                x={630}
                y={38}
                width={285}
                height={230}
                rx={4}
                fill="#b0c9ca"
                stroke="#a58b71"
                strokeWidth={9}
              />
              <path
                d="M772 38V268M630 153H915"
                stroke="#a58b71"
                strokeWidth={6}
              />
              <path
                d="M635 230L715 175 810 230 910 170V264H635Z"
                fill="#96aa92"
                stroke="none"
              />
              <rect x={65} y={100} width={220} height={190} fill="#b59b7e" />
              <path d="M65 165H285M65 230H285" strokeWidth={7} />
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <rect
                  key={i}
                  x={82 + i * 29}
                  y={118 + (i % 2) * 8}
                  width={20}
                  height={43 - (i % 2) * 8}
                  fill={["#81998c", "#b76e59", "#d7ad72"][i % 3]}
                />
              ))}
              <ellipse
                cx={500}
                cy={445}
                rx={290}
                ry={38}
                fill="#b28c76"
                stroke="none"
                opacity={0.6}
              />
            </>
          )}
          {composition.storybook?.artworkStyle === "rough-illustration-v1" && (
            <RoughIllustration
              identity={`${actor.id}-${activity}-floor`}
              shape={{ kind: "line", x1: 0, y1: 350, x2: 1000, y2: 350 }}
              options={{ stroke: "#806d59", strokeWidth: 1.5 }}
              opacity={0.35}
            />
          )}
          {desk && (
            <g>
              <path d="M290 325H710L770 370H230Z" fill="#bd9670" />
              <path d="M230 370H770V389H230Z" fill="#977253" />
              <path d="M255 389V500M745 389V500" strokeWidth={13} />
            </g>
          )}
          <g
            transform={`translate(${actorX} ${435 + rig.bob})`}
            data-storybook-actor={actor.id}
            data-expression={expression}
          >
            {!desk && (
              <>
                <ellipse
                  cy={7}
                  rx={83}
                  ry={12}
                  fill="#625447"
                  opacity={0.18}
                  stroke="none"
                />
                {[rig.leftLeg, rig.rightLeg].map((d, i) => (
                  <g key={i}>
                    <path d={d} stroke={ink} strokeWidth={30} fill="none" />
                    <path d={d} stroke="#626c69" strokeWidth={24} fill="none" />
                  </g>
                ))}
              </>
            )}
            <path
              d="M-24 -250L-55 -230Q-75 -190 -60 -125Q0 -110 60 -125L55 -230 24 -250Z"
              fill={look.shirt}
            />
            <path d="M-23 -264V-245Q0 -225 23 -245V-264" fill={look.skin} />
            {[rig.leftArm, rig.rightArm].map((d, i) => (
              <g key={i}>
                <path d={d} stroke={ink} strokeWidth={25} fill="none" />
                <path d={d} stroke={look.shirt} strokeWidth={20} fill="none" />
              </g>
            ))}
            <g transform={`rotate(${rig.tilt} 0 -265)`}>
              <ellipse cx={-50} cy={-300} rx={10} ry={14} fill={look.skin} />
              <ellipse cx={50} cy={-300} rx={10} ry={14} fill={look.skin} />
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
              {[-23, 23].map((x) => (
                <g key={x}>
                  <ellipse
                    cx={x}
                    cy={-316}
                    rx={8}
                    ry={rig.blink ? 1 : 5}
                    fill="#fff7e8"
                  />
                  {!rig.blink && <circle cx={x} cy={-316} r={3.5} fill={ink} />}
                </g>
              ))}
              <path d="M0 -313L-5 -298 5 -297" fill="none" />
              <path
                d={
                  worried
                    ? "M-15 -278Q0 -290 15 -278"
                    : expression === "happy"
                      ? "M-15 -285Q0 -266 15 -285"
                      : "M-12 -280Q0 -277 12 -280"
                }
                fill="none"
                strokeWidth={3}
              />
            </g>
            {activity === "phone" && (
              <g transform="translate(0 -163) rotate(-8)">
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
                {cut && <circle cy={9} r={8} fill="none" />}
              </g>
            )}
            {desk && (
              <g transform={`translate(0 ${-rig.bob})`}>
                {kitchen ? (
                  <>
                    <ellipse cy={-98} rx={75} ry={22} fill="#46504c" />
                    <ellipse cy={-103} rx={52} ry={13} fill="#d8a85e" />
                    <path d="M70 -98H130" strokeWidth={10} />
                  </>
                ) : (
                  <>
                    <path
                      d="M-95 -111L0 -105 95 -111 110 -75 0 -68 -110 -75Z"
                      fill="#f6ecd9"
                    />
                    <path
                      d="M0 -105V-68M-80 -95L-12 -90M12 -90L80 -95"
                      fill="none"
                    />
                  </>
                )}
              </g>
            )}
            {desk && (
              <path
                d={`M${handX} ${handY}L${handX - 12} ${handY + 20}`}
                stroke={kitchen ? "#80694e" : ink}
                strokeWidth={5}
              />
            )}
            {[rig.left, rig.right].map((p, i) => (
              <ellipse
                key={i}
                cx={p[0]}
                cy={p[1]}
                rx={12}
                ry={9}
                fill={look.skin}
              />
            ))}
          </g>
          {activity === "thinking" &&
            [-1, 1].map((side) => (
              <g
                key={side}
                transform={`translate(${500 + side * Math.min(180, worldWidth * 0.33)} ${115 + Math.sin(t * 1.6 + side) * 8})`}
              >
                <circle r={30} fill="#f5e8d2" stroke="#a66b58" />
                <path
                  d="M-9 -7Q-9 -20 3 -18Q17 -16 7 -4L0 3M0 13V14"
                  fill="none"
                  stroke="#a66b58"
                  strokeWidth={4}
                />
              </g>
            ))}
        </g>
      </svg>
    </svg>
  );
}
