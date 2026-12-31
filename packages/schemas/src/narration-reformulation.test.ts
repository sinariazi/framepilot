import { describe, expect, it } from "vitest";
import { StoryboardSchema } from "./storyboard.ts";
import { ForkRevisionRequestSchema } from "./api.ts";
import {
  confirmedNarrationReformulation,
  suggestNarrationReformulation,
} from "./narration-reformulation.ts";
import documentary from "../../../content/systems-of-tomorrow/system-design-15-concepts-v1/storyboard.json" with { type: "json" };

describe("reviewable spoken wording", () => {
  it("proposes the measured problematic scene without touching the source or anchors", () => {
    const original = StoryboardSchema.parse(documentary.authoredStoryboard);
    const scene = original.scenes[9]!;
    const before = JSON.stringify(original);
    const proposal = suggestNarrationReformulation(scene)!;
    expect(proposal.proposed).toContain(
      "Check how often requests are served from the cache. Monitor database replication delays. Measure how long the oldest message has been waiting in the queue. Verify payment outcomes.",
    );
    expect(proposal.original).toBe(scene.narration);
    const confirmed = { sceneId: scene.id, ...proposal };
    expect(confirmedNarrationReformulation(scene, confirmed)).toEqual(proposal);
    for (const tampered of [
      { ...confirmed, sceneId: "other" },
      { ...confirmed, original: "wrong" },
      { ...confirmed, proposed: "unapproved replacement" },
      { ...confirmed, policy: "unknown" },
    ])
      expect(confirmedNarrationReformulation(scene, tampered)).toBeUndefined();
    const successor = StoryboardSchema.parse({
      ...original,
      scenes: original.scenes.map((s) =>
        s.id === scene.id ? { ...s, narration: proposal.proposed } : s,
      ),
    });
    expect(
      successor.scenes.filter(
        (s, i) => s.narration !== original.scenes[i]!.narration,
      ),
    ).toHaveLength(1);
    expect(JSON.stringify(original)).toBe(before);
    expect(
      ForkRevisionRequestSchema.safeParse({
        reformulation: { sceneId: scene.id, ...proposal },
      }).success,
    ).toBe(true);
    expect(
      ForkRevisionRequestSchema.safeParse({
        reformulation: { sceneId: scene.id, ...proposal, policy: "unknown" },
      }).success,
    ).toBe(false);
  });
  it("works on a different narration, and leaves uncertain syntax and anchors for an author", () => {
    expect(
      suggestNarrationReformulation({
        narration: "Observe replication lag. Compare the results.",
      })?.proposed,
    ).toBe("Monitor database replication delays. Compare the results.");
    expect(
      suggestNarrationReformulation({
        narration: "Never track oldest queue age.",
      }),
    ).toBeUndefined();
    const anchored = {
      narration: "Track oldest queue age.",
      phases: [{ phrase: "oldest queue age" }],
    };
    expect(suggestNarrationReformulation(anchored)).toBeUndefined();
    expect(
      suggestNarrationReformulation({
        narration: "Check cache hit rates, but only if the service is alive.",
      }),
    ).toBeUndefined();
  });
});
