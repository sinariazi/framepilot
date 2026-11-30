import { describe, expect, it } from "vitest";
import type {
  RevisionDetailResponse,
  VideoManifest,
} from "@framepilot/schemas";
import { newScene } from "./storyboard-editor";
import { compareMeasuredRevisions } from "./duration-comparison";

const a = newScene("a", "typography", "Original narration.");
const b = newScene("b", "typography", "Unchanged narration.");
const revised = { ...a, narration: "New narration." };
const format = { width: 1920, height: 1080, fps: 30 } as const;
const cue = [{ id: "cue", startMs: 0, endMs: 500, text: "Caption" }];
const scene = (
  scene: typeof a,
  audioAssetId: string,
  audioDurationMs: number,
) => ({ scene, audioAssetId, audioDurationMs, captions: cue });
const before = {
  id: "old",
  projectId: "project",
  revisionId: "parent",
  format,
  durationInFrames: 1200,
  scenes: [scene(a, "audio-a", 20000), scene(b, "audio-b", 19000)],
} as VideoManifest;
const after = {
  ...before,
  id: "new",
  revisionId: "child",
  durationInFrames: 930,
  scenes: [scene(revised, "audio-new", 11000), scene(b, "audio-b", 19000)],
} as VideoManifest;
function state(
  manifest: VideoManifest,
  sourceRevisionId: string | null,
): RevisionDetailResponse {
  return {
    revision: {
      id: manifest.revisionId,
      projectId: manifest.projectId,
      status: "approved",
      brief: { targetDurationSec: 30, language: "en" },
      storyboard: { scenes: manifest.scenes.map((entry) => entry.scene) },
    },
    media: { status: "completed" },
    manifestId: manifest.id,
    sourceRevisionId,
    narrationSettings: { voiceId: "af_heart", speed: 1.15 },
  } as RevisionDetailResponse;
}
const parent = state(before, null),
  current = state(after, "parent");
describe("measured revision comparison", () => {
  it("compares actual frame duration and observed unchanged scene reuse", () => {
    const result = compareMeasuredRevisions(parent, before, current, after)!;
    expect(result.before.timelineSec).toBe(40);
    expect(result.after.timelineSec).toBe(31);
    expect(result.improvementSec).toBe(9);
    expect(result.after.status).toBe("within");
    expect(result).toMatchObject({
      unchangedScenes: 1,
      reusedAudio: 1,
      identicalCaptions: 1,
    });
    expect(result.scenes[0]).toMatchObject({
      unchangedNarration: false,
      sameAudio: false,
    });
  });
  it("rejects unrelated, stale or unapproved source snapshots", () => {
    expect(
      compareMeasuredRevisions(
        parent,
        before,
        { ...current, sourceRevisionId: "other" },
        after,
      ),
    ).toBeNull();
    expect(
      compareMeasuredRevisions(
        { ...parent, manifestId: "stale" },
        before,
        current,
        after,
      ),
    ).toBeNull();
    expect(
      compareMeasuredRevisions(
        parent,
        before,
        { ...current, revision: { ...current.revision, status: "draft" } },
        after,
      ),
    ).toBeNull();
  });
  it("does not claim improvement when voice or speed differs", () => {
    const result = compareMeasuredRevisions(
      parent,
      before,
      { ...current, narrationSettings: { voiceId: "af_sarah", speed: 1 } },
      after,
    )!;
    expect(result.comparable).toBe(false);
    expect(result.improvementSec).toBeNull();
  });
  it("distinguishes identical audio from edited captions", () => {
    const edited = {
      ...after,
      scenes: [
        after.scenes[0]!,
        { ...after.scenes[1]!, captions: [{ ...cue[0]!, text: "Edited" }] },
      ],
    };
    expect(
      compareMeasuredRevisions(parent, before, current, edited),
    ).toMatchObject({
      unchangedScenes: 1,
      reusedAudio: 1,
      identicalCaptions: 0,
    });
  });
  it("does not mistake a different asset with the same captions for reuse", () => {
    const regenerated = {
      ...after,
      scenes: [
        after.scenes[0]!,
        { ...after.scenes[1]!, audioAssetId: "new-b" },
      ],
    };
    expect(
      compareMeasuredRevisions(parent, before, current, regenerated),
    ).toMatchObject({
      unchangedScenes: 1,
      reusedAudio: 0,
      identicalCaptions: 0,
    });
  });
});
