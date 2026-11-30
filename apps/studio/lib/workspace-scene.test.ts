import { describe, expect, it } from "vitest";
import {
  resolveSceneId,
  sceneIdForRevision,
  sceneStartFrame,
} from "./workspace-scene";

describe("revision-scoped workspace scene selection", () => {
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };

  it("retains a scene by ID after reordering", () => {
    expect(resolveSceneId([c, b, a], "b")).toBe("b");
  });
  it("resolves a removed scene to an existing scene", () => {
    expect(resolveSceneId([c, a], "b")).toBe("c");
  });
  it("handles an empty or unselected draft", () => {
    expect(resolveSceneId([], "a")).toBeUndefined();
    expect(resolveSceneId([a, b], undefined)).toBe("a");
  });
  it("resolves unsaved inserted scenes against the local draft", () => {
    expect(resolveSceneId([a, b, c], "c")).toBe("c");
  });
  it("keeps selection only within its revision even when another revision reuses IDs", () => {
    const selected = { revisionId: "rev-1", sceneId: "b" };
    expect(sceneIdForRevision(selected, "rev-1")).toBe("b");
    expect(sceneIdForRevision(selected, "rev-2")).toBeUndefined();
    expect(sceneIdForRevision(selected, undefined)).toBeUndefined();
  });
  it("uses the actual measured scene start frame in preview", () => {
    const scenes = [
      { scene: a, startFrame: 0 },
      { scene: b, startFrame: 137 },
    ];
    expect(sceneStartFrame(scenes, "b")).toBe(137);
    expect(sceneStartFrame(scenes, "removed")).toBe(0);
    expect(sceneStartFrame([], "b")).toBe(0);
  });
});
