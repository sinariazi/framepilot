import { editorialRig, type EditorialActivity } from "./editorial-rig-v1.ts";
type Point = [number, number];
// Solve a two-link limb in the illustration plane. Clamp unreachable targets.
export function jointPath(
  start: Point,
  target: Point,
  upper: number,
  lower: number,
  bend: number,
) {
  const dx = target[0] - start[0],
    dy = target[1] - start[1];
  const distance = Math.max(0.001, Math.hypot(dx, dy));
  const reach = Math.min(
    upper + lower - 0.001,
    Math.max(Math.abs(upper - lower) + 0.001, distance),
  );
  const angle = Math.atan2(dy, dx);
  const offset = Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        (upper * upper + reach * reach - lower * lower) / (2 * upper * reach),
      ),
    ),
  );
  const knee: Point = [
    start[0] + upper * Math.cos(angle + bend * offset),
    start[1] + upper * Math.sin(angle + bend * offset),
  ];
  const end: Point = [
    start[0] + reach * Math.cos(angle),
    start[1] + reach * Math.sin(angle),
  ];
  return {
    end,
    path: `M${start[0]} ${start[1]} L${knee[0]} ${knee[1]} L${end[0]} ${end[1]}`,
  };
}

export function composedCharacterMotion(
  activity: EditorialActivity,
  frame: number,
  fps: number,
  coordinated = false,
) {
  const base = editorialRig(activity, frame, fps);
  const time = Math.max(0, frame / fps);
  const walking = activity === "walking";

  const duration = coordinated ? 6 : 2.4;
  const elapsed = Math.min(time, duration);
  const speed = coordinated ? 24 : 40;
  const cycle = 1.2;
  const stride = speed * cycle;

  const smooth = (x: number) => {
    const u = Math.max(0, Math.min(1, x));
    return u * u * (3 - 2 * u);
  };

  const envelope = walking
    ? smooth(elapsed / 0.3) * smooth((duration - elapsed) / 0.3)
    : 0;

  const travel = walking
    ? speed *
      (elapsed < 0.3
        ? (elapsed * elapsed) / 0.6
        : elapsed > duration - 0.3
          ? duration - 0.3 - (duration - elapsed) ** 2 / 0.6
          : elapsed - 0.15)
    : 0;

  const legacyBob = -2 * envelope * Math.sin((Math.PI * elapsed) / 0.6) ** 2;
  // Lower the coordinated pelvis enough for at least one stance foot to
  // reach the floor within the existing IK reach margin.
  const stanceOffsets = [-1, 1].flatMap((side) => {
    const phase = (elapsed / cycle + (side === 1 ? 0.5 : 0)) % 1;
    return phase < 0.6 ? [stride * (0.3 - phase) * envelope] : [];
  });
  const bob =
    coordinated && walking
      ? Math.max(
          legacyBob,
          Math.min(
            ...stanceOffsets.map(
              (x) => 123 - Math.sqrt((123 - 0.001) ** 2 - x ** 2),
            ),
          ),
        )
      : legacyBob;

  const leg = (side: number) => {
    const phase = (elapsed / cycle + (side === 1 ? 0.5 : 0)) % 1;

    const stance = phase < 0.6;
    const u = Math.max(0, (phase - 0.6) / 0.4);

    const offset = stance
      ? stride * (0.3 - phase)
      : stride * (-0.3 + smooth(u) - 0.4 * u);

    const lift = stance ? 0 : 12 * Math.sin(Math.PI * u) ** 2;

    const target: Point = [
      side * 27 + offset * envelope,
      -bob - lift * envelope,
    ];

    return jointPath([side * 27, -123], target, 61.5, 61.5, -1);
  };

  const leftLeg = leg(-1);
  const rightLeg = leg(1);

  const swing = 12 * envelope * Math.sin((elapsed * Math.PI) / 0.6);

  const left: Point =
    activity === "resting"
      ? [-48, -92]
      : activity === "phone"
        ? [-23, -163]
        : activity === "cooking"
          ? [-68, -105]
          : activity === "writing"
            ? [-45, -96]
            : coordinated && activity === "thinking"
              ? [-64, -105]
              : coordinated
                ? [-65 - swing, -101]
                : [-48 - swing, -114];

  const right: Point =
    activity === "resting"
      ? [48, -92]
      : activity === "phone"
        ? [19, -153]
        : activity === "cooking"
          ? [22 + 10 * Math.sin(time * 3), -119 + 3 * Math.cos(time * 3)]
          : activity === "writing"
            ? [30 + 7 * Math.sin(time * 4), -118 + 2 * Math.cos(time * 4)]
            : activity === "thinking"
              ? coordinated
                ? [65, -270]
                : [52, -282]
              : coordinated
                ? [65 + swing, -101]
                : [48 + swing, -114];

  const l = jointPath([-48, -224], left, 65, 68, 1);

  const r = jointPath(
    [48, -224],
    right,
    65,
    68,
    coordinated && activity === "thinking" ? 1 : -1,
  );

  return {
    ...base,
    bob,
    travel,
    left: l.end,
    right: r.end,
    leftArm: l.path,
    rightArm: r.path,
    leftLeg: leftLeg.path,
    rightLeg: rightLeg.path,
    feet: [leftLeg.end, rightLeg.end],
    phoneCenter: [
      (l.end[0] + r.end[0]) / 2,
      (l.end[1] + r.end[1]) / 2 - 8,
    ] as Point,
    utensilTip: [r.end[0] - 12, -98 - bob] as Point,
  };
}
