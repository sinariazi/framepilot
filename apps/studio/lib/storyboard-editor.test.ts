import { describe, it, expect } from "vitest";
import type { Storyboard } from "@framepilot/schemas";
import {
  newScene,
  changeSceneType,
  insertScene,
  duplicateScene,
  removeScene,
  moveScene,
  replaceScene,
  validateStoryboard,
  approvalIssues,
  validScene,
  sceneTypes,
} from "./storyboard-editor.ts";
const board: Storyboard = {
  schemaVersion: 1,
  title: "Test",
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
  scenes: [newScene("a", "typography", "A"), newScene("b", "typography", "B")],
};
describe("storyboard editing", () => {
  it("labels newly created charts as illustrative", () => {
    for (const type of ["line-chart", "bar-chart"] as const)
      expect(newScene("chart", type)).toMatchObject({
        props: { provenance: "illustrative" },
      });
  });
  it("creates schema-valid defaults for all registered scene types", () => {
    for (const type of sceneTypes)
      expect(validScene(newScene("a", type))).toBe(true);
  });
  it("preserves narration, estimate and ID when replacing visual type", () => {
    const original = board.scenes[0]!;
    const changed = changeSceneType(original, "diagram");
    expect(changed).toMatchObject({
      id: original.id,
      narration: original.narration,
      estimatedDurationSec: original.estimatedDurationSec,
      type: "diagram",
    });
  });
  it("reorders without changing scene objects or IDs", () => {
    const next = moveScene(board, "b", -1);
    expect(next.scenes).toEqual([board.scenes[1], board.scenes[0]]);
    expect(board.scenes.map((s) => s.id)).toEqual(["a", "b"]);
  });
  it("duplicates only the selected scene with a new ID", () => {
    const next = duplicateScene(board, "a", "c");
    expect(next.scenes.map((s) => s.id)).toEqual(["a", "c", "b"]);
    expect(next.scenes[1]).toEqual({ ...board.scenes[0], id: "c" });
    expect(next.scenes[1]?.props).not.toBe(board.scenes[0]?.props);
  });
  it("prevents duplicate IDs", () =>
    expect(insertScene(board, newScene("a"))).toBe(board));
  it("prevents removing the final scene", () => {
    const one = removeScene(board, "b");
    expect(removeScene(one, "a")).toBe(one);
  });
  it("replaces only the chosen scene", () => {
    const next = replaceScene(board, {
      ...board.scenes[0]!,
      narration: "Updated",
    });
    expect(next.scenes[1]).toBe(board.scenes[1]);
    expect(next.scenes[0]?.narration).toBe("Updated");
  });
  it("rejects invalid duration and title", () => {
    expect(validateStoryboard({ ...board, title: "" }).length).toBeGreaterThan(
      0,
    );
    expect(
      validateStoryboard(
        replaceScene(board, { ...board.scenes[0]!, estimatedDurationSec: NaN }),
      ).length,
    ).toBeGreaterThan(0);
  });
});

describe("approval validation", () => {
  it("allows a valid narrated storyboard", () =>
    expect(approvalIssues(board)).toEqual([]));
  it("allows saving blank narration but blocks approval", () => {
    const blank = replaceScene(board, {
      ...board.scenes[0]!,
      narration: "   ",
    });
    expect(validateStoryboard(blank)).toEqual([]);
    expect(approvalIssues(blank)).toContain(
      "Scene 1 requires narration before approval.",
    );
  });
  it("blocks invalid visual properties before approval", () => {
    const invalid = replaceScene(board, {
      ...newScene("a"),
      narration: "A",
      props: { headline: "", animation: "fade-up" },
    } as Storyboard["scenes"][number]);
    expect(approvalIssues(invalid).length).toBeGreaterThan(0);
  });
});
