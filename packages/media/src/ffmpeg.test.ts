import { describe, expect, it } from "vitest";
import { fixtureWav } from "./fixture.ts";
import {
  FFmpegMediaProcessor,
  localMediaInputOptions,
  parseMediaProbe,
  peakGainDb,
} from "./ffmpeg.ts";

const audio = {
  streams: [
    {
      codec_type: "audio",
      codec_name: "pcm_s16le",
      sample_rate: "24000",
      channels: 1,
    },
  ],
  format: { duration: "9.023292" },
};
const video = {
  streams: [
    {
      codec_type: "video",
      codec_name: "h264",
      width: 1920,
      height: 1080,
      avg_frame_rate: "30/1",
    },
  ],
  format: { duration: "30.000000" },
};
const missing = new FFmpegMediaProcessor({
  ffmpegPath: "/nonexistent-framepilot-ffmpeg",
  ffprobePath: "/nonexistent-framepilot-ffprobe",
});

describe("FFmpeg media utilities", () => {
  it("forces local-only MOV input and disables external track references", () => {
    expect(localMediaInputOptions("mov")).toEqual([
      "-protocol_whitelist",
      "file",
      "-f",
      "mov",
      "-enable_drefs",
      "0",
      "-use_absolute_path",
      "0",
    ]);
  });
  it("forces local-only input for each supported non-MOV demuxer", () => {
    for (const format of ["wav", "mp3", "ogg"] as const)
      expect(localMediaInputOptions(format)).toEqual([
        "-protocol_whitelist",
        "file",
        "-f",
        format,
      ]);
  });
  it("returns independent input options and rejects unsupported formats", () => {
    const first = localMediaInputOptions("mov");
    first[1] = "http";
    expect(localMediaInputOptions("mov")[1]).toBe("file");
    expect(() => localMediaInputOptions("concat" as never)).toThrow(
      "Unsupported local media format",
    );
  });
  it("parses and rounds measured audio duration conservatively", () => {
    expect(parseMediaProbe(audio, "audio/wav")).toEqual({
      kind: "audio",
      codec: "pcm_s16le",
      sampleRate: 24000,
      channels: 1,
      durationMs: 9024,
    });
  });
  it("parses video metadata and counts audio streams", () => {
    expect(parseMediaProbe(video, "video/mp4")).toEqual({
      kind: "video",
      codec: "h264",
      width: 1920,
      height: 1080,
      fps: 30,
      durationMs: 30000,
      audioStreams: 0,
    });
    expect(
      parseMediaProbe(
        { ...video, streams: [...video.streams, ...audio.streams] },
        "video/mp4",
      ),
    ).toMatchObject({ audioStreams: 1 });
  });
  it("rejects invalid duration and stream types", () => {
    for (const duration of ["N/A", "0", "-1", "1801", null])
      expect(() =>
        parseMediaProbe({ ...audio, format: { duration } }, "audio/wav"),
      ).toThrow();
    expect(() => parseMediaProbe(video, "audio/wav")).toThrow();
    expect(() =>
      parseMediaProbe({ ...audio, streams: [] }, "audio/wav"),
    ).toThrow();
    expect(() =>
      parseMediaProbe(
        { ...audio, streams: [...audio.streams, ...audio.streams] },
        "audio/wav",
      ),
    ).toThrow();
  });
  it("rejects invalid rate, codec and dimensions", () => {
    for (const change of [
      { avg_frame_rate: "30/0" },
      { avg_frame_rate: "0/1" },
      { width: 0 },
      { codec_name: "" },
    ])
      expect(() =>
        parseMediaProbe(
          { ...video, streams: [{ ...video.streams[0], ...change }] },
          "video/mp4",
        ),
      ).toThrow();
  });
  it("caps peak gain and preserves silence", () => {
    expect(peakGainDb(0)).toBe(0);
    expect(peakGainDb(1)).toBe(12);
    expect(peakGainDb(32768)).toBeCloseTo(-3);
    expect(peakGainDb(16384)).toBeCloseTo(3.0206);
    expect(() => peakGainDb(-1)).toThrow();
  });
  it("rejects invalid executable configuration", () => {
    expect(
      () =>
        new FFmpegMediaProcessor({ ffmpegPath: "", ffprobePath: "ffprobe" }),
    ).toThrow();
    expect(
      () =>
        new FFmpegMediaProcessor({
          ffmpegPath: "ffmpeg",
          ffprobePath: "ffprobe",
          timeoutMs: 5,
        }),
    ).toThrow();
  });
  it("rejects malformed media before launching a process", async () => {
    await expect(
      missing.probe(new Uint8Array(44), "audio/wav"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      missing.probe(fixtureWav(), "video/mp4"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
  it("reports missing executable without false success", async () => {
    await expect(
      missing.probe(fixtureWav(), "audio/wav"),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await expect(
      missing.normalize(fixtureWav(), "audio/wav"),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
  it("rejects cancelled probe, normalization and concatenation", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      missing.probe(fixtureWav(), "audio/wav", controller.signal),
    ).rejects.toMatchObject({ code: "ABORTED" });
    await expect(
      missing.normalize(fixtureWav(), "audio/wav", controller.signal),
    ).rejects.toMatchObject({ code: "ABORTED" });
    await expect(
      missing.concatenate([fixtureWav()], controller.signal),
    ).rejects.toMatchObject({ code: "ABORTED" });
  });
  it("rejects wrong sample rate and excessive or empty join inputs", async () => {
    await expect(missing.concatenate([])).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(missing.concatenate([fixtureWav()])).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(
      missing.concatenate(Array.from({ length: 33 }, fixtureWav)),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});
