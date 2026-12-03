import { describe, expect, it } from "vitest";
import { VideoManifestSchema } from "@framepilot/schemas";
import fixture from "../../../examples/video-fixture-props.json" with { type: "json" };
import { illustrationEditFixture } from "../../../packages/schemas/src/illustration-edit-fixture.ts";
import { replaceSceneIllustration } from "@framepilot/schemas";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import {
  parseNarratedArgs,
  videoCaptions,
  verifyNarratedProbe,
} from "./narrated-render.ts";
import {
  validateNarratedManifest,
  narrationFileName,
} from "@framepilot/video/contracts";

const hash = "a".repeat(64);
function manifest() {
  const value = VideoManifestSchema.parse(fixture.manifest);
  const asset = {
    schemaVersion: 1 as const,
    id: "audio",
    kind: "audio" as const,
    mimeType: "audio/wav" as const,
    durationMs: 2500,
    sha256: hash,
    sizeBytes: 100,
    createdAt: "2026-11-28T11:00:00Z",
    provenance: { source: "generated" as const },
  };
  value.assets = [asset];
  const entry = value.scenes[0]!;
  entry.scene.narration = "Test narration.";
  entry.audioAssetId = asset.id;
  entry.audioDurationMs = asset.durationMs;
  entry.captions = [
    { id: "one", startMs: 0, endMs: 1000, text: "One & two." },
    { id: "two", startMs: 1000, endMs: 2500, text: "Test." },
  ];
  return value;
}
const probe = () => ({
  streams: [
    {
      codec_type: "video",
      codec_name: "h264",
      width: 1920,
      height: 1080,
      avg_frame_rate: "30/1",
      nb_frames: "90",
      duration: "3.000000",
      start_time: "0.000000",
    },
    {
      codec_type: "audio",
      codec_name: "aac",
      sample_rate: "48000",
      channels: 2,
      duration: "3.000000",
      start_time: "0.000000",
    },
  ],
  format: { duration: "3.000000" },
});
describe("narrated render contracts", () => {
  it("requires exact hash, explicit mode and approval", () => {
    expect(
      parseNarratedArgs(["demo", hash, "--burned-in", "--approve"]),
    ).toEqual({ runId: "demo", hash, captionMode: "burned-in" });
    for (const args of [
      ["demo", hash, "--sidecar"],
      ["../x", hash, "--sidecar", "--approve"],
      ["demo", "bad", "--sidecar", "--approve"],
    ])
      expect(() => parseNarratedArgs(args)).toThrow();
  });
  it("validates a narrated manifest in both modes", () => {
    expect(
      validateNarratedManifest(manifest(), "burned-in").assets,
    ).toHaveLength(1);
    expect(
      validateNarratedManifest(manifest(), "sidecar").scenes[0]?.audioAssetId,
    ).toBe("audio");
  });
  it("rejects missing audio and unused assets", () => {
    const m = manifest();
    m.scenes[0]!.audioAssetId = undefined;
    m.scenes[0]!.audioDurationMs = undefined;
    expect(() => validateNarratedManifest(m, "sidecar")).toThrow();
    const unused = manifest();
    unused.assets.push({ ...unused.assets[0]!, id: "unused" });
    expect(() => validateNarratedManifest(unused, "sidecar")).toThrow("unused");
  });
  it("rejects unsafe file names and caption markup", () => {
    expect(narrationFileName("asset-1")).toBe("narration/asset-1.wav");
    expect(() => narrationFileName("../x")).toThrow();
    const m = manifest();
    m.scenes[0]!.captions[0]!.text = "<b>unsafe</b>";
    expect(() => validateNarratedManifest(m, "burned-in")).toThrow();
  });
  it("bounds burned-in caption text but allows longer sidecar text", () => {
    const m = manifest();
    m.scenes[0]!.captions[0]!.text = "x".repeat(121);
    expect(() => validateNarratedManifest(m, "burned-in")).toThrow();
    expect(() => validateNarratedManifest(m, "sidecar")).not.toThrow();
  });
  it("serializes global caption times across scenes", () => {
    const m = manifest();
    const second = structuredClone(m.scenes[0]!);
    second.scene.id = "second";
    second.startFrame = 90;
    m.scenes.push(second);
    m.durationInFrames = 180;
    const captions = videoCaptions(m);
    expect(captions.srt).toContain(
      "3\n00:00:03,000 --> 00:00:04,000\nOne & two.",
    );
    expect(captions.vtt).toContain(
      "00:00:03.000 --> 00:00:04.000\nOne &amp; two.",
    );
  });
  it("verifies H264 AAC and rejects silent or wrong-length output", () => {
    expect(verifyNarratedProbe(probe(), manifest())).toMatchObject({
      codec: "h264",
      audioCodec: "aac",
      frames: 90,
    });
    const p = probe();
    p.streams.pop();
    expect(() => verifyNarratedProbe(p, manifest())).toThrow();
    const q = probe();
    q.streams[1]!.duration = "2.0";
    expect(() => verifyNarratedProbe(q, manifest())).toThrow();
  });
  it("rejects wrong video frame count or stream start", () => {
    const p = probe();
    p.streams[0]!.nb_frames = "89";
    expect(() => verifyNarratedProbe(p, manifest())).toThrow();
    const q = probe();
    q.streams[1]!.start_time = "0.2";
    expect(() => verifyNarratedProbe(q, manifest())).toThrow();
  });
});

describe("illustrated export routing and sidecars", () => {
  function illustrated() {
    const { manifest, request, image } = illustrationEditFixture();
    return {
      original: manifest,
      image,
      bound: replaceSceneIllustration(manifest, request, "illustrated", image),
    };
  }

  it("keeps historical audio exports on their original composition", () => {
    const original = manifest();
    const selected = selectNarratedRender(original, "burned-in");
    expect(selected.compositionId).toBe("FramePilot");
    expect(selected.manifest).toEqual(original);
    expect(selected.visuals).toBeUndefined();
    expect(selected.narration).toEqual(original);
  });

  it("routes explicit image attachments and preserves exact audio/caption content", () => {
    const { original, bound, image } = illustrated();
    for (const mode of ["burned-in", "sidecar"] as const) {
      const selected = selectNarratedRender(bound, mode);
      expect(selected.compositionId).toBe("FramePilotNarratedIllustrated");
      expect(selected.manifest).toEqual(bound);
      expect(selected.visuals?.assets).toEqual([image]);
      expect(selected.narration.assets).toEqual(original.assets);
      expect(selected.narration.scenes[0]?.captions).toEqual(
        original.scenes[0]?.captions,
      );
    }
    expect(videoCaptions(bound)).toEqual(videoCaptions(original));
  });

  it("rejects missing bound images and unbound assets without legacy fallback", () => {
    const { original, bound, image } = illustrated();
    bound.assets.pop();
    expect(() => selectNarratedRender(bound, "burned-in")).toThrow();
    original.assets.push(image);
    expect(() => selectNarratedRender(original, "sidecar")).toThrow();
  });
});
