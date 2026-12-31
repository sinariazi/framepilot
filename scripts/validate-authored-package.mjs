#!/usr/bin/env node
// Read-only gate for new, explicitly sealed authored packages; never migrate old packages.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CreateNativeVideoRequestSchema } from "../packages/schemas/src/creator-native-theme.ts";

import { suggestNarrationReformulation } from "../packages/schemas/src/narration-reformulation.ts";
import { speechAuthoringAdvisories } from "../packages/media/src/speech-segment-plan.ts";

const files = [
  "animation-direction.json", "artwork-selection.json", "authoring-receipt.json",
  "narration.md", "research.md", "scene-direction.json", "storyboard.json",
];
const [root] = process.argv.slice(2);
assert(root && process.argv.length === 3, "Usage: node --experimental-strip-types scripts/validate-authored-package.mjs DIRECTORY");
const read = (name) => readFileSync(join(root, name));
const json = (name) => JSON.parse(read(name).toString("utf8"));
const equal = (actual, expected, message) => assert(isDeepStrictEqual(actual, expected), message);

equal(readdirSync(root).sort(), files, "Expected exactly seven production files");
for (const name of files) {
  const stat = lstatSync(join(root, name));
  assert(stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= 2 * 1024 * 1024, `Invalid file: ${name}`);
}
const receipt = json("authoring-receipt.json");
assert.equal(receipt.authoringGateVersion, 1, "New package must declare authoringGateVersion 1; do not retrofit historical packages");
equal(Object.keys(receipt.fileSha256).sort(), files.filter((n) => n !== "authoring-receipt.json"), "Incomplete payload hashes");
for (const [name, expected] of Object.entries(receipt.fileSha256)) {
  assert.equal(createHash("sha256").update(read(name)).digest("hex"), expected, `Checksum mismatch: ${name}`);
}
const request = CreateNativeVideoRequestSchema.parse(json("storyboard.json"));
const board = request.authoredStoryboard;
assert(board, "Missing authored storyboard");
const scenes = board.scenes;
assert.equal(new Set(scenes.map((s) => s.id)).size, scenes.length, "Duplicate scene ID");
assert.equal(Math.round(scenes.reduce((n, s) => n + s.estimatedDurationSec, 0) * 10), Math.round(request.brief.targetDurationSec * 10), "Duration sum");
equal(request.reference, receipt.channel.theme, "Receipt theme mismatch");
assert.equal(request.channelId, receipt.channel.id, "Receipt channel mismatch");
assert.equal(request.authoredPacingProfileId, receipt.channel.authoredPacingProfileId, "Receipt narration profile mismatch");
const words = (value) => [...new Intl.Segmenter("en", { granularity: "word" }).segment(value)].filter((w) => w.isWordLike).map((w) => w.segment.toLocaleLowerCase("en"));
const byId = (name) => {
  const rows = json(name);
  assert(Array.isArray(rows), `Expected scene array: ${name}`);
  const map = new Map(rows.map((row) => [row.sceneId, row]));
  equal([...map.keys()].sort(), scenes.map((s) => s.id).sort(), `Scene coverage mismatch: ${name}`);
  assert.equal(rows.length, map.size, `Duplicate sidecar scene: ${name}`);
  return map;
};
const directions = byId("scene-direction.json");
const artworks = byId("artwork-selection.json");
const animations = byId("animation-direction.json");
const narration = read("narration.md").toString("utf8");
let position = 0;
let totalWords = 0;
let longestGapWords = 0;
const speechAdvisories = [];
const speechReformulations = [];
for (const scene of scenes) {
  const prefix = `${scene.id}: `;
  const start = narration.indexOf(scene.narration, position);
  assert(start >= position, prefix + "Narration missing or out of order");
  position = start + scene.narration.length;
  const spoken = words(scene.narration);
  for (const advisory of speechAuthoringAdvisories(scene.narration)) speechAdvisories.push({ sceneId: scene.id, advisory });
  const proposal = suggestNarrationReformulation(scene);
  if (proposal) speechReformulations.push({ sceneId: scene.id, ...proposal });
  totalWords += spoken.length;
  const dir = directions.get(scene.id);
  const art = artworks.get(scene.id);
  const anim = animations.get(scene.id);
  assert(dir.candidates.some((c) => c.id === dir.selectedCandidate && c.selection === "selected"), prefix + "Missing selected candidate");
  assert(dir.openingState && dir.finalState && dir.readHoldRationale, prefix + "Missing opening/final state or hold rationale");
  equal(anim.authoredMotion, scene.authoredMotion, prefix + "Motion sidecar drift");
  equal(anim.executableDetail, scene.conceptualDetail, prefix + "Detail sidecar drift");
  const detail = scene.conceptualDetail;
  assert(detail, prefix + "This gate covers composed conceptual packages only");
  const phases = detail.phases ?? detail.steps;
  assert(Array.isArray(phases) && phases.length > 0, prefix + "Unsupported phase contract");
  equal(dir.progression.map((p) => p.phrase), phases.map((p) => p.phrase), prefix + "Direction anchor drift");
  equal(scene.authoredMotion.anchors.map((p) => p.phrase), phases.map((p) => p.phrase), prefix + "Motion anchor drift");
  equal(art.selections.map(({ nodeId, assetId, sha256 }) => ({ nodeId, assetId, sha256 })), scene.actorArtwork.nodes, prefix + "Artwork sidecar drift");
  let previousEnd = 0;
  let previousStart = 0;
  for (const phase of phases) {
    const anchor = words(phase.phrase);
    const matches = [];
    for (let i = 0; i <= spoken.length - anchor.length; i++) {
      if (anchor.every((word, j) => word === spoken[i + j])) matches.push(i);
    }
    assert(anchor.length && matches.length === 1 && matches[0] >= previousEnd, prefix + `Ambiguous/overlapping/out-of-order anchor: ${phase.phrase}`);
    longestGapWords = Math.max(longestGapWords, matches[0] - previousStart);
    previousStart = matches[0];
    previousEnd = matches[0] + anchor.length;
  }
  longestGapWords = Math.max(longestGapWords, spoken.length - previousStart);
}
assert.equal(totalWords, receipt.checks.canonicalSpokenWordCount, "Receipt word count mismatch");
console.log(JSON.stringify({ status: "PASS", scenes: scenes.length, totalWords, longestPlannedAnchorGapWords: longestGapWords, speechAdvisories, speechReformulations, note: "Source-only gate; gap is a review advisory, not measured seconds or editorial approval." }, null, 2));
