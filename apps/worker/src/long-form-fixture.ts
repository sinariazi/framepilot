import {
  CreativeBriefSchema,
  StoryboardSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import fixture from "../../../examples/long-form-benchmark.json" with { type: "json" };

export function longFormFixture() {
  const brief = CreativeBriefSchema.parse(fixture.brief);
  const theme = ThemeSchema.parse(fixture.theme);
  const storyboard = StoryboardSchema.parse(fixture.storyboard);
  return { brief, theme, storyboard };
}

export function acceptsLongDuration(frames: number, fps: number) {
  return (
    Number.isSafeInteger(frames) &&
    frames > 0 &&
    [24, 30, 60].includes(fps) &&
    frames >= 480 * fps &&
    frames <= 720 * fps
  );
}
