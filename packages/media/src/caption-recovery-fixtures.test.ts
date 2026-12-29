import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Scene } from "@framepilot/schemas";
import {
  captionRecoveryEvidence,
  makeCaptionRecovery,
} from "./caption-recovery.ts";
import type { CaptionRecord, CaptionSource } from "./caption-record.ts";
import { reviewMeasuredCaption } from "./caption-review.ts";

// Actual combined HOLD transcripts supplied by the owner; cue boundaries
// below are reconstructed for source tests, not the retained Mac timings.
const examples = [
  {
    id: "charge-02",
    approved: [
      "The fix starts before you send the request.",
      "Generate an idempotency key.",
      "When you retry, send the same key with the same payment details.",
    ],
    raw: [
      "The fix starts before you send a request.",
      "Generate and add the Importancy key.",
      "When you retry, send the same key with the same payment details.",
    ],
  },
  {
    id: "charge-06",
    approved: [
      "Two requests, one charge, within the provider’s documented retry guarantees.",
      "That is idempotency: repeat delivery without repeating the intended effect.",
    ],
    raw: [
      "To request one charge within the provider's documented retry guarantees,",
      "that is idempotency repeat delivery without repeating the intended effect.",
    ],
  },
];
describe("owner-reviewed Short recognition holds (reconstructed cue windows)", () => {
  it.each(examples)(
    "recovers $id only after explicit exact-script verification",
    ({ id, approved, raw }) => {
      const transcript = approved.join(" ");
      const source: CaptionSource = {
        sceneId: id,
        narrationHash: createHash("sha256").update(transcript).digest("hex"),
        transcript,
        language: "en-us",
        asset: {
          schemaVersion: 1,
          id: "audio",
          kind: "audio",
          mimeType: "audio/wav",
          sha256: "a".repeat(64),
          sizeBytes: 1000,
          durationMs: 12000,
          createdAt: "2026-12-29T22:00:00.000Z",
          provenance: {
            source: "generated",
            provider: "qwen3-tts-1.7b-base-4bit-mlx-v1",
          },
        },
      };
      const record: CaptionRecord = {
        schemaVersion: 1,
        sceneId: id,
        narrationHash: source.narrationHash,
        language: source.language,
        audioAssetId: source.asset.id,
        audioSha256: source.asset.sha256,
        audioDurationMs: 12000,
        provider: "whisper-cpp-base.en",
        cues: raw.map((text, i) => ({
          id: "cue-" + i,
          startMs: 4000 * i,
          endMs: 4000 * (i + 1),
          text,
        })),
      };
      const scene = {
        id,
        type: "diagram",
        narration: transcript,
        authoredMotion: {
          version: 1,
          anchors: [
            {
              type: "highlight",
              nodeId: "api",
              phrase: approved.slice(0, -1).join(" "),
            },
            { type: "highlight", nodeId: "api", phrase: approved.at(-1)! },
          ],
        },
      } as Scene;
      const input = { scene, sceneIndex: 1, source, record };
      expect(reviewMeasuredCaption(input, true).status).toBe("held");
      const { rawCues, ...evidence } = captionRecoveryEvidence(record, source);
      expect(rawCues).toEqual(record.cues);
      const receipt = makeCaptionRecovery("rev", record, source, {
        ...evidence,
        sceneId: id,
        confirmed: true,
        texts: approved,
      });
      const result = reviewMeasuredCaption(
        { ...input, recovery: { revisionId: "rev", receipt } },
        true,
      );
      expect(result.status).toBe("ready");
      if (result.status !== "ready") throw new Error("expected ready");
      expect(result.cues).toEqual(
        record.cues.map((cue, i) => ({ ...cue, text: approved[i] })),
      );
      expect(record.cues.map((cue) => cue.text)).toEqual(raw);
    },
  );
});
