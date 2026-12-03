import { describe, expect, it } from "vitest";
import {
  decodeIllustrationPng,
  sanitizeIllustrationPng,
} from "./png-validation.ts";
import { fixturePng } from "./png-fixture.ts";

describe("bounded illustration PNG", () => {
  it("accepts narrow RGB and RGBA fixtures and strips private metadata", () => {
    for (const rgba of [false, true]) {
      const expected = fixturePng({ rgba });
      const supplied = fixturePng({ rgba, metadata: true });
      expect(sanitizeIllustrationPng(supplied, 256, 256)).toEqual(expected);
      expect(supplied.includes(Buffer.from("private fixture"))).toBe(true);
    }
  });

  it("rejects mismatched and out-of-scope dimensions", () => {
    const bytes = fixturePng();
    for (const [width, height] of [
      [512, 256],
      [255, 256],
      [8192, 256],
      [256, 257],
    ] as const)
      expect(() => sanitizeIllustrationPng(bytes, width, height)).toThrow();
  });

  it("rejects bad signatures, truncated data and trailing bytes", () => {
    const bytes = fixturePng();
    for (const invalid of [
      Buffer.alloc(100),
      bytes.subarray(0, -1),
      Buffer.concat([bytes, Buffer.from([1])]),
    ])
      expect(() => sanitizeIllustrationPng(invalid, 256, 256)).toThrow();
  });

  it("rejects corrupted chunk checksums", () => {
    const bytes = fixturePng();
    bytes[29] = bytes[29]! ^ 1;
    expect(() => sanitizeIllustrationPng(bytes, 256, 256)).toThrow();
  });

  it("rejects animations and oversized inputs", () => {
    for (const bytes of [
      fixturePng({ animation: true }),
      Buffer.alloc(8 * 1024 * 1024 + 1),
    ])
      expect(() => sanitizeIllustrationPng(bytes, 256, 256)).toThrow();
  });

  it("rejects invalid filters and decompression size mismatch", () => {
    for (const bytes of [
      fixturePng({ filter: 5 }),
      fixturePng({ scanlineDelta: 1 }),
      fixturePng({ scanlineDelta: -1 }),
    ])
      expect(() => sanitizeIllustrationPng(bytes, 256, 256)).toThrow();
  });

  it("fails closed when the decoder is unavailable", async () => {
    await expect(
      decodeIllustrationPng(fixturePng(), 256, 256, {
        ffmpegPath: "/nonexistent-framepilot-png-ffmpeg",
      }),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it("honors cancellation and rejects invalid decoder configuration", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      decodeIllustrationPng(fixturePng(), 256, 256, {
        ffmpegPath: "ffmpeg",
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    await expect(
      decodeIllustrationPng(fixturePng(), 256, 256, {
        ffmpegPath: "ffmpeg",
        timeoutMs: 0,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});
