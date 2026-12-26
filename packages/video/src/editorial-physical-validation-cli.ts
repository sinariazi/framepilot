import { readFileSync } from "node:fs";
import { IllustratedCompositionV1Schema } from "@framepilot/schemas";
import { inspectPhysicalFrame } from "./editorial-physical-validation.ts";
const input = JSON.parse(readFileSync(process.argv[2]!, "utf8"));
const composition = IllustratedCompositionV1Schema.parse(input.composition);
const plan = composition.storybook?.direction?.compositionPlan;
const performance = plan?.performance;
const warnings = new Map<
  string,
  { code: string; part: string; firstFrame: number; count: number }
>();
if (plan?.coordinated && performance) {
  const fps = input.format.fps as number;
  const frames = input.frames as number;
  const actions = composition.authoredCharacterActions?.actions ?? [];
  const index = actions.findIndex(
    (a) => a.id === composition.storybook?.direction?.cutActionId,
  );
  const cutFrame =
    index < 0
      ? 0
      : Math.floor(
          (Math.floor(
            ((index + 1) * Math.floor((frames * 1000) / fps)) /
              (actions.length + 2),
          ) *
            fps) /
            1000,
        );
  for (let frame = 0; frame < frames; frame++)
    for (const warning of inspectPhysicalFrame({
      activity: plan.activity ?? "resting",
      ...performance,
      frame,
      fps,
      cutFrame,
    })) {
      const key = warning.code + ":" + warning.part;
      const previous = warnings.get(key);
      if (previous) previous.count++;
      else warnings.set(key, { ...warning, firstFrame: frame, count: 1 });
    }
}
console.log(
  JSON.stringify({
    status:
      performance && plan?.coordinated
        ? "SAMPLED_REVIEW_REQUIRED"
        : "NOT_VERIFIED",
    warnings: [...warnings.values()],
    limitations: [
      "Local two-link geometry only; no pixel collision or body mass model",
      "Synthetic timing; furniture surface and pillow contact require visual review",
    ],
    editorialApproval: false,
  }),
);
