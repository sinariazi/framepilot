import { describe, expect, it } from "vitest";
import { compileBrandRenderPlan } from "@framepilot/timeline";
import { artifactHash } from "@framepilot/storage";
import preset from "../../../examples/brand-preset.json" with { type: "json" };
import video from "../../../examples/video-fixture-props.json" with { type: "json" };
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { checkedBrandExportPlan } from "./export-artifacts.ts";
import { prepareBrandExport } from "./brand-render-attempt.ts";

const silentPlan = compileBrandRenderPlan(
  { ...video.manifest, theme: preset.theme },
  preset,
);

function fixture() {
  const { content, preset } = structuredClone(silentPlan);
  content.assets = [
    {
      schemaVersion: 1,
      id: "audio",
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 2000,
      sha256: "a".repeat(64),
      sizeBytes: 96044,
      createdAt: "2026-12-04T10:00:00Z",
      provenance: { source: "built-in" },
    },
  ];
  const entry = content.scenes[0]!;
  entry.scene.narration = "Narration fixture.";
  entry.audioAssetId = "audio";
  entry.audioDurationMs = 2000;
  entry.captions = [
    { id: "cue", startMs: 500, endMs: 2000, text: "Narration fixture." },
  ];
  return compileBrandRenderPlan(content, preset);
}

describe("brand-aware render attempt boundary", () => {
  it("accepts only the complete frozen digest in either caption mode", () => {
    const plan = fixture();
    for (const mode of ["burned-in", "sidecar"] as const)
      expect(checkedBrandExportPlan(plan, artifactHash(plan), mode)).toEqual(
        plan,
      );
    expect(() =>
      checkedBrandExportPlan(plan, artifactHash(plan.content), "burned-in"),
    ).toThrow(/digest mismatch/);
    const changed = structuredClone(plan);
    changed.preset.captions.size = "compact";
    expect(() =>
      checkedBrandExportPlan(changed, artifactHash(plan), "burned-in"),
    ).toThrow(/digest mismatch/);
  });

  it("rejects legacy routing and unsupported narration", () => {
    const plan = fixture();
    expect(() => selectNarratedRender(plan, "burned-in")).toThrow();
    expect(() =>
      checkedBrandExportPlan(
        silentPlan,
        artifactHash(silentPlan),
        "burned-in",
      ),
    ).toThrow();
    expect(() =>
      checkedBrandExportPlan(
        plan.content,
        artifactHash(plan.content),
        "sidecar",
      ),
    ).toThrow();
  });

  it("verifies the full branded duration rather than the content clock", () => {
    const plan = fixture();
    const timing = {
      format: plan.content.format,
      durationInFrames: plan.durationInFrames,
    };
    const seconds = String(plan.durationInFrames / plan.content.format.fps);
    const report = {
      streams: [
        {
          codec_type: "video",
          codec_name: "h264",
          width: 1920,
          height: 1080,
          avg_frame_rate: "30/1",
          nb_frames: String(plan.durationInFrames),
          duration: seconds,
          start_time: "0",
        },
        {
          codec_type: "audio",
          codec_name: "aac",
          sample_rate: "48000",
          channels: 2,
          duration: seconds,
          start_time: "0",
        },
      ],
      format: { duration: seconds },
    };
    expect(verifyNarratedProbe(report, timing).frames).toBe(210);
    expect(() => verifyNarratedProbe(report, plan.content)).toThrow();
  });

  it("fails closed before any filesystem work on cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    const plan = fixture();
    await expect(
      prepareBrandExport({ plan, sha256: artifactHash(plan) }, "burned-in", {
        root: "/unused",
        dataDir: "/unused",
        directory: "/unused/attempt",
        ffmpegPath: "/unused",
        ffprobePath: "/unused",
        renderConcurrency: 1,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
