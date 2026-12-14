import { describe, expect, it, vi } from "vitest";
import { AiError, wordCount, type NarrationRewrite } from "@framepilot/ai";
import {
  CreativeBriefSchema,
  StoryboardSchema,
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

  it("preserves authored conceptual scenes when measured duration is outside tolerance", async () => {
    const protectedBoard = StoryboardSchema.parse({
      ...board,
      scenes: board.scenes.map((scene) => ({
        id: scene.id,
        type: "diagram",
        visualIntent: "conceptual-v1",
        estimatedDurationSec: scene.estimatedDurationSec,
        narration: scene.narration,
        props: {
          objectVersion: 1,
          title: "Context",
          layout: "horizontal",
          animation: "reveal",
          nodes: [
            { id: "a", kind: "server", label: "Profile Service" },
            { id: "b", kind: "database", label: "Database" },
          ],
          groups: [],
          edges: [{ from: "a", to: "b" }],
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
