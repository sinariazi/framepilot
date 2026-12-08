import {
  compileIllustratedChoreographyV1,
  type IllustratedAssetAppearanceV1,
} from "@framepilot/schemas";

export function compileIllustratedMotionV1(input: unknown) {
  const { source, events } = compileIllustratedChoreographyV1(input);

  function at(frame: number) {
    if (
      !Number.isInteger(frame) ||
      frame < 0 ||
      frame >= source.durationInFrames
    )
      throw new Error("Invalid illustrated animation frame.");

    return source.composition.objects.map((object) => {
      const list = events.filter((event) => event.objectId === object.id);
      let appearance: IllustratedAssetAppearanceV1 | undefined =
        object.appearance;
      let clockFrames = 0;
      let clockStart = 0;
      for (const event of list) {
        if (event.startFrame > frame) break;
        if (event.type !== "appearance") continue;
        if (appearance?.kind === "clock" && appearance.state === "running")
          clockFrames += event.startFrame - clockStart;
        clockStart = event.startFrame;
        appearance = event.appearance;
      }
      if (appearance?.kind === "clock" && appearance.state === "running")
        clockFrames += frame - clockStart;

      let scale = 1;
      let rotation = 0;
      let shake = 0;
      let emphasis = 0;
      // Keep transient effects within a reserved motion envelope; labels,
      // connectors and subtitle geometry are never moved by these actions.
      const moving = list.some(
        (event) => event.type !== "appearance" && event.type !== "highlight",
      );
      for (const event of list) {
        if (frame < event.startFrame || frame >= event.endFrame) continue;
        const span = event.endFrame - event.startFrame;
        const phase = (frame - event.startFrame + 1) / (span + 1);
        const envelope = Math.sin(Math.PI * phase);
        switch (event.type) {
          case "highlight":
            emphasis = 1;
            break;
          case "pulse":
            scale = 1 + 0.12 * envelope;
            break;
          case "scale":
            scale = 1 + 0.12 * envelope * envelope;
            break;
          case "rotate":
            rotation = 12 * envelope;
            break;
          case "shake":
            shake = 6 * envelope * Math.sin(phase * Math.PI * 8);
            break;
        }
      }
      return {
        id: object.id,
        appearance: appearance ? { ...appearance } : undefined,
        scale: (moving ? 0.72 : 1) * scale,
        rotation,
        shake,
        emphasis,
        // One illustrative revolution per two seconds of running narration.
        // Paused clocks retain their accumulated illustrated hand position.
        clockAngle:
          object.kind === "clock"
            ? (clockFrames * 180) / source.fps
            : undefined,
      };
    });
  }

  return { source: structuredClone(source), at };
}
