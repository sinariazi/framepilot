import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CaptionRecoveryRequestSchema } from "@framepilot/schemas";
import {
  captionRecoveryEvidence,
  makeCaptionRecovery,
  verifyCaptionRecovery,
  readCaptionRecovery,
  saveCaptionRecovery,
  hasCaptionRecovery,
} from "./caption-recovery.ts";
import { reviewMeasuredCaptionBatch } from "./caption-review.ts";
import type { Scene } from "@framepilot/schemas";
import { resolveCaptionAnchors } from "@framepilot/schemas";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { reconcileCaptionRecord } from "./caption-reconciliation.ts";
import type { CaptionSource, CaptionRecord } from "./caption-record.ts";
import {
  WhisperCaptionProvider,
  WHISPER_ID,
  WHISPER_SMALL_ID,
} from "./whisper.ts";

function fixture(transcript: string, texts: string[], times?: number[]) {
  const asset = {
    schemaVersion: 1 as const,
    id: "audio",
    kind: "audio" as const,
    mimeType: "audio/wav" as const,
    sha256: "a".repeat(64),
    sizeBytes: 1000,
    createdAt: "2026-12-13T23:17:33.309Z",
    durationMs: 17278,
    provenance: { source: "generated" as const, provider: "kokoro-onnx-v1.0" },
  };
  const source: CaptionSource = {
    sceneId: "example",
    narrationHash: createHash("sha256").update(transcript).digest("hex"),
    language: "en-us",
    asset,
    transcript,
  };
  const record: CaptionRecord = {
    schemaVersion: 1,
    sceneId: source.sceneId,
    narrationHash: source.narrationHash,
    language: source.language,
    audioAssetId: asset.id,
    audioSha256: asset.sha256,
    audioDurationMs: asset.durationMs,
    provider: "whisper-cpp-base.en",
    cues: texts.map((text, i) => ({
      id: "cue-" + (i + 1),
      startMs: times?.[i] ?? i * 1000,
      endMs: times?.[i + 1] ?? (i + 1) * 1000,
      text,
    })),
  };
  return { source, record };
}
describe("bounded script-grounded caption reconciliation", () => {
  it.each(["kokoro-onnx-v1.0", "qwen3-tts-1.7b-base-4bit-mlx-v1"])(
    "reconciles verified narration from %s without changing timing",
    (provider) => {
      const { source, record } = fixture("Small habits matter.", [
        "Small habit matter.",
      ]);
      source.asset.provenance = { source: "generated", provider };
      const before = structuredClone(record);
      const result = reconcileCaptionRecord(record, source);
      expect(result.raw).toEqual(before);
      expect(result.corrected.cues).toEqual([
        { ...before.cues[0], text: source.transcript },
      ]);
      expect(result.timingChanged).toBe(false);
      expect(result.reviewRequired).toBe(true);
    },
  );

  it("rejects unknown narration providers", () => {
    const { source, record } = fixture("Small habits matter.", [
      "Small habits matter.",
    ]);
    source.asset.provenance = {
      source: "generated",
      provider: "unverified",
    };
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });

  it("preserves numerical protection for Qwen narration", () => {
    const { source, record } = fixture("The service returns 5 records.", [
      "The service returns 6 records.",
    ]);
    source.asset.provenance = {
      source: "generated",
      provider: "qwen3-tts-1.7b-base-4bit-mlx-v1",
    };
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });

  it("reconciles all four actual technical caption errors with identical measured anchors", () => {
    const script =
      "Imagine a user requests a profile. The service checks Redis and finds a miss. It then queries the database, retrieves the record, populates the cache, and returns the data. Subsequent requests for that same profile will result in a cache hit, bypassing the database entirely.";
    const { source, record } = fixture(
      script,
      [
        "Imagine a user request a profile.",
        "The service checks Ritties and finds a miss.",
        "It then queers the database, retrieves the record,",
        "populates the cache, and returns the data.",
        "Subsequent requests for that same profile",
        "will result in a cache hit by passing the database entirely.",
      ],
      [0, 2600, 5260, 8260, 11240, 13520, 16780],
    );
    const before = structuredClone(record);
    const result = reconcileCaptionRecord(record, source);
    expect(result.raw).toEqual(before);
    expect(record).toEqual(before);
    expect(result.changes.map((c) => c.cueId)).toEqual([
      "cue-1",
      "cue-2",
      "cue-3",
      "cue-6",
    ]);
    expect(result.corrected.cues.map((c) => c.text).join(" ")).toBe(script);
    expect(
      result.corrected.cues.map(({ id, startMs, endMs }) => ({
        id,
        startMs,
        endMs,
      })),
    ).toEqual(
      record.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
    );
    expect(result.reviewRequired).toBe(true);
  });
  it.each([
    [
      "The broker may redeliver the message after recovery.",
      "The broker may re-deliver the message after recovery.",
    ],
    [
      "A database check followed by an independent write is vulnerable to races.",
      "A database check followed by an independent right is vulnerable to races.",
    ],
    [
      "If a payment API supports idempotency, send the same operation key.",
      "If a payment API supports idenpotency, send the same operation key.",
    ],
    [
      "The broker may offer delayed delivery.",
      "The broker may offer delay delivery.",
    ],
    [
      "A dead letter queue is valuable only if someone monitors it.",
      "A dead letter Q is valuable only if someone monitors it.",
    ],
  ])(
    "reconciles an observed documentary recognition error: %s",
    (script, raw) => {
      // Reconstructed single-cue fixtures, not actual measured cue boundaries.
      const { source, record } = fixture(script, [raw]);
      const before = structuredClone(record);
      const result = reconcileCaptionRecord(record, source);
      expect(result.corrected.cues).toEqual([
        { ...before.cues[0], text: script },
      ]);
      expect(record).toEqual(before);
      expect(result.timingChanged).toBe(false);
    },
  );
  it("handles ordinary nontechnical transcription errors", () => {
    const { source, record } = fixture(
      "Small habits matter. Keep going today.",
      ["Small habit matter.", "Keep going today."],
    );
    expect(reconcileCaptionRecord(record, source).changes).toEqual([
      {
        cueId: "cue-1",
        before: "Small habit matter.",
        after: "Small habits matter.",
      },
    ]);
  });
  it("retains already correct script text", () => {
    const { source, record } = fixture("Keep going. Stay focused.", [
      "Keep going.",
      "Stay focused.",
    ]);
    expect(reconcileCaptionRecord(record, source).changes).toEqual([]);
  });
  it("rejects unrelated transcript", () => {
    const { source, record } = fixture(
      "The database returns the requested record.",
      ["The train arrives at the station."],
    );
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });
  it("rejects missing sentence rather than distributing words into unrelated anchors", () => {
    const { source, record } = fixture(
      "The client sends a request. The service checks the cache. The database returns the record.",
      ["The client sends a request.", "The database returns the record."],
    );
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });
  it("refuses numerical or negation differences", () => {
    for (const [script, raw] of [
      ["The service returns 5 records.", "The service returns 6 records."],
      [
        "The cache does not contain the record.",
        "The cache does contain the record.",
      ],
    ]) {
      const { source, record } = fixture(script!, [raw!]);
      expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
    }
  });
  it("rejects the actual queue HTTP status mismatch without changing measured cues", () => {
    const phases = [
      "A client submits a request to the API.",
      "The API enqueues the job in the queue.",
      "The API returns 202 Accepted.",
      "The worker receives the job from the queue.",
      "The worker processes the job.",
    ];
    const raw = [...phases];
    raw[2] = "The API returns 200 to accept it.";
    const { source, record } = fixture(
      phases.join(" "),
      raw,
      [0, 2840, 5520, 8680, 11080, 12960],
    );
    source.asset.durationMs = 12969;
    record.audioDurationMs = 12969;
    const before = structuredClone(record);
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
    expect(record).toEqual(before);
  });
  it("keeps explicit Small provenance and numerical protection", () => {
    const options = {
      whisperPath: "whisper-cli",
      ffmpegPath: "ffmpeg",
      modelPath: "/tmp/model.bin",
    };
    expect(new WhisperCaptionProvider(options).id).toBe(WHISPER_ID);
    expect(
      new WhisperCaptionProvider({ ...options, modelVariant: "small.en" }).id,
    ).toBe(WHISPER_SMALL_ID);
    const { source, record } = fixture("The API returns 202 Accepted.", [
      "The API returns 202 accepted.",
    ]);
    record.provider = WHISPER_SMALL_ID;
    const result = reconcileCaptionRecord(record, source);
    expect(result.raw).toEqual(record);
    expect(result.corrected.provider).toBe(
      WHISPER_SMALL_ID + "+script-reconcile-v1",
    );
    expect(result.corrected.cues).toEqual([
      { ...record.cues[0], text: source.transcript },
    ]);
    expect(result.timingChanged).toBe(false);
    record.cues[0]!.text = "The API returns 200 to accept it.";
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
    record.provider = "unverified";
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });
  it("rejects tied repeated-word partitions", () => {
    const { source, record } = fixture(
      "The client sends the the the and returns data.",
      ["The client sends the the", "the the and returns data."],
    );
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/ambiguous/);
  });
  it("rejects stale script and non-synthesized audio", () => {
    const { source, record } = fixture("Small habits matter.", [
      "Small habits matter.",
    ]);
    expect(() =>
      reconcileCaptionRecord(record, { ...source, transcript: "Changed." }),
    ).toThrow(/fingerprint/);
    expect(() =>
      reconcileCaptionRecord(record, {
        ...source,
        asset: { ...source.asset, provenance: { source: "imported" } },
      }),
    ).toThrow(/HOLD/);
  });
});

