import { describe, expect, it } from "vitest";
import type {
  SceneProposalJob,
  VideoManifest,
  RevisionDetailResponse,
} from "@framepilot/schemas";
import { newScene } from "./storyboard-editor";
import {
  correctionFailureGuidance,
  correctionSceneStatus,
  correctionWordReview,
  recoverCorrectionPlan,
} from "./correction-review";

const original = newScene(
  "one",
  "typography",
  "Small actions repeated over time can create remarkable results.",
);
const proposed = {
  ...original,
  narration: "Repeated small actions can create results.",
};
const manifest = {
  id: "snapshot",
  projectId: "project",
  revisionId: "parent",
  format: { width: 1920, height: 1080, fps: 30 },
  durationInFrames: 600,
  scenes: [
    {
      scene: original,
      audioDurationMs: 19000,
      audioAssetId: "audio",
      captions: [{ id: "cue", startMs: 0, endMs: 100, text: "Small" }],
    },
  ],
} as VideoManifest;
const parent = {
  revision: {
    id: "parent",
    projectId: "project",
    status: "approved",
    brief: { targetDurationSec: 15, language: "en" },
    storyboard: { scenes: [original] },
  },
  media: { status: "completed" },
  manifestId: manifest.id,
} as RevisionDetailResponse;
function job(
  status: string,
  decision?: string,
  expectedVersion = 2,
  sourceManifestId = manifest.id,
) {
  return {
    job: { status },
    request: {
      sceneId: "one",
      expectedVersion,
      correction: { sourceManifestId, targetWords: 6 },
    },
    proposal: decision ? { decision, proposed } : null,
  } as SceneProposalJob;
}
describe("correction review state", () => {
  it("recovers only the matching measured approved parent", () => {
    expect(
      recoverCorrectionPlan("project", "parent", parent, manifest)?.manifestId,
    ).toBe("snapshot");
    expect(
      recoverCorrectionPlan("other", "parent", parent, manifest),
    ).toBeNull();
    expect(
      recoverCorrectionPlan("project", "other", parent, manifest),
    ).toBeNull();
    expect(
      recoverCorrectionPlan(
        "project",
        "parent",
        { ...parent, manifestId: "new" },
        manifest,
      ),
    ).toBeNull();
  });
  it("keeps unchanged scenes eligible and changed or removed scenes blocked", () => {
    expect(correctionSceneStatus(manifest, "one", 6, original, 2, [])).toBe(
      "Ready",
    );
    expect(correctionSceneStatus(manifest, "one", 6, proposed, 2, [])).toBe(
      "Changed — remeasure",
    );
    expect(correctionSceneStatus(manifest, "one", 6, undefined, 2, [])).toBe(
      "Unavailable",
    );
  });
  it("recovers active and pending correction jobs", () => {
    expect(
      correctionSceneStatus(manifest, "one", 6, original, 2, [job("running")]),
    ).toBe("In progress");
    expect(
      correctionSceneStatus(manifest, "one", 6, original, 2, [
        job("completed", "pending"),
      ]),
    ).toBe("Review pending");
  });
  it("allows retry after rejected, failed, cancelled or stale pending requests", () => {
    for (const item of [
      job("completed", "rejected"),
      job("failed"),
      job("cancelled"),
      job("completed", "pending", 1),
    ])
      expect(
        correctionSceneStatus(manifest, "one", 6, original, 2, [item]),
      ).toBe("Ready");
  });
  it("recognizes accepted text only for the matching source and target", () => {
    expect(
      correctionSceneStatus(manifest, "one", 6, proposed, 3, [
        job("completed", "accepted"),
      ]),
    ).toBe("Accepted");
    expect(
      correctionSceneStatus(manifest, "one", 6, proposed, 3, [
        job("completed", "accepted", 2, "older"),
      ]),
    ).toBe("Changed — remeasure");
  });
  it("reports preferred word target independently of actual duration", () => {
    expect(
      correctionWordReview(original.narration, proposed.narration, 6),
    ).toEqual({
      currentWords: 9,
      proposedWords: 6,
      targetWords: 6,
      withinWordTarget: true,
    });
    expect(
      correctionWordReview(
        original.narration,
        "Small actions repeated can create remarkable results today.",
        6,
      ).withinWordTarget,
    ).toBe(false);
  });
});

describe("correction failure guidance", () => {
  function failed(code?: SceneProposalJob["job"]["errorCode"]) {
    const item = job("failed");
    return { ...item, job: { ...item.job, id: "failed-job", errorCode: code } };
  }
  it("does not claim a provider or word-bound cause from a generic failure", () => {
    expect(correctionFailureGuidance(failed("HANDLER_FAILED"))).toMatchObject({
      jobId: "failed-job",
      nextStep:
        "The saved failure code does not identify whether the model response, provider or workflow failed.",
    });
  });
  it("guides interrupted and expired jobs toward readiness and lease checks", () => {
    for (const code of ["INTERRUPTED", "LEASE_EXPIRED"] as const) {
      expect(correctionFailureGuidance(failed(code))?.nextStep).toContain(
        "lease recovery",
      );
    }
  });
  it("guides permanent failures toward source and saved draft checks", () => {
    expect(
      correctionFailureGuidance(failed("PERMANENT_FAILURE"))?.nextStep,
    ).toContain("measured parent");
  });
  it("does not invent a cause for legacy or unknown failures", () => {
    expect(correctionFailureGuidance(failed())?.summary).toContain("(unknown)");
  });
  it("does not apply correction guidance to active, cancelled or ordinary scene requests", () => {
    for (const status of ["queued", "running", "completed", "cancelled"]) {
      expect(correctionFailureGuidance(job(status))).toBeNull();
    }
    const item = failed("HANDLER_FAILED");
    expect(
      correctionFailureGuidance({
        ...item,
        request: { ...item.request, correction: undefined },
      }),
    ).toBeNull();
  });
});
