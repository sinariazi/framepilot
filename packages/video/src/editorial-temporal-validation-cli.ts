import { readFileSync } from "node:fs";
import {
  IllustratedCompositionV1Schema,
  authoredIllustratedCues,
} from "@framepilot/schemas";
import { inspectEditorialTiming } from "./editorial-temporal-validation.ts";
const input = JSON.parse(readFileSync(process.argv[2]!, "utf8"));
if (process.argv[3] === "--binding") {
  console.log(
    JSON.stringify(
      inspectEditorialTiming(input.source ?? input, "unverified-binding"),
    ),
  );
} else {
  const composition = IllustratedCompositionV1Schema.parse(input.composition);
  const actions = composition.authoredCharacterActions?.actions ?? [];
  const fps = input.format.fps;
  const durationInFrames = input.frames;
  const audioDurationMs = Math.floor((durationInFrames * 1000) / fps);
  const captions = actions.map((action, i) => ({
    id: `cue-${i}`,
    text: action.phrase,
    startMs: Math.floor(((i + 1) * audioDurationMs) / (actions.length + 2)),
    endMs: Math.floor(((i + 2) * audioDurationMs) / (actions.length + 2)),
  }));
  console.log(
    JSON.stringify(
      inspectEditorialTiming(
        {
          version: 1,
          revisionId: "qualification",
          sceneId: "qualification",
          audioAssetId: "synthetic",
          audioSha256: "0".repeat(64),
          audioDurationMs,
          captions,
          fps,
          durationInFrames,
          composition,
          cues: authoredIllustratedCues(composition, captions),
        },
        "synthetic",
      ),
    ),
  );
}