describe("exact English cardinal renderings", () => {
  it("restores the observed round robin transcript with reconstructed cue boundaries", () => {
    const script =
      "The first request goes to server one, the second to server two, and the third to server three. Then the cycle repeats. That's round robin. With equal weights and all three servers available, thirty requests divide neatly into ten apiece. What did each request cost?";
    const { source, record } = fixture(script, [
      "The first request goes to Server 1,",
      "the second to Server 2, and the third to Server 3.",
      "Then the cycle repeats. That's Round Robin.",
      "With equal weights and all three servers available,",
      "30 requests divide neatly into 10 apiece.",
      "What did each request cost?",
    ]);
    const before = structuredClone(record);
    const result = reconcileCaptionRecord(record, source);
    expect(result.corrected.cues.map((c) => c.text).join(" ")).toBe(script);
    expect(
      result.corrected.cues.map(({ id, startMs, endMs }) => [
        id,
        startMs,
        endMs,
      ]),
    ).toEqual(
      before.cues.map(({ id, startMs, endMs }) => [id, startMs, endMs]),
    );
    expect(record).toEqual(before);
    expect(result.raw).toEqual(before);
    expect(result.reviewRequired).toBe(true);
  });
  it.each([
    ["Wait nine hundred and ten milliseconds.", "Wait 910 milliseconds."],
    ["Two hundred forty orders arrived.", "240 orders arrived."],
    ["One thousand people waited.", "1,000 people waited."],
    ["The room has ninety five seats.", "The room has 95 seats."],
  ])("matches only the equivalent amount in %s", (script, raw) => {
    const { source, record } = fixture(script, [raw]);
    expect(reconcileCaptionRecord(record, source).corrected.cues[0]?.text).toBe(
      script,
    );
  });
  it.each([
    "31",
    "3",
    "030",
    "30.0",
    "-30",
    "+30",
    "30%",
    "30th",
    "3,0",
    "30 or 40",
    "not 30",
    "30 more",
    "300",
  ])("rejects a conflicting or unsupported expression %s", (value) => {
    const { source, record } = fixture(
      "The service accepted thirty requests.",
      ["The service accepted " + value + " requests."],
    );
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });
});

describe("protocol versions in measured English cues", () => {
  it("restores only the protocol spelling and keeps measured animation anchors", () => {
    const script =
      "Consider HTTP two. One connection can carry several overlapping streams. Picture a browser loading a seating map, checking prices and fetching availability together. A connection counter can show one while three requests are in progress.";
    const { source, record } = fixture(
      script,
      [
        "Consider HTTP/2.",
        "One connection can carry several overlapping streams.",
        "Picture a browser loading a seating map,",
        "checking prices and fetching availability together.",
        "A connection counter can show one",
        "while three requests are in progress.",
      ],
      [0, 2320, 5640, 8000, 11200, 13200, 15140],
    );
    const before = structuredClone(record);
    const result = reconcileCaptionRecord(record, source);
    expect(record).toEqual(before);
    expect(result.raw).toEqual(before);
    const expected = structuredClone(before.cues);
    expected[0]!.text = "Consider HTTP two.";
    expect(result.corrected.cues).toEqual(expected);
    expect(result.timingChanged).toBe(false);
    expect(result.reviewRequired).toBe(true);
    expect(
      resolveCaptionAnchors(result.corrected.cues, [
        { type: "highlight", nodeId: "proxy", phrase: "One connection" },
        { type: "highlight", nodeId: "server", phrase: "a seating map" },
      ]).map((c) => c.startCaptionId),
    ).toEqual(["cue-2", "cue-3"]);
  });
  it.each([
    ["HTTP2", "two"],
    ["HTTP 2", "two"],
    ["HTTP 2.0", "two"],
    ["HTTP/2.0", "two"],
    ["http/3", "three"],
    ["HTTP3", "three"],
  ])("accepts %s with matching context", (form, n) => {
    const { source, record } = fixture("Use HTTP " + n + " for two requests.", [
      "Use " + form + " for 2 requests.",
    ]);
    expect(reconcileCaptionRecord(record, source).corrected.cues[0]?.text).toBe(
      source.transcript,
    );
  });
  it.each([
    "HTTP/3",
    "HTTP/2.1",
    "HTTP/1.1",
    "HTTPS/2",
    "HTTP/02",
    "HTTP/2-beta",
    "HTTP/2%",
    "HTTP/2/3",
    "HTTP -2",
    "HTTP 2.5",
    "not HTTP/2",
    "HTTP/2 with 3 retries",
  ])("rejects changed meaning or unsupported notation %s", (form) => {
    const { source, record } = fixture("Use HTTP two.", ["Use " + form + "."]);
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });
});

