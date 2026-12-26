export type EditorialShotKind =
  "establishing" | "reaction" | "insert" | "action";
export function editorialShot(
  shot: string,
  frame: number,
  fps: number,
  cut: boolean,
  returned: boolean,
) {
  const t = frame / fps;
  const kind: EditorialShotKind = returned
    ? "reaction"
    : shot === "kitchen" && cut
      ? "action"
      : t < 2.2
        ? "establishing"
        : shot === "walk"
          ? "action"
          : cut
            ? "reaction"
            : t < 5.2
              ? "insert"
              : "action";
  const actorX = shot === "walk" ? 370 + Math.min(230, t * 20) : 410;
  const height =
    kind === "reaction"
      ? 290
      : kind === "action" && shot !== "walk"
        ? 420
        : 500;
  return {
    kind,
    actorX,
    height,
    cameraX: kind === "reaction" ? actorX : shot === "walk" ? actorX + 65 : 500,
    cameraY: kind === "reaction" ? 180 : height === 420 ? 250 : 250,
  };
}
