import { describe, expect, it, vi } from "vitest";
import { AiError, wordCount, type NarrationRewrite } from "@framepilot/ai";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  CacheWorkedExampleSchema,
  cacheExampleDiagram,
  cacheExampleNarration,
  type Scene,
  type Storyboard,
} from "@framepilot/schemas";
import boardFixture from "../../../examples/storyboard.json" with { type: "json" };
import briefFixture from "../../../examples/creative-brief.json" with { type: "json" };
import { recoverAutomaticNarration } from "./automatic-narration-recovery.ts";

const brief = CreativeBriefSchema.parse({
  ...briefFixture,
  targetDurationSec: 60,
});
const words = (count: number) =>
  Array.from({ length: count }, () => "example").join(" ");
const board = StoryboardSchema.parse({
  ...boardFixture,
  scenes: [
    ...boardFixture.scenes.slice(0, 3),
    ...boardFixture.scenes.slice(0, 3),
  ].map((scene, index) => ({
    ...scene,
    id: "scene-" + index,
    estimatedDurationSec: 10,
    narration: words(17),
  })),
});
function proposal(
  scene: Scene,
  target: number,
  narration = words(target),
): NarrationRewrite {
  return {
    original: scene,
    proposed: { ...scene, narration },
    model: "fixture-only",
    promptVersion: "fixture-only",
    attempts: 1,
    currentWords: wordCount(scene.narration, "en"),
    targetWords: target,
    proposedWords: wordCount(narration, "en"),
    minPreferredWords: target,
    maxPreferredWords: target,
    withinWordTarget: true,
    estimatedAudioMs: target * 400,
  };
}
function fixture(msPerWord = 400) {
  const measure = vi.fn(async (scene: Scene) => ({
    durationMs: wordCount(scene.narration, "en") * msPerWord,
    narration: scene.narration,
  }));
  const rewrite = vi.fn(
    async (_board: Storyboard, scene: Scene, _ms: number, target: number) =>
      proposal(scene, target),
  );
  return { measure, rewrite, signal: new AbortController().signal };
}