describe("shared semantic comparison across mixed numbers and words", () => {
  it.each([
    ["Imagine a hundred requests.", "Imagine 100 requests."],
    [
      "The average is just a hundred and eighteen milliseconds, a time nobody actually experienced.",
      "The average is just 118 milliseconds, a time nobody actually experienced.",
    ],
    ["The room has ninety five seats.", "The room has ninety-five seats."],
    ["A thousand browsers retry together.", "1,000 browsers retry together."],
    ["Requests took one point five milliseconds.", "Requests took 1.5ms."],
    ["The threshold is thirty percent loaded.", "The threshold is 30% loaded."],
    [
      "The service accepts two hundred requests per second.",
      "The service accepts 200 requests/s.",
    ],
    [
      "The server returns 202 accepted after one second.",
      "The server returns 202 Accepted after 1 second.",
    ],
    [
      "The service returns 202 Accepted.",
      "The service returns two hundred and two accepted.",
    ],
    [
      "The service received 100 requests after checking the cache.",
      "The service received one hundred requests after check the cache.",
    ],
    [
      "The cluster received one million two hundred thousand requests.",
      "The cluster received 1,200,000 requests.",
    ],
  ])("aligns %s", (script, raw) => {
    const { source, record } = fixture(script, [raw]);
    const before = structuredClone(record);
    const result = reconcileCaptionRecord(record, source);
    expect(result.corrected.cues).toEqual([
      { ...before.cues[0], text: script },
    ]);
    expect(result.raw).toEqual(before);
    expect(record).toEqual(before);
  });
  it.each([
    ["We accepted a hundred requests.", "We accepted a thousand requests."],
    [
      "The average is one hundred twenty milliseconds.",
      "The average is one hundred twenty seconds.",
    ],
    [
      "The threshold is thirty percent loaded.",
      "The threshold is thirty loaded.",
    ],
    ["The delay is one point five seconds.", "The delay is 1.6 seconds."],
    ["The response is 202 Accepted.", "The response is two hundred accepted."],
    [
      "The server receives one and three requests.",
      "The server receives thirteen requests.",
    ],
    [
      "The server receives one hundred and three requests.",
      "The server receives 100 and 3 requests.",
    ],
    ["We are not losing ten requests.", "We are losing 10 requests."],
    ["We accepted a hundred requests.", "We accepted -100 requests."],
    [
      "We accepted a hundred requests.",
      "We accepted minus one hundred requests.",
    ],
    [
      "The total was ninety five requests.",
      "The total was ninety, five requests.",
    ],
    [
      "The total was one hundred and three requests.",
      "The total was one hundred, and three requests.",
    ],
  ])("rejects a changed protected meaning: %s", (script, raw) => {
    const { source, record } = fixture(script, [raw]);
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });
});

describe("protected fold multiplier equivalence", () => {
  it("reconciles the observed Michael cache versus replica transcript", () => {
    const script =
      "Suppose the remote miss takes one hundred milliseconds. The local replica takes one millisecond. That's a hundredfold latency difference in this hypothetical example.";
    // The production transcript is known; cue boundaries here are reconstructed.
    const { source, record } = fixture(
      script,
      [
        "Suppose the remote miss takes 100 milliseconds.",
        "The local replica takes one millisecond.",
        "That's a 100-fold latency difference in this hypothetical example.",
      ],
      [0, 4000, 8000, 14000],
    );
    const before = structuredClone(record);
    const result = reconcileCaptionRecord(record, source);
    expect(result.corrected.cues.map((cue) => cue.text).join(" ")).toBe(script);
    expect(
      result.corrected.cues.map(({ id, startMs, endMs }) => ({
        id,
        startMs,
        endMs,
      })),
    ).toEqual(
      before.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
    );
    expect(result.raw).toEqual(before);
    expect(record).toEqual(before);
    expect(result.editDistance).toBe(0);
    expect(result.timingChanged).toBe(false);
    expect(result.reviewRequired).toBe(true);
  });

  it.each([
    ["hundredfold", "100-fold"],
    ["hundred-fold", "100fold"],
    ["100-fold", "hundredfold"],
    ["twofold", "2-fold"],
    ["tenfold", "10fold"],
    ["thousandfold", "1000-fold"],
  ])("aligns exact multiplier spelling %s / %s", (approved, recognized) => {
    const script = `That is a ${approved} latency difference.`;
    const { source, record } = fixture(script, [
      `That is a ${recognized} latency difference.`,
    ]);
    const result = reconcileCaptionRecord(record, source);
    expect(result.corrected.cues[0]?.text).toBe(script);
    expect(result.editDistance).toBe(0);
  });

  it.each([
    "10-fold",
    "1000-fold",
    "hundred",
    "hundredth",
    "100",
    "100%",
    "-100-fold",
    "100.0-fold",
    "not hundredfold",
  ])("holds a changed or unsupported multiplier: %s", (recognized) => {
    const { source, record } = fixture(
      "That is a hundredfold latency difference.",
      [`That is a ${recognized} latency difference.`],
    );
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });
});

