import type {
  IllustratedCompositionV1,
  VideoManifest,
} from "@framepilot/schemas";
import {
  compileIllustratedMotionV1,
  type IllustratedInitialState,
} from "./illustrated-motion-v1.ts";

function roster(composition: IllustratedCompositionV1) {
  return JSON.stringify({
    version: composition.version,
    packVersion: composition.packVersion,
    layout: composition.layout,
    objects: composition.objects.map(({ id, kind, label }) => ({
      id,
      kind,
      label,
    })),
    relationships: composition.relationships,
  });
}

// Derived solely from validated, immutable media. No scene or cue is rewritten,
// no dependency on playback order, and no new inference on caption retiming.
// Only consecutive, opted-in measured scenes with identical ordered rosters
// continue. Explicit appearances in the next scene reset that object's state.
export function illustratedContinuity(manifest: VideoManifest) {
  const starts = new Map<string, readonly IllustratedInitialState[]>();
  let previous:
    { roster: string; states: IllustratedInitialState[] } | undefined;
  for (const entry of manifest.scenes) {
    const binding = entry.illustratedMotion;
    if (
      entry.scene.type !== "illustrated-composition" ||
      binding?.continuity !== "adjacent-identical-roster-v1"
    ) {
      previous = undefined;
      continue;
    }
    const composition = entry.scene.props;
    const key = roster(composition);
    const inherited =
      previous && previous.roster === key
        ? previous.states.filter((state) =>
            composition.objects.some(
              (object) =>
                object.id === state.id && object.appearance === undefined,
            ),
          )
        : [];
    if (inherited.length) starts.set(entry.scene.id, inherited);
    const motion = compileIllustratedMotionV1(binding.source, inherited);
    const states = motion
      .at(entry.durationInFrames - 1)
      .map(({ id, appearance, clockAngle }) => ({
        id,
        appearance,
        // Continue the clock at the next frame boundary, including the last
        // displayed running interval. Paused clocks retain their exact angle.
        ...(clockAngle === undefined
          ? {}
          : {
              clockAngle:
                clockAngle +
                (appearance?.kind === "clock" && appearance.state === "running"
                  ? 180 / manifest.format.fps
                  : 0),
            }),
      }));
    previous = { roster: key, states };
  }
  return starts;
}
