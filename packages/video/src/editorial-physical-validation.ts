import { interactionClock } from "./editorial-interaction-clock.ts";
import { composedCharacterMotion } from "./composed-character-motion.ts";
import { interactionAt, type Interaction } from "./editorial-interaction.ts";
import { editorialSupport } from "./editorial-support.ts";
import { stagedPosture } from "./editorial-staged-posture.ts";
import { editorialPose, type Facing, type Posture } from "./editorial-pose.ts";
import type { EditorialActivity } from "./editorial-rig-v1.ts";

type Point = readonly number[];
export type PhysicalWarning = { code: string; part: string };
const distance = (a: Point, b: Point) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
export function inspectLimb(
  path: string,
  upper: number,
  lower: number,
  part: string,
): PhysicalWarning[] {
  const match = /^M([^ ]+) ([^ ]+) L([^ ]+) ([^ ]+) L([^ ]+) ([^ ]+)$/.exec(
    path,
  );
  const n = match?.slice(1).map(Number);
  if (!n || !n.every(Number.isFinite))
    return [{ code: "INVALID_GEOMETRY", part }];
  const a = n.slice(0, 2),
    b = n.slice(2, 4),
    c = n.slice(4, 6);
  const warnings: PhysicalWarning[] = [];
  if (
    Math.abs(distance(a, b) - upper) > 0.01 ||
    Math.abs(distance(b, c) - lower) > 0.01
  )
    warnings.push({ code: "LIMB_LENGTH_MISMATCH", part });
  const cosine =
    (upper ** 2 + lower ** 2 - distance(a, c) ** 2) / (2 * upper * lower);
  const angle = (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
  if (part.includes("Leg") && angle < 65)
    warnings.push({ code: "POSSIBLE_EXCESSIVE_KNEE_BEND", part });
  return warnings;
}
export function inspectPhysicalFrame(input: {
  activity: EditorialActivity;
  facing: Facing;
  posture: Posture;
  interaction?: Interaction;
  frame: number;
  fps: number;
  cutFrame: number;
  measured?: { frames: number; endFrame: number };
}): PhysicalWarning[] {
  const { activity, facing, posture, frame, fps, cutFrame } = input;
  if (![frame, fps, cutFrame].every(Number.isFinite) || fps <= 0 || frame < 0)
    return [{ code: "INVALID_CLOCK", part: "frame" }];
  const pose = editorialPose(facing, posture);
  const seconds = input.measured
    ? interactionClock(
        frame,
        fps,
        input.measured.frames,
        cutFrame,
        input.measured.endFrame,
      )
    : Math.max(0, (frame - Math.max(0, cutFrame - fps)) / fps);
  const base = composedCharacterMotion(
    activity,
    input.measured && activity === "walking" ? seconds * fps : frame,
    fps,
    true,
  );
  const staged = stagedPosture(posture, facing, frame, fps);
  const interaction = input.interaction
    ? interactionAt(input.interaction, pose.sign, seconds, !!input.measured)
    : undefined;
  const support = interaction
    ? editorialSupport(pose.sign, Math.abs(interaction.lean) / 0.18)
    : undefined;
  const rig = {
    ...base,
    ...staged?.rig,
    ...support,
    ...(interaction
      ? {
          bob: 0,
          leftArm: (pose.sign < 0 ? interaction.arm : interaction.other).path,
          rightArm: (pose.sign < 0 ? interaction.other : interaction.arm).path,
        }
      : {}),
  };
  const warnings = [
    ...inspectLimb(rig.leftArm, 65, 68, "leftArm"),
    ...inspectLimb(rig.rightArm, 65, 68, "rightArm"),
    ...inspectLimb(rig.leftLeg, 61.5, 61.5, "leftLeg"),
    ...inspectLimb(rig.rightLeg, 61.5, 61.5, "rightLeg"),
  ];
  const feet = support?.feet ?? staged?.feet ?? base.feet;
  if (!Number.isFinite(rig.bob) || feet.some((f) => !f.every(Number.isFinite)))
    warnings.push({ code: "INVALID_GEOMETRY", part: "support" });
  if (!staged?.sleeping) {
    const heights = feet.map((f) => f[1]! + rig.bob);
    if (heights.some((y) => y > 1))
      warnings.push({ code: "FOOT_GROUND_PENETRATION", part: "feet" });
    if (Math.max(...heights) < -1)
      warnings.push({ code: "POSSIBLE_FLOATING_SUPPORT", part: "feet" });
  }
  if (staged?.sitting && Math.abs(435 + rig.bob - 123 - 337) > 1)
    warnings.push({ code: "SEAT_ANCHOR_MISMATCH", part: "hip" });
  if (interaction) {
    if (
      interaction.held &&
      distance(interaction.arm.end, interaction.object) > 1
    )
      warnings.push({ code: "HELD_OBJECT_MISMATCH", part: "hand" });
    if (
      interaction.fixed &&
      seconds >= 1 &&
      (!input.measured || seconds <= 5) &&
      distance(interaction.arm.end, interaction.target) > 12
    )
      warnings.push({ code: "POSSIBLE_FIXED_CONTACT_MISMATCH", part: "hand" });
  }
  return warnings;
}
