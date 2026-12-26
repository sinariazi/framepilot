import { compileIllustratedChoreographyV1 } from "@framepilot/schemas";
import { inspectEditorialTiming } from "./editorial-temporal-validation.ts";
import { inspectPhysicalFrame } from "./editorial-physical-validation.ts";
export function inspectEditorialProduction(input: unknown) {
  const { source, events } = compileIllustratedChoreographyV1(input);
  const direction = source.composition.storybook?.direction;
  const plan = direction?.compositionPlan;
  const cut = events.find((e) => e.id === direction?.cutActionId);
  const warnings = new Map<
    string,
    { code: string; part: string; firstFrame: number; count: number }
  >();
  const eligible =
    direction?.motionStyle === "directed-editorial-v1" &&
    plan?.coordinated &&
    plan.performance;
  if (eligible && plan?.performance) {
    for (let frame = 0; frame < source.durationInFrames; frame++) {
      for (const w of inspectPhysicalFrame({
        activity: plan.activity ?? "resting",
        ...plan.performance,
        frame,
        fps: source.fps,
        cutFrame: cut?.startFrame ?? 0,
        ...(cut
          ? {
              measured: {
                frames: source.durationInFrames,
                endFrame: cut.endFrame,
              },
            }
          : {}),
      })) {
        const key = `${w.code}:${w.part}`;
        const old = warnings.get(key);
        if (old) old.count++;
        else warnings.set(key, { ...w, firstFrame: frame, count: 1 });
      }
    }
  }
  return {
    temporal: inspectEditorialTiming(source, "unverified-binding"),
    physical: {
      status: eligible ? "SAMPLED_REVIEW_REQUIRED" : "NOT_VERIFIED",
      warnings: [...warnings.values()],
    },
    framing: "NOT_VERIFIED",
    editorialApproval: false,
    publication: "HOLD",
  };
}
