import { describe, expect, it } from "vitest";
import {
  compileChannelEditorialLayoutV1,
  type ChannelEditorialLayoutV1,
} from "./channel-editorial-layout.ts";
import { compileChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";
import { compileChannelSemanticChoreographyV1 } from "./channel-semantic-choreography.ts";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "./channel-semantic-plan.fixture.ts";

function fixture(count: 2 | 3 = 3, transfer = false) {
  const plan = {
    ...semanticPlan,
    objects: semanticPlan.objects.slice(0, count),
    cues: semanticPlan.cues.map((cue) => ({
      ...cue,
      updates: cue.updates.filter((update) => update.object < count),
      event: transfer ? cue.event : { kind: "none" as const },
    })),
  };
  const compiled = compileChannelSemanticPlanV1(
    semanticProfile,
    semanticReference,
    semanticSource,
    plan,
  );
  const motion = compileChannelSemanticChoreographyV1(compiled, {
    version: 1,
    kind: "channel-semantic-choreography",
    cues: semanticSource.captions.map((cue) => ({
      captionId: cue.id,
      shot: "wide",
      focus: null,
    })),
  });
  const track: ChannelEditorialLayoutV1 = {
    version: 1,
    kind: "channel-editorial-layout",
    cues: semanticSource.captions.map((cue) => ({
      captionId: cue.id,
      layout: "default",
      order: [],
    })),
  };
  return { compiled, motion, track };
}

describe("explicit editorial relationship track", () => {
  it("binds exact caption timing and explicit relationship order", () => {
    const { compiled, motion, track } = fixture();
    track.cues[0] = {
      ...track.cues[0]!,
      layout: "cause-effect",
      order: [2, 0, 1],
    };
    track.cues[1] = {
      ...track.cues[1]!,
      layout: "feedback-loop",
      order: [1, 2, 0],
    };
    const result = compileChannelEditorialLayoutV1(compiled, motion, track);
    expect(result.at(0)).toEqual({ layout: "cause-effect", order: [2, 0, 1] });
    expect(result.at(100)).toEqual({
      layout: "feedback-loop",
      order: [1, 2, 0],
    });
    expect(result.at(767)).toBeNull();
    expect(() => result.at(768)).toThrow();
    result.at(0)!.order[0] = 0;
    expect(result.at(0)!.order).toEqual([2, 0, 1]);
  });
  it("accepts a two-object comparison", () => {
    const { compiled, motion, track } = fixture(2);
    track.cues[0] = { ...track.cues[0]!, layout: "comparison", order: [1, 0] };
    expect(
      compileChannelEditorialLayoutV1(compiled, motion, track).at(0)?.layout,
    ).toBe("comparison");
    track.cues[0]!.layout = "feedback-loop";
    expect(() =>
      compileChannelEditorialLayoutV1(compiled, motion, track),
    ).toThrow(/roster/);
  });
  it("rejects malformed roster, caption drift, unknown keys and transfer conflicts", () => {
    const { compiled, motion, track } = fixture();
    const first = track.cues[0]!;
    for (const order of [
      [0, 0, 1],
      [0, 1],
      [0, 1, 3],
    ]) {
      track.cues[0] = { ...first, layout: "cause-effect", order };
      expect(() =>
        compileChannelEditorialLayoutV1(compiled, motion, track),
      ).toThrow(/roster/);
    }
    track.cues[0] = { ...first, layout: "comparison", order: [0, 1, 2] };
    expect(() =>
      compileChannelEditorialLayoutV1(compiled, motion, track),
    ).toThrow(/roster/);
    track.cues[0] = {
      ...first,
      layout: "cause-effect",
      order: [0, 1, 2],
      captionId: track.cues[1]!.captionId,
    };
    expect(() =>
      compileChannelEditorialLayoutV1(compiled, motion, track),
    ).toThrow(/coverage/);
    track.cues[0] = { ...first, layout: "cause-effect", order: [0, 1, 2] };
    expect(() =>
      compileChannelEditorialLayoutV1(compiled, motion, {
        ...track,
        coordinates: [],
      }),
    ).toThrow();
    const other = fixture(3, true);
    expect(() =>
      compileChannelEditorialLayoutV1(other.compiled, other.motion, track),
    ).toThrow(/non-transfer/);
    const focus = compileChannelSemanticChoreographyV1(compiled, {
      ...motion.track,
      cues: motion.track.cues.map((cue, i) =>
        i === 0 ? { ...cue, shot: "focus", focus: 0 } : cue,
      ),
    });
    expect(() =>
      compileChannelEditorialLayoutV1(compiled, focus, track),
    ).toThrow(/wide shot/);
  });
});
