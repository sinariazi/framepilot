import { describe, expect, it } from "vitest";
import { compositionMetadata } from "./contracts.ts";
import { timelineFixtureProps } from "./timeline-fixture.ts";

describe("compiled render fixture", () => {
  it("uses the same metadata boundary as the master composition", () => {
    expect(compositionMetadata(timelineFixtureProps.manifest)).toMatchObject({
      width: 1920,
      height: 1080,
      fps: 30,
      durationInFrames: 930,
      props: timelineFixtureProps,
    });
  });
  it("assigns every frame to exactly one scene in storyboard order", () => {
    const manifest = timelineFixtureProps.manifest;
    const owners = Array.from(
      { length: manifest.durationInFrames },
      (_, frame) =>
        manifest.scenes
          .filter(
            (entry) =>
              frame >= entry.startFrame &&
              frame < entry.startFrame + entry.durationInFrames,
          )
          .map((entry) => entry.scene.type),
    );
    expect(owners.every((owner) => owner.length === 1)).toBe(true);
    expect(
      [0, 150, 330, 540, 780, 929].map((frame) => owners[frame]?.[0]),
    ).toEqual([
      "typography",
      "stick-figure",
      "diagram",
      "line-chart",
      "bar-chart",
      "bar-chart",
    ]);
  });
});
