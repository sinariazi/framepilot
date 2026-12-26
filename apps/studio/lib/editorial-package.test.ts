import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  authoredIllustratedCues,
  CreateNativeVideoRequestSchema,
  IllustratedCompositionV1Schema,
} from "@framepilot/schemas";
import { reviewExternalDirection } from "./editorial-review-result";

const root = "content/the-human-paradox/overthinking-longform-v1/";
const read = (file: string) => readFileSync(root + file, "utf8");
const json = (file: string) => JSON.parse(read(file));

it("binds the external selection, motion and artwork to the authored request", () => {
  const receipt = json("authoring-receipt.json");
  const files = [
    "storyboard.json",
    "narration.md",
    "research.md",
    "scene-direction.json",
    "artwork-selection.json",
    "animation-direction.json",
  ];
  expect(Object.keys(receipt.fileSha256).sort()).toEqual(files.sort());
  for (const name of files)
    expect(createHash("sha256").update(read(name)).digest("hex"), name).toBe(
      receipt.fileSha256[name],
    );
  const raw = json("storyboard.json");
  const request = CreateNativeVideoRequestSchema.parse(raw);
  expect(request).toEqual(raw);
  expect(request.reference).toEqual(receipt.themeReference);
  expect(request.channelId).toBe(receipt.channelId);
  expect(request.authoredPacingProfileId).toBe(receipt.authoredPacingProfileId);
  const review = reviewExternalDirection(request);
  expect(review?.decisions).toHaveLength(29);
  const roster = json("scene-direction.json");
  expect(roster.runtimeSelection).toBe(false);
  const motion = json("animation-direction.json").scenes;
  const artwork = json("artwork-selection.json").scenes;
  const narration = read("narration.md").trim().split(/^## /m).slice(1);
  const scenes = request.authoredStoryboard!.scenes;
  for (const list of [roster.scenes, motion, artwork, narration])
    expect(list).toHaveLength(scenes.length);
  for (const [i, scene] of scenes.entries()) {
    if (scene.type !== "illustrated-composition") throw new Error(scene.id);
    const item = roster.scenes[i];
    expect(item.sceneId).toBe(scene.id);
    expect(narration[i]?.trim()).toBe(
      scene.id + " — " + item.title + "\n\n" + scene.narration,
    );
    for (const entry of [motion[i], artwork[i]]) {
      expect(entry.sceneId).toBe(scene.id);
      expect(entry.selectedCandidateId).toBe(item.selectedCandidateId);
    }
    expect(motion[i].direction).toEqual(scene.props.storybook?.direction);
    expect(motion[i].authoredCharacterActions).toEqual(
      scene.props.authoredCharacterActions,
    );
    const ids = new Set<string>();
    expect(item.candidates).toHaveLength(2);
    for (const candidate of item.candidates) {
      expect(candidate.candidateId).toBeTruthy();
      ids.add(candidate.candidateId);
      const props = IllustratedCompositionV1Schema.parse(candidate.props);
      expect(props).toEqual(candidate.props);
      if (candidate.candidateId === item.selectedCandidateId)
        expect(props).toEqual(scene.props);
      const actions = props.authoredCharacterActions!.actions;
      expect(actions[0]!.phrase).toBe(candidate.anchor);
      // Text resolution only. The Worker rechecks real measured captions.
      expect(
        authoredIllustratedCues(props, [
          { id: "text-check", text: scene.narration, startMs: 0, endMs: 1000 },
        ]),
      ).toHaveLength(actions.length);
    }
    expect(ids.size).toBe(2);
    expect(ids.has(item.selectedCandidateId)).toBe(true);
  }
});
