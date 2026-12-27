import type { ContentViewport } from "./authored-presentation.ts";
import { interactionClock } from "./editorial-interaction-clock.ts";
import { editorialSupport } from "./editorial-support.ts";
import { interactionPerformance } from "./editorial-coordinated-performance.ts";
import { interactionAt } from "./editorial-interaction.ts";
import { EditorialInteractionObject } from "./EditorialInteractionObject.tsx";
import { stagedPosture } from "./editorial-staged-posture.ts";
import { editorialPose, editorialCamera } from "./editorial-pose.ts";
import { EditorialTurnedHead } from "./EditorialTurnedHead.tsx";
import { editorialPerformance } from "./editorial-performance.ts";
import { composedCharacterMotion } from "./composed-character-motion.ts";
import type {
  IllustratedCompositionV1,
  VideoFormat,
} from "@framepilot/schemas";
import {
  LayeredEnvironment,
  LayeredInsert,
  CharacterDetail,
} from "./LayeredEditorialArtwork.tsx";
import {
  ComposedEnvironment,
  ComposedObjects,
} from "./ComposedEditorialAssets.tsx";
import { NarrativeConcept } from "./NarrativeConcept.tsx";
import { storybookActorLook } from "./PsychologyStorybookV1.tsx";
import { subtitleLayout } from "./layout.ts";
import { editorialShot } from "./editorial-shot-v1.ts";
import {
  EditorialEnvironment,
  EditorialInsert,
} from "./EditorialVisualLibraryV1.tsx";
import { editorialRig, type EditorialActivity } from "./editorial-rig-v1.ts";
import { RoughIllustration } from "./RoughIllustration.tsx";
import type { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";
type Motion = ReturnType<typeof compileIllustratedMotionV1>;
const ink = "#393632";
export function DirectedEditorialV1({
  composition,
  format,
  frame,
  motion,
  contentViewport,
}: {
  composition: IllustratedCompositionV1;
  format: VideoFormat;
  frame: number;
  motion?: Motion;
  contentViewport?: ContentViewport;
}) {
  const direction = composition.storybook!.direction!;
  const layered = direction.finish === "layered-editorial";
  const shot = direction.shot!;
  const authoredPlan = direction.compositionPlan;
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
  const coordinated = authoredPlan?.coordinated === true;
  const kitchen = coordinated
    ? authoredPlan.environment === "kitchen"
    : shot === "kitchen" && cut && !returned;
  const actorIndex =
    coordinated && authoredPlan.activeActorId
      ? composition.objects.findIndex(
          (o) => o.id === authoredPlan.activeActorId,
        )
      : kitchen
        ? 1
        : 0;
  const actor = composition.objects[Math.max(0, actorIndex)]!;
  const appearance =
    motion?.at(frame)[Math.max(0, actorIndex)]?.appearance ?? actor.appearance;
  const expression =
    appearance?.kind === "person" ? appearance.expression : "neutral";
  const activity: EditorialActivity =
    authoredPlan?.activity ??
    (authoredPlan?.performance
      ? "resting"
      : kitchen
        ? "cooking"
        : shot === "phone"
          ? "phone"
          : shot === "writing"
            ? "writing"
            : shot === "walk"
              ? "walking"
              : "thinking");
  const measuredPerformance = coordinated && motion && cutEvent;
  const walkingFrame =
    coordinated && motion && cutEvent && activity === "walking"
      ? interactionClock(
          frame,
          format.fps,
          motion.source.durationInFrames,
          cutEvent.startFrame,
          cutEvent.endFrame,
        ) * format.fps
      : frame;
  const composedMotion = authoredPlan
    ? composedCharacterMotion(activity, walkingFrame, format.fps, coordinated)
    : undefined;
  const authoredPerformance = authoredPlan?.performance;
  const pose = authoredPerformance
    ? editorialPose(authoredPerformance.facing, authoredPerformance.posture)
    : undefined;
  const baseRig = composedMotion ?? editorialRig(activity, frame, format.fps);
  const staged =
    authoredPerformance &&
    stagedPosture(
      authoredPerformance.posture,
      authoredPerformance.facing,
      frame,
      format.fps,
    );
  const interactionKind = authoredPerformance?.interaction;
  const interactionSeconds =
    coordinated && motion && cutEvent
      ? interactionClock(
          frame,
          format.fps,
          motion.source.durationInFrames,
          cutEvent.startFrame,
          cutEvent.endFrame,
        )
      : Math.max(
          0,
          (frame - Math.max(0, (cutEvent?.startFrame ?? 0) - format.fps)) /
            format.fps,
        );
  const interaction =
    interactionKind && pose
      ? interactionAt(
          interactionKind,
          pose.sign,
          interactionSeconds,
          !!measuredPerformance,
        )
      : undefined;
  const focus =
    interaction && pose
      ? interactionPerformance(
          interaction.object,
          pose.sign,
          interactionSeconds,
        )
      : undefined;
  const support =
    interaction && pose
      ? editorialSupport(pose.sign, Math.abs(interaction.lean) / 0.18)
      : undefined;
  const initialRig = staged ? { ...baseRig, ...staged.rig } : baseRig;
  const rig =
    interaction && pose
      ? {
          ...initialRig,
          bob: 0,
          ...support,
          left: (pose.sign < 0 ? interaction.arm : interaction.other).end,
          right: (pose.sign < 0 ? interaction.other : interaction.arm).end,
          leftArm: (pose.sign < 0 ? interaction.arm : interaction.other).path,
          rightArm: (pose.sign < 0 ? interaction.other : interaction.arm).path,
        }
      : initialRig;
  const look = storybookActorLook(actor.id);
  const distinct = direction.distinctCast === true;
  const identity = authoredPlan?.cast.find((c) => c.id === actor.id);
  const alternate = identity
    ? identity.anatomy === "broad"
    : distinct && actor.id === "sam";
  const round = identity?.anatomy === "round";
  const faceScale = round ? 1.3 : alternate ? 1.18 : 1;
  const faceHeight = round ? 0.8 : alternate ? 0.88 : 1;
  const desk = activity === "writing" || activity === "cooking";
  const portrait = format.height > format.width;
  const h = ((contentViewport?.height ?? format.height) * 1000) / format.width,
    safe = contentViewport
      ? h
      : (subtitleLayout(format).top * 1000) / format.width;
  const plan = editorialShot(shot, frame, format.fps, cut, returned);
  if (layered && plan.kind === "establishing") {
    plan.height = 440;
    plan.cameraY = 250;
  }
  const travelDirection = pose?.turned ? pose.sign : 1;
  const travel = (composedMotion?.travel ?? 0) * travelDirection;
  const projectBody =
    pose && (activity === "resting" || activity === "walking");
  const bodyWidth =
    projectBody && !staged?.sleeping && !interaction ? pose.bodyWidth : 1;
  const bodySign = projectBody && activity === "walking" ? travelDirection : 1;
  const actorX =
    composedMotion && activity === "walking"
      ? (coordinated ? (travelDirection < 0 ? 610 : 390) : 500) + travel
      : portrait
        ? 500
        : plan.actorX;

  const directedCamera = authoredPerformance
    ? editorialCamera(
        authoredPerformance.camera,
        actorX,
        h,
        portrait,
        interaction && pose
          ? { sign: pose.sign, engagement: Math.abs(interaction.lean) / 0.18 }
          : undefined,
      )
    : portrait &&
        coordinated &&
        authoredPlan.cast.length === 1 &&
        authoredPlan.objects.length === 0
      ? editorialCamera("wide", actorX, h, true)
      : undefined;
  const cameraHeight =
    (staged?.sleeping ? (portrait ? 960 : h) : undefined) ??
    directedCamera?.height ??
    (coordinated && !portrait
      ? h
      : authoredPlan
        ? Math.max((510 * h) / safe, h)
        : plan.height);
  const cameraWidth =
    (staged?.sleeping ? (cameraHeight * 1000) / h : undefined) ??
    directedCamera?.width ??
    (cameraHeight * 1000) / (authoredPlan ? h : safe);
  const cameraX = staged?.sleeping
    ? actorX
    : (directedCamera?.x ?? (authoredPlan || portrait ? 500 : plan.cameraX));
  const cameraY = staged?.sleeping
    ? 300
    : (directedCamera?.y ?? (authoredPlan ? cameraHeight / 2 : plan.cameraY));
  const worried = expression === "sad" || expression === "confused";
  const performance = editorialPerformance({
    frame: activity === "walking" ? walkingFrame : frame,
    fps: format.fps,
    walking: activity === "walking",
    phone: activity === "phone",
    cutFrame: cutEvent?.startFrame,
    coordinated,
    returned,
  });

  if (
    direction.narrativeVisual &&
    (cut || (coordinated && authoredPlan.environment === "paper"))
  )
    return (
      <NarrativeConcept
        contentViewport={contentViewport}
        labels={authoredPlan?.conceptLabels}
        kind={direction.narrativeVisual}
        format={format}
        frame={
          coordinated && authoredPlan.environment === "paper"
            ? frame
            : frame - (cutEvent?.startFrame ?? 0)
        }
      />
    );
  const handX = rig.right[0]!,
    handY = rig.right[1]!;
  return (
    <svg
      viewBox={`0 0 1000 ${h}`}
      style={{ width: "100%", height: "100%" }}
      role="img"
      aria-label={composition.title}
      data-editorial-motion="directed-editorial-v1"
      data-shot={plan.kind}
      data-activity={activity}
      data-returned={returned}
    >
      <rect width={1000} height={h} fill="#f3e9d7" />
      <svg
        width={1000}
        height={authoredPlan ? h : safe}
        viewBox={`${cameraX - cameraWidth / 2} ${cameraY - cameraHeight / 2} ${cameraWidth} ${cameraHeight}`}
        preserveAspectRatio="xMidYMid slice"
      >
        <g
          stroke={ink}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {authoredPlan ? (
            <ComposedEnvironment
              kind={authoredPlan.environment}
              lighting={authoredPlan.lighting}
              hideBed={staged?.sleeping}
              activity={activity}
            />
          ) : layered ? (
            <LayeredEnvironment activity={activity} />
          ) : (
            <EditorialEnvironment activity={activity} />
          )}
          {composition.storybook?.artworkStyle === "rough-illustration-v1" && (
            <RoughIllustration
              identity={`${actor.id}-${activity}-floor`}
              shape={{ kind: "line", x1: 0, y1: 350, x2: 1000, y2: 350 }}
              options={{ stroke: "#806d59", strokeWidth: 1.5 }}
              opacity={0.35}
            />
          )}
          {authoredPlan && (
            <ComposedObjects
              objects={authoredPlan.objects.filter(
                (o) =>
                  o.kind !== "document" &&
                  o.kind !== "onions" &&
                  !(performance.phoneDetail && o.kind === "message"),
              )}
              revealed={cut}
              coordinated={coordinated}
              frame={frame}
              fps={format.fps}
            />
          )}
          {desk && coordinated && (
            <g transform={`translate(${actorX} ${435 + rig.bob})`}>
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
                  {composedMotion && (
                    <g
                      transform={`translate(${(support?.feet ?? staged?.feet ?? composedMotion.feet)[i]![0]} ${(support?.feet ?? staged?.feet ?? composedMotion.feet)[i]![1]})`}
                    >
                      <path
                        d="M-10 -9 Q0 -13 10 -9 L15 1 Q17 10 8 11 H-8 Q-17 10 -15 1Z"
                        fill={ink}
                      />
                    </g>
                  )}
                </g>
              ))}
            </g>
          )}
          {desk && (
            <g transform={`translate(${actorX} 0)`}>
              <path d="M-210 325H210L270 370H-270Z" fill="#bd9670" />
              <path d="M-270 370H270V389H-270Z" fill="#977253" />
              <path d="M-245 389V500M245 389V500" strokeWidth={13} />
            </g>
          )}
          {authoredPerformance?.posture === "reaching" &&
            pose &&
            !interaction && (
              <g
                transform={`translate(${actorX + pose.sign * 158 * bodyWidth} 0)`}
                data-reach-target="book"
              >
                <rect
                  x={-45}
                  y={215}
                  width={90}
                  height={10}
                  rx={3}
                  fill="#977253"
                />
                <rect
                  x={-12}
                  y={174}
                  width={24}
                  height={41}
                  rx={3}
                  fill="#b17867"
                />
                <path d="M-6 181V208" stroke="#f3e9d7" />
              </g>
            )}
          {interaction && interactionKind && (
            <g
              transform={`translate(${actorX + interaction.target[0]} ${435 + interaction.target[1]})`}
            >
              <path
                d="M-65 6H65V17H-65Z M-50 17V145M50 17V145"
                fill="#bd9670"
                stroke="#76533f"
                strokeWidth={5}
              />
              {!interaction.held && (
                <EditorialInteractionObject kind={interactionKind} />
              )}
            </g>
          )}
          {staged && (
            <g
              transform={`translate(${actorX} 0)`}
              data-posture-furniture={authoredPerformance?.posture}
            >
              {staged.sleeping ? (
                <g data-furniture="bed">
                  <rect
                    x={-240}
                    y={335}
                    width={480}
                    height={80}
                    rx={12}
                    fill="#8d6958"
                  />
                  <rect
                    x={-240}
                    y={310}
                    width={480}
                    height={35}
                    rx={14}
                    fill="#e9ddc7"
                  />
                  <rect
                    x={pose?.sign === -1 ? -205 : 105}
                    y={290}
                    width={100}
                    height={28}
                    rx={12}
                    fill="#f4e7d0"
                  />
                </g>
              ) : staged.sitting ? (
                <g data-furniture="chair">
                  <path
                    d={`M${-pose!.sign * 72} 210V337M-75 337H75M-65 337V446M65 337V446`}
                    strokeWidth={12}
                    stroke="#76533f"
                    fill="none"
                  />
                  <rect
                    x={-80}
                    y={337}
                    width={160}
                    height={16}
                    rx={5}
                    fill="#bd9670"
                  />
                </g>
              ) : null}
            </g>
          )}
          <g
            transform={
              staged?.sleeping
                ? `translate(${actorX - (pose?.sign ?? 1) * 190} 275) scale(${-(pose?.sign ?? 1)} 1) rotate(-90)`
                : `translate(${actorX} ${435 + rig.bob})`
            }
            data-posture={authoredPerformance?.posture}
            data-storybook-actor={actor.id}
            data-expression={expression}
          >
            {!desk && (
              <>
                {!staged?.sleeping && (
                  <ellipse
                    cy={7}
                    rx={83}
                    ry={12}
                    fill="#625447"
                    opacity={0.18}
                    stroke="none"
                  />
                )}
                {[rig.leftLeg, rig.rightLeg].map((d, i) => (
                  <g key={i} transform={`scale(${bodyWidth * bodySign} 1)`}>
                    <path d={d} stroke={ink} strokeWidth={30} fill="none" />
                    <path d={d} stroke="#626c69" strokeWidth={24} fill="none" />
                    {composedMotion && (
                      <g
                        transform={`translate(${(support?.feet ?? staged?.feet ?? composedMotion.feet)[i]![0]} ${(support?.feet ?? staged?.feet ?? composedMotion.feet)[i]![1]})`}
                      >
                        <path
                          d="M-10 -9 Q0 -13 10 -9 L15 1 Q17 10 8 11 H-8 Q-17 10 -15 1Z"
                          fill={ink}
                        />
                      </g>
                    )}
                  </g>
                ))}
              </>
            )}
            <g
              transform={
                pose?.lean && !desk && activity !== "phone"
                  ? `rotate(${pose.lean} 0 -123) scale(${bodyWidth * bodySign} 1)`
                  : `scale(${bodyWidth * bodySign} 1)`
              }
            >
              <g
                transform={
                  interaction
                    ? `matrix(1 0 ${-interaction.lean} 1 ${-123 * interaction.lean} 0)`
                    : undefined
                }
              >
                <path
                  d={
                    alternate
                      ? "M-24 -250L-70 -230Q-90 -190 -75 -125Q0 -105 75 -125L70 -230 24 -250Z"
                      : "M-24 -250L-55 -230Q-75 -190 -60 -125Q0 -110 60 -125L55 -230 24 -250Z"
                  }
                  fill={look.shirt}
                />
                <path d="M-23 -264V-245Q0 -225 23 -245V-264" fill={look.skin} />
                {layered && authoredPlan && (
                  <CharacterDetail shirt={look.shirt} />
                )}
              </g>
              {[rig.leftArm, rig.rightArm].map((d, i) => (
                <g key={i}>
                  <path d={d} stroke={ink} strokeWidth={25} fill="none" />
                  <path
                    d={d}
                    stroke={look.shirt}
                    strokeWidth={20}
                    fill="none"
                  />
                </g>
              ))}
              {layered && !authoredPlan && (
                <CharacterDetail shirt={look.shirt} />
              )}
              <g
                transform={`translate(${interaction?.headShift ?? 0} 0) rotate(${rig.tilt + performance.headTilt + (focus?.tilt ?? 0)} 0 -265) translate(0 -320) scale(${(faceScale * performance.headWidth) / (bodyWidth * bodySign)} ${faceHeight}) translate(0 320)`}
              >
                {pose?.turned && authoredPerformance ? (
                  <EditorialTurnedHead
                    facing={authoredPerformance.facing}
                    skin={look.skin}
                    hair={look.hair}
                    glasses={identity ? identity.glasses : alternate}
                    blink={rig.blink}
                    worried={worried}
                    alternate={alternate}
                    gaze={focus?.gaze}
                    expression={focus ? expression : undefined}
                  />
                ) : (
                  <>
                    <ellipse
                      cx={-50}
                      cy={-300}
                      rx={10}
                      ry={14}
                      fill={look.skin}
                    />
                    <ellipse
                      cx={50}
                      cy={-300}
                      rx={10}
                      ry={14}
                      fill={look.skin}
                    />
                    <path
                      d="M-52 -330Q-48 -378 0 -378Q52 -378 53 -330L45 -286Q30 -256 0 -253Q-34 -256 -47 -286Z"
                      fill={look.skin}
                    />
                    <path
                      d={
                        alternate
                          ? "M-55 -320Q-83 -360 -52 -385Q-35 -407 -12 -389Q12 -414 33 -389Q68 -397 72 -360L57 -316 40 -348Q0 -370 -40 -345Z"
                          : look.haircut === 0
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
                        {!rig.blink && (
                          <circle cx={x} cy={-316} r={3.5} fill={ink} />
                        )}
                      </g>
                    ))}
                    <path d="M0 -313L-5 -298 5 -297" fill="none" />
                    {(identity ? identity.glasses : alternate) && (
                      <g fill="none" stroke="#51463d" strokeWidth={3}>
                        <rect x={-39} y={-328} width={32} height={23} rx={8} />
                        <rect x={7} y={-328} width={32} height={23} rx={8} />
                        <path d="M-7 -318H7" />
                      </g>
                    )}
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
                  </>
                )}
              </g>
              {interaction?.held && interactionKind && (
                <g transform={`translate(${interaction.object.join(" ")})`}>
                  <EditorialInteractionObject kind={interactionKind} />
                </g>
              )}
              {activity === "phone" && (
                <g
                  transform={
                    coordinated && composedMotion
                      ? `translate(${composedMotion.phoneCenter.join(" ")}) rotate(-8)`
                      : "translate(0 -163) rotate(-8)"
                  }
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
                  {cut && <circle cy={9} r={8} fill="none" />}
                </g>
              )}
              {desk && (
                <g transform={`translate(0 ${-rig.bob})`}>
                  {kitchen ? (
                    <>
                      {coordinated && (
                        <g>
                          <rect
                            x={-91}
                            y={-115}
                            width={182}
                            height={38}
                            rx={8}
                            fill="#343b3c"
                          />
                          <ellipse cy={-98} rx={70} ry={19} fill="#a65d42" />
                          <circle cx={79} cy={-86} r={3} fill="#efb36c" />
                        </g>
                      )}
                      <ellipse cy={-98} rx={75} ry={22} fill="#46504c" />
                      <ellipse cy={-103} rx={52} ry={13} fill="#d8a85e" />
                      {authoredPlan &&
                        authoredPlan.objects.some((o) => o.kind === "onions") &&
                        [-28, -9, 10, 29].map((x, i) => (
                          <ellipse
                            key={i}
                            cx={x + 3 * Math.sin((frame / format.fps) * 2 + i)}
                            cy={-103 + (i % 2) * 5}
                            rx={8}
                            ry={4}
                            fill="#f2d6a1"
                            stroke="#ad8257"
                            strokeWidth={1}
                          />
                        ))}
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
                  d={`M${handX} ${handY}L${coordinated && composedMotion ? composedMotion.utensilTip.join(" ") : `${handX - 12} ${composedMotion ? -98 - rig.bob : handY + 20}`}`}
                  stroke={kitchen ? "#80694e" : ink}
                  strokeWidth={5}
                />
              )}
              {interactionKind === "writing" && interaction && (
                <path
                  d={`M${interaction.arm.end[0]} ${interaction.arm.end[1]}l${-12 * (pose?.sign ?? 1)} 16`}
                  stroke={ink}
                  strokeWidth={4}
                  data-writing-tool="true"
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
          </g>
          {coordinated &&
            authoredPlan &&
            performance.phoneDetail &&
            (() => {
              const message = authoredPlan.objects.find(
                (o) => o.kind === "message",
              );
              if (!message) return null;
              const drafts = message.drafts;
              const content = drafts?.length
                ? drafts[
                    Math.min(
                      drafts.length - 1,
                      Math.floor(Math.max(0, frame) / format.fps / 2.5),
                    )
                  ]!
                : cut
                  ? (message.after ?? message.text)
                  : message.text;
              const words = content.split(/\s+/);
              const lines: string[] = [];
              for (const word of words) {
                const last = lines[lines.length - 1];
                if (last && last.length + word.length + 1 <= 19)
                  lines[lines.length - 1] = `${last} ${word}`;
                else lines.push(word);
              }
              return (
                <g
                  transform="translate(720 110)"
                  data-editorial-phone-detail="true"
                >
                  <rect
                    x={-115}
                    y={0}
                    width={230}
                    height={300}
                    rx={24}
                    fill="#38434b"
                  />
                  <rect
                    x={-103}
                    y={18}
                    width={206}
                    height={264}
                    rx={12}
                    fill="#e4ece4"
                  />
                  <rect
                    x={-87}
                    y={65}
                    width={174}
                    height={Math.max(58, lines.length * 22 + 24)}
                    rx={12}
                    fill="#f6ecd9"
                  />
                  {lines.map((line, i) => (
                    <text
                      key={i}
                      x={0}
                      y={91 + i * 22}
                      textAnchor="middle"
                      fontSize={Math.min(16, 260 / Math.max(1, line.length))}
                      fill={ink}
                      stroke="none"
                    >
                      {line}
                    </text>
                  ))}
                  <path d="M-30 9H30" stroke="#e4ece4" strokeWidth={4} />
                </g>
              );
            })()}
          {!authoredPlan &&
            plan.kind === "insert" &&
            (layered ? (
              <LayeredInsert
                shot={shot}
                cut={cut}
                frame={frame}
                fps={format.fps}
                x={cameraX}
                y={cameraY}
                width={cameraWidth}
                height={cameraHeight}
              />
            ) : (
              <EditorialInsert
                shot={shot === "kitchen" ? "phone" : shot}
                cut={cut}
                frame={frame}
                fps={format.fps}
                x={cameraX}
                y={cameraY}
                width={cameraWidth}
                height={cameraHeight}
              />
            ))}
        </g>
      </svg>
    </svg>
  );
}