describe("directional networking homophone equivalence", () => {
  it.each([
    "A typical layer four balancer picks a destination.",
    "A typical layer 4 balancer picks a destination.",
    "A typical layer four load balancer picks a destination.",
  ])("recognizes the approved technical phrase %s", (script) => {
    const { source, record } = fixture(script, [
      script.replace(/layer (four|4)/, "layer for"),
    ]);
    const before = structuredClone(record);
    const result = reconcileCaptionRecord(record, source);
    expect(result.version).toBe("script-reconcile-v4");
    expect(result.corrected.cues).toEqual([
      { ...record.cues[0], text: script },
    ]);
    expect(result.raw).toEqual(before);
    expect(record).toEqual(before);
    expect(result.editDistance).toBe(0);
  });
  it.each([
    [
      "A typical layer five balancer picks a destination.",
      "A typical layer for balancer picks a destination.",
    ],
    [
      "A typical layer four balancer picks a destination.",
      "A typical layer seven balancer picks a destination.",
    ],
    [
      "A typical layer four balancer picks a destination.",
      "A typical layer, for balancer picks a destination.",
    ],
    [
      "A typical layer four balancer picks a destination.",
      "A typical layer for balancing picks a destination.",
    ],
    [
      "The server received four requests and returned a result.",
      "The server received for requests and returned a result.",
    ],
    [
      "The server receives four requests.",
      "The server receives five requests.",
    ],
    [
      "The system uses a layer for balancer configuration.",
      "The system uses a layer four balancer configuration.",
    ],
    [
      "The layer four balancer receives ten requests.",
      "The layer for balancer receives twelve requests.",
    ],
  ])("retains numeric and context protection: %s", (script, raw) => {
    const { source, record } = fixture(script, [raw]);
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
  });
  it("does not rewrite an ordinary approved preposition", () => {
    const script = "The system uses a layer for balancer configuration.";
    const { source, record } = fixture(script, [script]);
    expect(reconcileCaptionRecord(record, source).changes).toEqual([]);
  });
  it.each([
    ["A typical layer", "for balancer picks a destination."],
    ["A typical layer for", "balancer picks a destination."],
    ["A typical layer", "for", "balancer picks a destination."],
  ])(
    "supports unchanged cue boundaries across the technical phrase",
    (...raw) => {
      const script = "A typical layer four balancer picks a destination.";
      const { source, record } = fixture(script, raw);
      const result = reconcileCaptionRecord(record, source);
      expect(result.corrected.cues.map((c) => c.text).join(" ")).toBe(script);
      expect(
        result.corrected.cues.map(({ id, startMs, endMs }) => ({
          id,
          startMs,
          endMs,
        })),
      ).toEqual(
        record.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
      );
    },
  );
  it("reconciles the observed full scene 7 transcript and animation anchors with synthetic cue boundaries", () => {
    const script =
      "Could the balancer have sent Leo somewhere else? That depends on what it can see. A typical layer four balancer picks a destination for a new transport connection. Once that connection reaches server two, later messages on the same connection normally follow it. There may be no new routing decision when Leo clicks.";
    const { source, record } = fixture(script, [
      "Could the balancer have sent Leo somewhere else?",
      "That depends on what it can see.",
      "A typical layer for balancer picks a destination",
      "for a new transport connection.",
      "Once that connection reaches server two,",
      "later messages on the same connection normally follow it.",
      "There may be no new routing decision when Leo clicks.",
    ]);
    const result = reconcileCaptionRecord(record, source);
    expect(result.corrected.cues.map((c) => c.text).join(" ")).toBe(script);
    expect(
      resolveCaptionAnchors(result.corrected.cues, [
        {
          type: "highlight",
          nodeId: "lb",
          phrase: "a new transport connection",
        },
        { type: "highlight", nodeId: "b", phrase: "later messages" },
      ]).map((c) => c.startCaptionId),
    ).toEqual(["cue-4", "cue-6"]);
  });
});

it("reconciles the seven actual measured Load Balancing scene 19 cues and both anchors", () => {
  const script =
    "Here's why a single average can fool you. Imagine a hundred requests. Ninety finish in twenty milliseconds each. Ten take a full second each. The average is just a hundred and eighteen milliseconds, a time nobody actually experienced. Sort those requests from fastest to slowest. The one in position ninety five took a second.";
  const { source, record } = fixture(
    script,
    [
      "Here's why a single average can fool you.",
      "Imagine 100 requests, 90 finish in 20 milliseconds each,",
      "10 take a full second each.",
      "The average is just 118 milliseconds,",
      "a time nobody actually experienced.",
      "Sort those requests from fastest to slowest.",
      "The one in position 95 took a second.",
    ],
    [0, 2520, 7020, 9080, 12080, 14760, 17720, 20120],
  );
  // Use the last observed cue end as the synthetic fixture audio extent;
  // the actual source audio is independently verified on the owner's Mac.
  source.asset = { ...source.asset, durationMs: 20120 };
  record.audioDurationMs = 20120;
  const before = structuredClone(record);
  const result = reconcileCaptionRecord(record, source);
  expect(result.corrected.cues.map((c) => c.text).join(" ")).toBe(script);
  expect(result.raw).toEqual(before);
  expect(record).toEqual(before);
  expect(
    result.corrected.cues.map(({ id, startMs, endMs }) => ({
      id,
      startMs,
      endMs,
    })),
  ).toEqual(
    record.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
  );
  expect(
    resolveCaptionAnchors(result.corrected.cues, [
      { type: "highlight", nodeId: "lb", phrase: "Ninety finish" },
      { type: "highlight", nodeId: "b", phrase: "The average" },
    ]).map((c) => c.startCaptionId),
  ).toEqual(["cue-2", "cue-4"]);
});

it("reports every held scene across the batch and leaves later valid cues usable", () => {
  const inputs = [
    [
      "The response is two hundred and two accepted.",
      "The response is 200 accepted.",
    ],
    ["A hundred requests arrived.", "100 requests arrived."],
    ["Nothing arrived without approval.", "Nothing arrived with approval."],
    ["The server accepts five requests.", "The server accepts 5 requests."],
  ].map(([script, raw], i) => {
    const { source, record } = fixture(script!, [raw!]);
    return {
      scene: {
        id: "scene-" + i,
        narration: script,
        type: "typography",
      } as Scene,
      sceneIndex: i + 1,
      source,
      record,
    };
  });
  const before = structuredClone(inputs);
  const results = reviewMeasuredCaptionBatch(inputs, true);
  expect(results.map((x) => x.result.status)).toEqual([
    "held",
    "ready",
    "held",
    "ready",
  ]);
  expect(
    results.flatMap(({ result }) =>
      result.status === "held" ? [result.issue.sceneIndex] : [],
    ),
  ).toEqual([1, 3]);
  expect(inputs).toEqual(before);
});

