import assert from "node:assert/strict";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  DOCUMENTARY_PACING_PROFILE_ID,
} from "@framepilot/schemas";
import { preflightGenerationPacing } from "./documentary-pacing.ts";

const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "What happens when you open a website",
  audience: "Curious adults and beginner software engineers",
  tone: "educational",
  language: "en",
  targetDurationSec: 900,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
});

// The original private paid qualification is sealed. Keep its non-inference
// asset preflight available without loading a credential or opening a database.
async function main() {
  assert.deepEqual(process.argv.slice(2), ["--preflight"]);
  process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING = "1";
  await preflightGenerationPacing(
    findWorkspaceRoot(),
    brief,
    DOCUMENTARY_PACING_PROFILE_ID,
    AbortSignal.timeout(30000),
  );
  console.log(
    JSON.stringify({
      status: "preflight-passed",
      targetDurationSec: brief.targetDurationSec,
      calibratedSpeechFilesVerified: true,
      requests: 0,
    }),
  );
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Private qualification failed.",
  );
  process.exitCode = 1;
});
