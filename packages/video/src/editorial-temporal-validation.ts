import { interactionClock } from "./editorial-interaction-clock.ts";
import {
  compileIllustratedChoreographyV1,
  captionBoundaryFrame,
} from "@framepilot/schemas";

export function inspectEditorialTiming(
  input: unknown,
  clock: "synthetic" | "unverified-binding",
) {
  const { source, events } = compileIllustratedChoreographyV1(input);
  const { fps, durationInFrames, composition, captions } = source;
  const direction = composition.storybook?.direction;
  const plan = direction?.compositionPlan;
  const warnings: { code: string; detail: string }[] = [];
  const cut = events.find((e) => e.id === direction?.cutActionId);
  const interaction = plan?.performance?.interaction;
  if (direction?.cutActionId && !cut)
    warnings.push({
      code: "MISSING_CUT_ANCHOR",
      detail: direction.cutActionId,
    });
  const appearances = new Map(
    composition.objects.map((object) => [object.id, object.appearance]),
  );
  const windows = events.map((e) => {
    const first = captions.find((c) => c.id === e.startCaptionId)!;
    const last = captions.find((c) => c.id === e.endCaptionId)!;
    const start = captionBoundaryFrame(first.startMs, fps);
    const end = captionBoundaryFrame(last.endMs, fps);
    if (e.startFrame < start || e.endFrame > end)
      warnings.push({ code: "ACTION_OUTSIDE_CAPTION_WINDOW", detail: e.id });
    if (e.startFrame !== start)
      warnings.push({ code: "ADJUSTED_CAPTION_START", detail: e.id });
    if (e.type === "appearance") {
      const previous = appearances.get(e.objectId);
      if (
        JSON.stringify(previous, Object.keys(previous ?? {}).sort()) !==
        JSON.stringify(e.appearance, Object.keys(e.appearance).sort())
      ) {
        warnings.push({ code: "DISCRETE_APPEARANCE_TRANSITION", detail: e.id });
      }
      appearances.set(e.objectId, e.appearance);
    }
    return {
      id: e.id,
      objectId: e.objectId,
      startFrame: e.startFrame,
      endFrame: e.endFrame,
      captionStartFrame: start,
      captionEndFrame: end,
    };
  });
  const audioEnd = captionBoundaryFrame(source.audioDurationMs, fps);
  const adaptive = !!(plan?.coordinated && cut);
  if (adaptive && cut && (interaction || plan?.activity === "walking")) {
    const at = (frame: number) =>
      interactionClock(
        frame,
        fps,
        durationInFrames,
        cut.startFrame,
        cut.endFrame,
      );
    if (at(durationInFrames - 1) < 6)
      warnings.push({ code: "INCOMPLETE_ADAPTIVE_CYCLE", detail: cut.id });
    if (at(cut.endFrame) < 2)
      warnings.push({ code: "ADAPTIVE_USE_AFTER_ANCHOR", detail: cut.id });
    if (at(Math.min(audioEnd, durationInFrames - 1)) < 6)
      warnings.push({ code: "ADAPTIVE_RECOVERY_AFTER_AUDIO", detail: cut.id });
    if (durationInFrames < 6 * fps)
      warnings.push({ code: "COMPRESSED_PERFORMANCE", detail: cut.id });
  }
  if (interaction && !adaptive) {
    const start = Math.max(0, (cut?.startFrame ?? 0) - fps);
    const end = start + 6 * fps;
    if (!cut)
      warnings.push({
        code: "INTERACTION_WITHOUT_ANCHOR",
        detail: interaction,
      });
    if (end > durationInFrames)
      warnings.push({
        code: "INCOMPLETE_INTERACTION_CYCLE",
        detail: `${interaction}: ends at ${end}, scene ends at ${durationInFrames}`,
      });
    if (end > audioEnd)
      warnings.push({
        code: "INTERACTION_EXTENDS_PAST_AUDIO",
        detail: interaction,
      });
    if (cut && start + 2 * fps >= cut.endFrame)
      warnings.push({
        code: "INTERACTION_USE_AFTER_ANCHOR",
        detail: interaction,
      });
  }
  if (plan?.activity === "walking" && plan.coordinated && !adaptive) {
    if (durationInFrames < 6 * fps)
      warnings.push({
        code: "INCOMPLETE_WALK_CYCLE",
        detail: "Six-second walking envelope exceeds scene",
      });
    if (cut && cut.startFrame >= 6 * fps)
      warnings.push({ code: "WALK_ENDS_BEFORE_ANCHOR", detail: cut.id });
  }
  return {
    status: "REVIEW_REQUIRED",
    clock,
    fps,
    durationInFrames,
    audioEndFrame: audioEnd,
    windows,
    warnings,
    framing: "NOT_VERIFIED",
    editorialApproval: false,
    publication: "HOLD",
  };
}