it("reconciles an authored takeaway without changing raw cache-short cue timings", () => {
  const script =
    "Expiration helps limit stale entries, but races can still happen. Decide how much staleness your application can tolerate before choosing a cache policy.";
  // Observed recognition errors, reconstructed cue boundaries.
  const { source, record } = fixture(
    script,
    [
      "Exploration helps limit stale entries, but races can still",
      "happen.",
      "Decide how much staleness your application can tolerate before",
      "choosing a cash policy.",
    ],
    [0, 3800, 4400, 8300, 9800],
  );
  const input = {
    scene: { type: "quote", id: "example", narration: script } as Scene,
    sceneIndex: 6,
    source,
    record,
  };
  const before = structuredClone(record);
  const ordinary = reviewMeasuredCaptionBatch([input], false)[0]!.result;
  expect(ordinary.status).toBe("ready");
  if (ordinary.status !== "ready") throw Error("Unexpected hold");
  expect(ordinary.cues).toEqual(record.cues);
  const authored = reviewMeasuredCaptionBatch([input], true)[0]!.result;
  expect(authored.status).toBe("ready");
  if (authored.status !== "ready") throw Error(authored.issue.reason);
  expect(authored.cues.map((c) => c.text).join(" ")).toBe(script);
  expect(
    authored.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
  ).toEqual(
    record.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
  );
  expect(record).toEqual(before);
});

describe("measured lexical compound boundaries", () => {
  it("reconciles all nine actual monolith long scene 20 cues without changing their timing", () => {
    const script =
      "A saga organizes a workflow into local transactions and follow-up actions. An orchestrator can record which step has completed and decide what to do next. Another design lets services react to events, with no central workflow coordinator. Neither is a magic rollback: a compensating action has its own business meaning and failure behavior.";
    const { source, record } = fixture(
      script,
      [
        "Asaga organizes a workflow into local transactions and follow",
        "up actions.",
        "An orchestrator can record which step has completed and decide",
        "what to do next.",
        "Another design lets services react to events with no central",
        "workflow coordinator.",
        "Neither is a magic rollback.",
        "Accompensating action has its own business meaning and failure",
        "behavior.",
      ],
      [0, 4620, 5680, 9570, 11120, 15110, 17120, 19520, 23190, 23880],
    );
    // Exact reported record identity; no WAV was available in this test.
    source.sceneId = record.sceneId = "mono-long-20";
    source.asset.id = record.audioAssetId =
      "0032d3b5-b036-43bd-a4a3-445714fc17e1";
    source.asset.sha256 = record.audioSha256 =
      "f5c1f40891299bbe41afd2c188eb4786485d57112ab4bf2cb3fb47214ce358ec";
    source.asset.durationMs = 24135;
    record.audioDurationMs = 24135;
    source.language = record.language = "en";
    expect(source.narrationHash).toBe(
      "b6c5b228f4d3d4641e5984999ebadadd6349047382677cfabf708e88dabe5dfb",
    );
    const before = structuredClone(record);
    const result = reconcileCaptionRecord(record, source);
    expect(result.version).toBe("script-reconcile-v5");
    expect(result.raw).toEqual(before);
    expect(record).toEqual(before);
    expect(
      result.corrected.cues.map(({ id, startMs, endMs }) => ({
        id,
        startMs,
        endMs,
      })),
    ).toEqual(
      before.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
    );
    expect(result.corrected.cues[0]?.text).toBe(
      "A saga organizes a workflow into local transactions and follow-",
    );
    expect(result.corrected.cues[1]?.text).toBe("up actions.");
    expect(
      result.corrected.cues
        .map((c) => c.text)
        .join(" ")
        .replace("follow- up", "follow-up"),
    ).toBe(script);
    expect(result.timingChanged).toBe(false);
    expect(result.reviewRequired).toBe(true);
    const reviewed = reviewMeasuredCaptionBatch(
      [
        {
          scene: {
            id: source.sceneId,
            type: "quote",
            narration: script,
          } as Scene,
          sceneIndex: 20,
          source,
          record,
        },
      ],
      true,
    )[0]!.result;
    expect(reviewed.status).toBe("ready");
    if (reviewed.status !== "ready") throw Error(reviewed.issue.reason);
    expect(reviewed.reconciliation?.corrected.cues).toEqual(
      result.corrected.cues,
    );
    expect(record).toEqual(before);
    expect(
      resolveCaptionAnchors(result.corrected.cues, [
        {
          type: "highlight",
          nodeId: "order",
          phrase:
            "An orchestrator can record which step has completed and decide what to do next.",
        },
        {
          type: "highlight",
          nodeId: "order",
          phrase:
            "Another design lets services react to events, with no central workflow coordinator.",
        },
      ]),
    ).toEqual([
      {
        type: "highlight",
        nodeId: "order",
        startCaptionId: "cue-3",
        endCaptionId: "cue-4",
      },
      {
        type: "highlight",
        nodeId: "order",
        startCaptionId: "cue-5",
        endCaptionId: "cue-6",
      },
    ]);
  });
});

describe("shared cross-cue compound safety", () => {
  it.each([
    [
      "A long-term plan builds trust.",
      ["A long", "term plan builds trust."],
      ["A long-", "term plan builds trust."],
    ],
    [
      "Practice real-time feedback today.",
      ["Practice real", "time feedback today."],
      ["Practice real-", "time feedback today."],
    ],
    [
      "Build a long-term plan for twenty people.",
      ["Build a long", "term plan for 20 people."],
      ["Build a long-", "term plan for twenty people."],
    ],
    [
      "Make a follow-up visit and a long-term plan.",
      ["Make a follow", "up visit and a long", "term plan."],
      ["Make a follow-", "up visit and a long-", "term plan."],
    ],
  ] as const)(
    "reconciles an exact lexical split independently of topic: %s",
    (script, raw, expected) => {
      const { source, record } = fixture(script, [...raw]);
      const before = structuredClone(record);
      const result = reconcileCaptionRecord(record, source);
      expect(result.version).toBe("script-reconcile-v5");
      expect(result.corrected.cues.map((c) => c.text)).toEqual([...expected]);
      expect(result.raw).toEqual(before);
      expect(
        result.corrected.cues.map((c) => [c.id, c.startMs, c.endMs]),
      ).toEqual(before.cues.map((c) => [c.id, c.startMs, c.endMs]));
      expect(
        resolveCaptionAnchors(result.corrected.cues, [
          { type: "highlight", nodeId: "subject", phrase: script },
        ]),
      ).toEqual([
        {
          type: "highlight",
          nodeId: "subject",
          startCaptionId: "cue-1",
          endCaptionId: "cue-" + raw.length,
        },
      ]);
    },
  );
  it("preserves the original version for an unsplit compound", () => {
    const { source, record } = fixture("A long-term plan builds trust.", [
      "A long term plan builds trust.",
    ]);
    const result = reconcileCaptionRecord(record, source);
    expect(result.version).toBe("script-reconcile-v1");
    expect(result.corrected.cues[0]?.text).toBe(source.transcript);
  });
  it.each([
    ["A long-term plan builds trust.", ["A long", "range plan builds trust."]],
    ["A long-term plan is not safe.", ["A long", "term plan is safe."]],
    [
      "Build a long-term plan for twenty people.",
      ["Build a long", "term plan for 21 people."],
    ],
    ["Wait twenty-five seconds.", ["Wait twenty", "five seconds."]],
    ["The not-ready system waits.", ["The not", "ready system waits."]],
    ["Use a 100-fold increase.", ["Use a 100", "fold increase."]],
    ["A long-term plan builds trust.", ["A long.", "term plan builds trust."]],
  ] as const)(
    "retains holds for unsupported or conflicting splits: %s",
    (script, raw) => {
      const { source, record } = fixture(script, [...raw]);
      const before = structuredClone(record);
      expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
      expect(record).toEqual(before);
    },
  );
});

