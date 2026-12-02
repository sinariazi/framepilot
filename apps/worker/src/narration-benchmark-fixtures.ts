import { wordCount } from "@framepilot/ai";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  narrationCorrectionBounds,
} from "@framepilot/schemas";

export const benchmarkCases = [
  {
    id: "compound-shorten",
    topic: "Annual compound interest",
    narration:
      "If you deposit one hundred euros at ten percent annual compound interest, with no deposits or withdrawals, your balance after two years is one hundred twenty one euros.",
    direction: "shorten",
    review:
      "Preserve initial 100 euros, annual 10 percent compounding, two years, final 121 euros, and the no-additional-transactions assumption. Do not confuse simple interest with compound interest.",
  },
  {
    id: "procedure-shorten",
    topic: "Testing a backup",
    narration:
      "Before relying on a backup, restore it into a separate test environment, compare the recovered files against trusted checksums, and verify that the application can actually read the recovered data.",
    direction: "shorten",
    review:
      "Retain isolated restoration, checksum comparison and application readback before reliance. Do not imply that checksums alone establish recoverability.",
  },
  {
    id: "qualifier-expand",
    topic: "Correlation and causation",
    narration:
      "Correlation alone does not establish causation because other variables may influence both measurements.",
    direction: "expand",
    review:
      "Retain the qualifier alone, the possibility of confounding, and the distinction between association and causation. No invented statistics or unsupported causal claims.",
  },
  {
    id: "concept-expand",
    topic: "Database transactions",
    narration:
      "An atomic transaction commits all its changes together or rolls them back if it fails.",
    direction: "expand",
    review:
      "Preserve all-or-nothing transaction semantics. Do not claim atomicity alone provides isolation, durability, or universal rollback of external side effects.",
  },
] as const;

export function benchmarkInput(
  fixture: (typeof benchmarkCases)[number],
  measuredAudioMs: number,
) {
  const format = { width: 1920, height: 1080, fps: 30 };
  const brief = CreativeBriefSchema.parse({
    schemaVersion: 1,
    topic: fixture.topic,
    audience: "Adults learning the concept",
    tone: "educational",
    language: "en",
    targetDurationSec: 30,
    format,
    themeId: "minimal-ink",
    instructions:
      "Preserve the stated facts and qualifiers. Do not invent claims.",
  });
  const storyboard = StoryboardSchema.parse({
    schemaVersion: 1,
    title: fixture.topic,
    format,
    themeId: brief.themeId,
    scenes: [
      {
        id: "intro",
        type: "typography",
        estimatedDurationSec: 15,
        narration: fixture.narration,
        props: { headline: fixture.topic, animation: "fade-up" },
      },
    ],
  });
  const words = wordCount(fixture.narration, brief.language);
  const bounds = narrationCorrectionBounds(words);
  const targetWords =
    fixture.direction === "shorten" ? bounds.minWords : bounds.maxWords;
  return { brief, storyboard, sceneId: "intro", measuredAudioMs, targetWords };
}
