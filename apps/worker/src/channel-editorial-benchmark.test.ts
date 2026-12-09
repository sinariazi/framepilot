import { describe, expect, it } from "vitest";
import {
  compileBenchmarkScene,
  editorialBenchmarkVideos,
} from "./channel-editorial-benchmark-fixtures.ts";
import {
  compileChannelSemanticPlanV1,
  compileChannelSemanticChoreographyV1,
  compileChannelEditorialLayoutV1,
  type VisualPlanningSourceV1,
} from "@framepilot/schemas";
import { scenePcm } from "../../cli/src/modular-render.ts";

function sourceFor(
  scene: (typeof editorialBenchmarkVideos)[number]["scenes"][number],
): VisualPlanningSourceV1 {
  const captions = scene.cues.map(({ id, text }, i) => ({
    id,
    text,
    startMs: i * 3000,
    endMs: (i + 1) * 3000,
  }));
  return {
    version: 1,
    revisionId: "benchmark-test",
    sceneId: scene.id,
    audioAssetId: "fixture",
    audioSha256: "a".repeat(64),
    audioDurationMs: captions.length * 3000,
    durationInFrames: captions.length * 90,
    fps: 30,
    captions,
  };
}
describe("authored multi-scene editorial benchmark", () => {
  for (const video of editorialBenchmarkVideos) {
    it("validates all measured scenes for " + video.id, () => {
      expect(video.scenes).toHaveLength(3);
      for (const scene of video.scenes) {
        const source = sourceFor(scene);
        expect(source.captions.every((cue) => cue.text.length <= 120)).toBe(
          true,
        );
        const props = compileBenchmarkScene(video, scene, source);
        expect(props.profile.theme.id).toBe(video.id);
        const compiled = compileChannelSemanticPlanV1(
          props.profile,
          props.reference,
          props.source,
          props.plan,
        );
        const motion = compileChannelSemanticChoreographyV1(
          compiled,
          props.choreography,
        );
        const track = compileChannelEditorialLayoutV1(
          compiled,
          motion,
          props.layoutTrack,
        );
        for (const [i, cue] of scene.cues.entries()) {
          expect(track.at(i * 90)?.layout ?? "default").toBe(cue.layout);
          expect(motion.at(i * 90).shot).toBe(cue.shot?.shot ?? "wide");
        }
        expect(() =>
          compileBenchmarkScene(video, scene, {
            ...source,
            captions: source.captions.map((cue, i) =>
              i === 0 ? { ...cue, text: "changed narration" } : cue,
            ),
          }),
        ).toThrow(/caption sequence/);
      }
    });
  }
  it("covers every relationship family without altering either profile", () => {
    const all = editorialBenchmarkVideos.flatMap((video) =>
      video.scenes.flatMap((scene) => scene.cues.map((cue) => cue.layout)),
    );
    expect(new Set(all)).toEqual(
      new Set([
        "default",
        "comparison",
        "cause-effect",
        "feedback-loop",
        "internal-mechanism",
        "character-story",
      ]),
    );
    expect(
      editorialBenchmarkVideos.flatMap((video) =>
        video.scenes.filter((scene) => scene.reusePsychology),
      ),
    ).toHaveLength(1);
    expect(typeof scenePcm).toBe("function");
  });
});