describe("script-grounded clock recognition", () => {
  const script =
    "At eleven forty, Alex is ready for bed. Then a message arrives from a friend: can we talk tomorrow? Suddenly, sleep has become an optional feature.";
  it.each(["1140", "11:40", "11.40"])(
    "reconciles clock notation %s without changing timing",
    (clock) => {
      const { source, record } = fixture(script, [
        `At ${clock}, Alex is ready for bed.`,
        "Then a message arrives from a friend. Can we talk tomorrow?",
        "Suddenly, sleep has become an optional feature.",
      ]);
      const before = structuredClone(record);
      const result = reconcileCaptionRecord(record, source);
      expect(result.version).toBe("script-reconcile-v6");
      expect(result.corrected.cues.map((c) => c.text).join(" ")).toBe(script);
      expect(result.raw).toEqual(before);
      expect(
        result.corrected.cues.map((c) => [c.id, c.startMs, c.endMs]),
      ).toEqual(before.cues.map((c) => [c.id, c.startMs, c.endMs]));
      expect(result.reviewRequired).toBe(true);
    },
  );
  it.each(["1240", "11:41", "1150", "11.41", "12.40", "11.50"])(
    "rejects incorrect clock %s",
    (clock) => {
      const { source, record } = fixture(script, [
        `At ${clock}, Alex is ready for bed.`,
        "Then a message arrives from a friend. Can we talk tomorrow?",
        "Suddenly, sleep has become an optional feature.",
      ]);
      expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
    },
  );
});