describe("automatic measured narration recovery", () => {
  it("measures every scene once and retains an already in-range narration", async () => {
    const deps = fixture(570);
    const result = await recoverAutomaticNarration(brief, board, deps);
    expect(result.evidence.withinTarget).toBe(true);
    expect(result.board).toEqual(board);
    expect(deps.measure).toHaveBeenCalledTimes(6);
    expect(deps.rewrite).not.toHaveBeenCalled();
  });

  it("preserves anchored conceptual scenes when measured duration is outside tolerance", async () => {
    const protectedBoard = StoryboardSchema.parse({
      ...board,
      scenes: board.scenes.map((scene) => ({
        id: scene.id,
        type: "diagram",
        visualIntent: "conceptual-v1",
        estimatedDurationSec: scene.estimatedDurationSec,
        narration: "Database latency is a concern for repeated reads.",
        conceptualDetail: {
          kind: "database-latency",
          anchor: "Database latency",
        },
        props: {
          objectVersion: 1,
          title: "Context",
          layout: "horizontal",
          animation: "reveal",
          nodes: [
            {
              id: "conceptual-service",
              kind: "server",
              label: "Profile Service",
            },
            { id: "conceptual-database", kind: "database", label: "Database" },
          ],
          groups: [],
          edges: [{ from: "conceptual-service", to: "conceptual-database" }],
        },
      })),
    });
    const deps = fixture();
    const result = await recoverAutomaticNarration(brief, protectedBoard, deps);
    expect(result.evidence.withinTarget).toBe(false);
    expect(result.board).toEqual(protectedBoard);
    expect(deps.measure).toHaveBeenCalledTimes(6);
    expect(deps.rewrite).not.toHaveBeenCalled();
  });

  // Observed aggregate: 2003 frames at 30 fps. Per-scene milliseconds
  // below are synthetic test values, not the retained project's WAV evidence.
  function catalogFixture() {
    const example = CacheWorkedExampleSchema.parse({
      version: 1,
      title: "Cache-Aside Workflow",
      recordLabel: "Laptop",
      serviceRole: "Catalog Service",
      request: "A user requests the Laptop record.",
      lookupMiss: "The system reports a cache miss.",
      databaseResult: "The database returns the requested record.",
      fill: "The service stores it in the cache.",
      response: "The client receives the response.",
      repeatRequest: "A user requests the Laptop record again.",
      hitResponse:
        "A cache hit returns the record without another database read.",
    });
    const narrations = [
      "High-traffic product catalogs face immense pressure from repeated reads. Caching strategies minimize latency and protect the primary database from being overwhelmed.",
      "Without caching, every request triggers a database lookup. This creates a bottleneck as concurrent users compete for limited resources.",
      "The cache-aside pattern checks a fast memory layer first. If data is missing, the application fetches it from the database and populates the cache.",
      cacheExampleNarration(example),
      "This approach introduces a synchronization delay. If a price changes, the cache may hold stale data until the entry expires or is updated.",
      "Cache-aside excels in read-heavy environments where minor staleness is acceptable. It maintains responsiveness by offloading repetitive queries from the primary store.",
    ];
    const conceptualProps = {
      objectVersion: 1,
      title: "Catalog context",
      layout: "horizontal",
      animation: "reveal",
      nodes: [
        { id: "conceptual-service", kind: "server", label: "Catalog Service" },
        { id: "conceptual-cache", kind: "server", label: "Cache" },
        { id: "conceptual-database", kind: "database", label: "Database" },
      ],
      groups: [],
      edges: [
        { from: "conceptual-service", to: "conceptual-cache" },
        { from: "conceptual-cache", to: "conceptual-service" },
        { from: "conceptual-service", to: "conceptual-database" },
        { from: "conceptual-database", to: "conceptual-service" },
      ],
    };
    const source = StoryboardSchema.parse({
      ...board,
      scenes: narrations.map((narration, index) => {
        const base = {
          id: "scene-" + index,
          type: "diagram",
          narration,
          estimatedDurationSec: 10,
        };
        if (index === 3)
          return {
            ...base,
            cacheExample: example,
            props: cacheExampleDiagram(base.id, example),
          };
        return {
          ...base,
          visualIntent: "conceptual-v1",
          props: conceptualProps,
          ...(index === 0
            ? {
                conceptualDetail: {
                  kind: "database-latency",
                  anchor: "minimize latency",
                },
              }
            : index === 4
              ? {
                  conceptualDetail: {
                    kind: "cache-freshness",
                    anchor: "stale data",
                  },
                }
              : {}),
        };
      }),
    });
    const times = [9000, 9000, 10000, 18500, 9500, 9500];
    const deps = fixture();
    deps.measure.mockImplementation(async (scene) => {
      const i = source.scenes.findIndex((item) => item.id === scene.id);
      const old = source.scenes[i]!;
      return {
        durationMs: Math.round(
          (times[i]! * wordCount(scene.narration, "en")) /
            wordCount(old.narration, "en"),
        ),
        narration: scene.narration,
      };
    });
    const revisions: Record<string, string> = {
      "scene-1":
        "Without caching, every request queries the database. Concurrent users compete for resources.",
      "scene-2":
        "Cache-aside checks memory first. If data is missing, the service fetches it from the database and fills the cache.",
      "scene-5":
        "Cache-aside suits read-heavy systems tolerating minor staleness, improving responsiveness by offloading repeated queries.",
    };
    deps.rewrite.mockImplementation(async (_board, scene, _ms, target) =>
      proposal(scene, target, revisions[scene.id] ?? scene.narration),
    );
    return { source, deps };
  }
  it("recovers a 2003-frame catalog timeline without changing anchored scenes or the worked example", async () => {
    const { source, deps } = catalogFixture();
    const before = structuredClone(source);
    const result = await recoverAutomaticNarration(brief, source, deps);
    expect(result.evidence.initialFrames).toBe(2003);
    expect(result.evidence.withinTarget).toBe(true);
    expect(result.evidence.finalFrames).toBeLessThanOrEqual(1980);
    expect(deps.rewrite.mock.calls.length).toBeGreaterThan(0);
    expect(deps.rewrite.mock.calls.length).toBeLessThanOrEqual(3);
    for (const i of [0, 3, 4]) {
      expect(result.board.scenes[i]).toEqual(before.scenes[i]);
      expect(
        deps.measure.mock.calls.filter(
          ([scene]) => scene.id === before.scenes[i]!.id,
        ),
      ).toHaveLength(1);
    }
    expect(
      result.board.scenes.map((scene) => ({ ...scene, narration: "" })),
    ).toEqual(before.scenes.map((scene) => ({ ...scene, narration: "" })));
    expect(source).toEqual(before);
  });
  it("rejects a conceptual rewrite dropping explicit store references before measuring candidate audio", async () => {
    const { source, deps } = catalogFixture();
    deps.rewrite.mockImplementation(async (_board, scene, _ms, target) =>
      proposal(scene, target, "example ".repeat(target).trim()),
    );
    const result = await recoverAutomaticNarration(brief, source, deps);
    expect(result.evidence.withinTarget).toBe(false);
    expect(result.evidence.attempts).toHaveLength(3);
    expect(
      result.evidence.attempts.every((item) => item.outcome === "rejected"),
    ).toBe(true);
    expect(deps.measure).toHaveBeenCalledTimes(6);
    expect(result.board).toEqual(source);
  });
  it("corrects a severe shortfall by measuring only the changed scenes", async () => {
    const before = structuredClone(board);
    const deps = fixture();
    const result = await recoverAutomaticNarration(brief, board, deps);
    expect(result.evidence.initialFrames).toBeLessThan(1620);
    expect(result.evidence.withinTarget).toBe(true);
    expect(result.evidence.finalFrames).toBeGreaterThanOrEqual(1620);
    expect(result.evidence.finalFrames).toBeLessThanOrEqual(1980);
    const changed = result.board.scenes.filter(
      (scene, i) => scene.narration !== before.scenes[i]!.narration,
    );
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.length).toBeLessThan(6);
    expect(deps.measure).toHaveBeenCalledTimes(6 + changed.length);
    expect(deps.rewrite).toHaveBeenCalledTimes(changed.length);
    expect(
      result.board.scenes.map((scene) => ({ ...scene, narration: "" })),
    ).toEqual(before.scenes.map((scene) => ({ ...scene, narration: "" })));
    expect(board).toEqual(before);
  });

  it("shortens an overlong timeline without changing visual properties", async () => {
    const deps = fixture(760);
    const result = await recoverAutomaticNarration(brief, board, deps);
    expect(result.evidence.initialFrames).toBeGreaterThan(1980);
    expect(result.evidence.withinTarget).toBe(true);
    expect(
      result.board.scenes.some(
        (scene) => wordCount(scene.narration, "en") < 17,
      ),
    ).toBe(true);
    expect(deps.rewrite.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it("rejects changed factual anchors before synthesizing a candidate", async () => {
    const deps = fixture();
    deps.rewrite.mockImplementation(async (_board, scene, _ms, target) =>
      proposal(scene, target, "not " + words(target - 1)),
    );
    const result = await recoverAutomaticNarration(brief, board, deps);
    expect(result.evidence.withinTarget).toBe(false);
    expect(
      result.evidence.attempts.every((item) => item.outcome === "rejected"),
    ).toBe(true);
    expect(deps.measure).toHaveBeenCalledTimes(6);
    expect(deps.rewrite).toHaveBeenCalledTimes(6);
    expect(result.board).toEqual(board);
  });

  it("discards measured non-improving candidates and stops after the bounded roster", async () => {
    const deps = fixture();
    deps.measure.mockImplementation(async (scene) => ({
      durationMs: wordCount(scene.narration, "en") === 17 ? 6800 : 1000,
      narration: scene.narration,
    }));
    const result = await recoverAutomaticNarration(brief, board, deps);
    expect(result.evidence.withinTarget).toBe(false);
    expect(
      result.evidence.attempts.every((item) => item.outcome === "not-improved"),
    ).toBe(true);
    expect(deps.measure).toHaveBeenCalledTimes(12);
    expect(result.board).toEqual(board);
  });

  it("propagates transport errors instead of repeating requests", async () => {
    const deps = fixture();
    deps.rewrite.mockRejectedValue(new AiError("HTTP_ERROR", "fixture"));
    await expect(
      recoverAutomaticNarration(brief, board, deps),
    ).rejects.toMatchObject({ code: "HTTP_ERROR" });
    expect(deps.rewrite).toHaveBeenCalledTimes(1);
  });

  it("honors cancellation before measuring or rewriting", async () => {
    const deps = fixture();
    const controller = new AbortController();
    controller.abort();
    await expect(
      recoverAutomaticNarration(brief, board, {
        ...deps,
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(deps.measure).not.toHaveBeenCalled();
    expect(deps.rewrite).not.toHaveBeenCalled();
  });
});