describe("exact measured recognition variants", () => {
  // Actual four held Kafka scenes: exact approved narration, raw cue texts,
  // measured boundaries and anchor phrases. Synthetic fixture asset identity;
  // audio bytes stay on the owner’s Mac.
  const cases = [
    {
      sceneId: "kafka-07",
      sceneNumber: 7,
      script:
        "Imagine three million incoming events per minute. In one hypothetical skewed case, all three million events go to the same partition. In a perfectly balanced split across our three partitions, each receives one million per minute. This is workload arithmetic, not a measured Kafka throughput benchmark. Hardware, replication, batch size and processing cost determine achievable capacity.",
      texts: [
        "Imagine 3 million incoming events per minute.",
        "In one hypothetical skewed case, all 3 million events go to the",
        "same partition.",
        "In a perfectly balanced split across our three partitions, each",
        "receives 1 million per minute.",
        "This is workload arithmetic, not a measured Kafka throughput",
        "benchmark.",
        "Hardware, replication, batch size, and processing cost",
        "determine achievable capacity.",
      ],
      times: [0, 3240, 7460, 8880, 12490, 14880, 18580, 19640, 23640, 25600],
      durationMs: 25897,
      anchors: [
        {
          type: "highlight",
          nodeId: "pzero",
          phrase: "all three million events",
        },
        {
          type: "highlight",
          nodeId: "pone",
          phrase: "a perfectly balanced split",
        },
      ],
    },
    {
      sceneId: "kafka-13",
      sceneNumber: 13,
      script:
        "Instead, configure the producer so it waits for the in sync replicas to acknowledge the append. In our simple picture, the leader and its eligible follower both have the record. The producer only then reports success. This is the all acknowledgements setting. The actual set of in sync replicas matters.",
      texts: [
        "Instead, configure the producer so it waits for the NSYNC",
        "replica to acknowledge the append.",
        "In our simple picture, the leader and its eligible follower",
        "both have the record.",
        "The producer only then reports success.",
        "This is the all-acknowledgement setting, the actual set of NSYNC",
        "replica matters.",
      ],
      times: [0, 3500, 6200, 9950, 11520, 14720, 18660, 19960],
      durationMs: 20210,
      anchors: [
        {
          type: "highlight",
          nodeId: "producer",
          phrase: "waits for the in sync replicas",
        },
        {
          type: "highlight",
          nodeId: "leader",
          phrase: "only then reports success",
        },
      ],
    },
    {
      sceneId: "kafka-14",
      sceneNumber: 14,
      script:
        "Suppose the replication factor is three and the minimum in sync replica count is two, using the conventional in sync replica policy. Initially three copies are in sync. When one replica leaves the set, writes can still succeed with two. If only the leader remains in sync, the all acknowledgements write must fail instead of pretending it is safely replicated.",
      texts: [
        "Suppose the replication factor is 3, and the minimum in sync",
        "replica count is 2,",
        "using the conventional in sync replica policy.",
        "Initially three copies are in sync.",
        "When one replica leaves the set, rights can still succeed with",
        "2.",
        "If only the leader remains in sync, the all acknowledgments",
        "right must fail",
        "instead of pretending it is safely replicated.",
      ],
      times: [0, 3880, 5740, 9080, 11680, 15740, 16240, 19840, 20880, 23680],
      durationMs: 23862,
      anchors: [
        {
          type: "highlight",
          nodeId: "leader",
          phrase: "three copies are in sync",
        },
        {
          type: "highlight",
          nodeId: "followa",
          phrase: "one replica leaves",
        },
        {
          type: "highlight",
          nodeId: "followb",
          phrase: "only the leader remains",
        },
      ],
    },
    {
      sceneId: "kafka-16",
      sceneNumber: 16,
      script:
        "Here is the illustrative configuration behind that choice. Enable producer idempotence, allow retries, and request all acknowledgements. Then set the minimum in sync replica count on the topic or broker configuration, with enough replicas. These settings address particular failure modes. They do not promise survival if every relevant copy is destroyed or retention deletes the event.",
      texts: [
        "Here is the illustrative configuration behind that choice.",
        "Enable producer idempotence, allow retries, and request all",
        "acknowledgments.",
        "Then set the minimum in sync replica count on the topic or",
        "broker configuration with enough replicas.",
        "These settings address particular failure modes.",
        "They do not promise survival if every relevant copy is",
        "destroyed or retention deletes the event.",
      ],
      times: [0, 3860, 8300, 9740, 13660, 16640, 19880, 23800, 26080],
      durationMs: 26150,
      anchors: [
        {
          type: "highlight",
          nodeId: "producer",
          phrase: "Enable producer idempotence",
        },
        {
          type: "highlight",
          nodeId: "leader",
          phrase: "set the minimum",
        },
      ],
    },
  ] as const;
  it.each(cases)(
    "recovers $sceneId with unchanged raw timing and anchors",
    (c) => {
      const { source, record } = fixture(c.script, [...c.texts], [...c.times]);
      source.asset.durationMs = record.audioDurationMs = c.durationMs;
      source.sceneId = record.sceneId = c.sceneId;
      const before = structuredClone(record);
      const result = reconcileCaptionRecord(record, source);
      expect(result.version).toBe("script-reconcile-v7");
      expect(result.corrected.cues.map((cue) => cue.text).join(" ")).toBe(
        c.script,
      );
      expect(result.raw).toEqual(before);
      expect(record).toEqual(before);
      expect(
        result.corrected.cues.map((cue) => [cue.id, cue.startMs, cue.endMs]),
      ).toEqual(before.cues.map((cue) => [cue.id, cue.startMs, cue.endMs]));
      expect(result.timingChanged).toBe(false);
      expect(result.reviewRequired).toBe(true);
      const scene = {
        id: c.sceneId,
        type: "diagram",
        narration: c.script,
        authoredMotion: {
          version: 1,
          anchors: c.anchors.map((a) => ({ ...a })),
        },
      } as Scene;
      const reviewed = reviewMeasuredCaptionBatch(
        [{ scene, sceneIndex: c.sceneNumber, source, record }],
        true,
      )[0]!.result;
      expect(reviewed.status).toBe("ready");
      if (reviewed.status !== "ready") throw Error(reviewed.issue.reason);
      expect(reviewed.reconciliation?.corrected.cues).toEqual(
        result.corrected.cues,
      );
      expect(
        resolveCaptionAnchors(
          result.corrected.cues,
          scene.type === "diagram" ? scene.authoredMotion!.anchors : [],
        ),
      ).toHaveLength(c.anchors.length);
    },
  );
  it.each([
    [
      "The team handled seven thousand requests.",
      ["The team handled 7 thousand requests."],
    ],
    [
      "Please send the acknowledgements.",
      ["Please send the", "acknowledgments."],
    ],
    [
      "The service waits for in sync replicas to respond.",
      ["The service waits for NSYNC", "replica to respond."],
    ],
  ] as const)(
    "supports exact variants outside the observed video: %s",
    (script, raw) => {
      const { source, record } = fixture(script, [...raw]);
      const result = reconcileCaptionRecord(record, source);
      expect(result.corrected.cues.map((c) => c.text).join(" ")).toBe(script);
    },
  );
  it.each([
    [
      "Imagine three million incoming events.",
      ["Imagine 4 million incoming events."],
    ],
    [
      "Imagine three million incoming events.",
      ["Imagine 3 thousand incoming events."],
    ],
    [
      "Imagine three million incoming events.",
      ["Imagine -3 million incoming events."],
    ],
    [
      "Imagine three million incoming events.",
      ["Imagine 3.5 million incoming events."],
    ],
    [
      "The system does not need acknowledgements.",
      ["The system does need", "acknowledgments."],
    ],
    [
      "The system waits for acknowledgement.",
      ["The system waits for", "acknowledgments."],
    ],
    ["The write must fail.", ["The", "right", "must fail."]],
    [
      "The producer requests all acknowledgements.",
      ["The producer requests all", "acknowledgments.", "Always."],
    ],
    [
      "The leader waits for in sync replicas.",
      ["The leader waits for NSYNC", "replica never."],
    ],
  ] as const)("retains real recognition holds: %s", (script, raw) => {
    const { source, record } = fixture(script, [...raw]);
    const before = structuredClone(record);
    expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
    expect(record).toEqual(before);
  });
});

describe("explicit owner-verified caption recovery", () => {
  it.each(["kokoro-onnx-v1.0", "qwen3-tts-1.7b-base-4bit-mlx-v1"])(
    "preserves raw cues and restores exact approved meaning for %s",
    async (provider) => {
      const { source, record } = fixture(
        "Two requests, one charge. Keep the same idempotency key.",
        ["To request one charge.", "Keep the same Importancy key."],
        [0, 5200, 10500],
      );
      source.asset.provenance = { source: "generated", provider };
      const before = structuredClone(record);
      const scene = {
        id: source.sceneId,
        narration: source.transcript,
        type: "diagram",
        authoredMotion: {
          version: 1,
          anchors: [
            {
              type: "highlight",
              nodeId: "api",
              phrase: "Two requests, one charge.",
            },
            {
              type: "highlight",
              nodeId: "api",
              phrase: "Keep the same idempotency key.",
            },
          ],
        },
      } as Scene;
      const input = { scene, sceneIndex: 1, source, record };
      expect(reviewMeasuredCaptionBatch([input], true)[0]!.result.status).toBe(
        "held",
      );
      const { rawCues, ...evidence } = captionRecoveryEvidence(record, source);
      expect(rawCues).toEqual(record.cues);
      const request = {
        ...evidence,
        sceneId: source.sceneId,
        confirmed: true as const,
        texts: ["Two requests, one charge.", "Keep the same idempotency key."],
      };
      const receipt = makeCaptionRecovery("rev", record, source, request);
      expect(receipt.rawRecord).toEqual(before);
      const reviewed = reviewMeasuredCaptionBatch(
        [{ ...input, recovery: { revisionId: "rev", receipt } }],
        true,
      )[0]!.result;
      expect(reviewed.status).toBe("ready");
      if (reviewed.status !== "ready") throw new Error("expected ready");
      expect(reviewed.cues).toEqual(
        before.cues.map((cue, i) => ({ ...cue, text: request.texts[i] })),
      );
      expect(record).toEqual(before);
      expect(() =>
        makeCaptionRecovery("rev", record, source, {
          ...request,
          texts: ["Three requests, one charge.", request.texts[1]!],
        }),
      ).toThrow(/complete approved script/);
      expect(() =>
        makeCaptionRecovery("rev", record, source, {
          ...request,
          texts: [
            "Two requests, one charge.",
            "Do not keep the same idempotency key.",
          ],
        }),
      ).toThrow(/complete approved script/);
      expect(() =>
        verifyCaptionRecovery("other-rev", record, source, receipt),
      ).toThrow(/changed/);
      expect(() =>
        verifyCaptionRecovery(
          "rev",
          {
            ...record,
            cues: record.cues.map((c) => ({ ...c, endMs: c.endMs - 1 })),
          },
          source,
          receipt,
        ),
      ).toThrow(/changed/);
      expect(() =>
        makeCaptionRecovery("rev", record, source, {
          ...request,
          audioSha256: "b".repeat(64),
        }),
      ).toThrow(/changed/);
      expect(() =>
        CaptionRecoveryRequestSchema.parse({ ...request, confirmed: false }),
      ).toThrow();
      const dir = await mkdtemp(join(tmpdir(), "caption-recovery-test-"));
      try {
        expect(await hasCaptionRecovery(dir, "rev")).toBe(false);
        await saveCaptionRecovery(dir, "rev", record, source, receipt);
        expect(await hasCaptionRecovery(dir, "rev")).toBe(true);
        expect(await readCaptionRecovery(dir, "rev", record, source)).toEqual(
          receipt,
        );
        expect(
          await readCaptionRecovery(dir, "other-rev", record, source),
        ).toBeUndefined();
        await saveCaptionRecovery(dir, "rev", record, source, receipt);
        const other = makeCaptionRecovery("rev", record, source, {
          ...request,
          texts: [
            "Two requests,",
            "one charge. Keep the same idempotency key.",
          ],
        });
        await expect(
          saveCaptionRecovery(dir, "rev", record, source, other),
        ).rejects.toThrow(/different review/);
        expect(await readCaptionRecovery(dir, "rev", record, source)).toEqual(
          receipt,
        );
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it("fails closed for unsupported sources and keeps authored anchor holds", () => {
    const { source, record } = fixture("Two requests, one charge.", [
      "To request one charge.",
    ]);
    const { rawCues: _raw, ...evidence } = captionRecoveryEvidence(
      record,
      source,
    );
    expect(_raw).toHaveLength(1);
    const receipt = makeCaptionRecovery("rev", record, source, {
      ...evidence,
      sceneId: source.sceneId,
      confirmed: true,
      texts: [source.transcript],
    });
    const scene = {
      type: "diagram",
      id: source.sceneId,
      narration: source.transcript,
      authoredMotion: {
        version: 1,
        anchors: [
          { type: "highlight", nodeId: "api", phrase: "Three requests" },
        ],
      },
    } as Scene;
    expect(
      reviewMeasuredCaptionBatch(
        [
          {
            scene,
            sceneIndex: 1,
            source,
            record,
            recovery: { revisionId: "rev", receipt },
          },
        ],
        true,
      )[0]!.result.status,
    ).toBe("held");
    source.asset.provenance = { source: "generated", provider: "unknown" };
    expect(() => verifyCaptionRecovery("rev", record, source, receipt)).toThrow(
      /Unsupported/,
    );
  });
});

describe("scaled integer notation with bounded lexical corrections", () => {
  const approved =
    "Your database has ten million records. You need to find just one customer. Good database performance starts with understanding how your data is accessed.";
  const raw = [
    "Your database has 10 million records, you need to find just one",
    "customer.",
    "Good data-based performance starts with understanding how your",
    "data is accessed.",
  ];
  it("replays the Short's opening plus a representative ASR spelling difference with measured timing intact", () => {
    const { source, record } = fixture(
      approved,
      raw,
      [0, 4590, 5290, 9100, 10520],
    );
    source.asset.provenance = {
      source: "generated",
      provider: "qwen3-tts-1.7b-base-4bit-mlx-v1",
    };
    const before = structuredClone(record);
    const result = reconcileCaptionRecord(record, source);
    expect(result.version).toBe("script-reconcile-v8");
    expect(result.corrected.cues.map((cue) => cue.text).join(" ")).toBe(
      approved,
    );
    expect(result.raw).toEqual(before);
    expect(record).toEqual(before);
    expect(
      result.corrected.cues.map(({ id, startMs, endMs }) => ({
        id,
        startMs,
        endMs,
      })),
    ).toEqual(
      before.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
    );
  });
  it.each([
    "11 million",
    "10 thousand",
    "10.5 million",
    "-10 million",
    "10, million",
    "10 billion",
    "not 10 million",
  ])(
    "rejects protected-value conflict despite other lexical similarities: %s",
    (value) => {
      const { source, record } = fixture(approved, [
        raw[0]!.replace("10 million", value),
        ...raw.slice(1),
      ]);
      expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
    },
  );
});

// Full cue text and grouping reconstructed from the owner's review screenshot;
// synthetic timing only (original WAV and canonical DB row remain private).
it("reconciles the database-indexing Short's complete screenshot transcript", () => {
  const approved =
    "Your database has ten million records. You need to find just one customer. Without a suitable index, the database might have to scan millions of rows. An index creates an organized structure that helps the database locate information without scanning the entire table. But indexes are not free. They consume storage and make inserts and updates more expensive. The solution is to index the columns your application actually searches. Good database performance starts with understanding how your data is accessed.";
  const raw = [
    "Your database has 10 million records, you need to find just one",
    "customer.",
    "Without a suitable index, the database might have to scan",
    "millions of rows.",
    "An index creates an organized structure that helps the database",
    "locate information without",
    "scanning the entire table, but indexes are not free.",
    "They consume storage and make inserts and updates more",
    "expensive.",
    "The solution is to index the columns your application actually",
    "searches.",
    "Good, data-based performance starts with understanding how your",
    "data is accessed.",
  ];
  const { source, record } = fixture(approved, raw);
  source.asset.provenance = {
    source: "generated",
    provider: "qwen3-tts-1.7b-base-4bit-mlx-v1",
  };
  const before = structuredClone(record);
  const result = reconcileCaptionRecord(record, source);
  expect(result.version).toBe("script-reconcile-v8");
  expect(result.corrected.cues.map((cue) => cue.text).join(" ")).toBe(approved);
  expect(result.raw).toEqual(before);
  expect(
    result.corrected.cues.map(({ id, startMs, endMs }) => ({
      id,
      startMs,
      endMs,
    })),
  ).toEqual(
    before.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
  );
});

it("does not accept a missing contracted negation during mixed-number reconciliation", () => {
  const { source, record } = fixture(
    "The system won't accept ten million records during maintenance.",
    ["The system will accept 10 million records during maintenance."],
  );
  expect(() => reconcileCaptionRecord(record, source)).toThrow(/HOLD/);
});
