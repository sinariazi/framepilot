import { MAX_RENDER_ELAPSED_MS } from "./render-limits.ts";
import { describe, expect, it } from "vitest";
import {
  ApproveRevisionRequestSchema,
  ExportArtifactMetadataSchema,
  ExportFileNameSchema,
  FileFingerprintSchema,
  JobDetailResponseSchema,
  RenderHistoryEntrySchema,
  SceneProposalJobSchema,
  SceneProposalRecordSchema,
  SceneProposalResultSchema,
  VoicePreviewResponseSchema,
  type SceneProposalRecord,
} from "./index.ts";

const timestamp = "2026-12-01T10:00:00Z";
const original = {
  id: "intro",
  type: "typography" as const,
  estimatedDurationSec: 5,
  narration: "One two three four five six seven eight nine ten.",
  props: { headline: "Practice", animation: "fade-up" as const },
};
const proposed = {
  ...original,
  narration: "One two three four five six seven eight.",
};
const record = (): SceneProposalRecord =>
  SceneProposalRecordSchema.parse({
    original,
    proposed,
    model: "fixture",
    promptVersion: "scene-1.3.0",
    attempts: 1,
    jobId: "job-1",
    projectId: "project-1",
    revisionId: "revision-1",
    sceneId: original.id,
    expectedVersion: 3,
    instructions: "Shorten narration",
    decision: "pending",
    acceptedVersion: null,
    createdAt: timestamp,
    decidedAt: null,
  });
const job = () =>
  JobDetailResponseSchema.parse({
    id: "job-1",
    projectId: "project-1",
    revisionId: "revision-1",
    kind: "regenerate-scene",
    status: "completed",
    attempt: 1,
    maxAttempts: 3,
    progress: 100,
    createdAt: timestamp,
    updatedAt: timestamp,
    availableAt: timestamp,
    finishedAt: timestamp,
  });
const proposalJob = () => {
  const proposal = record();
  return SceneProposalJobSchema.parse({
    job: job(),
    request: {
      sceneId: proposal.sceneId,
      instructions: proposal.instructions,
      expectedVersion: proposal.expectedVersion,
    },
    proposal,
  });
};
const hash = "a".repeat(64);
const metadata = () =>
  ExportArtifactMetadataSchema.parse({
    schemaVersion: 1,
    manifestSha256: hash,
    files: Object.fromEntries(
      ExportFileNameSchema.options.map((name) => [
        name,
        { sizeBytes: 1024, sha256: hash },
      ]),
    ),
    video: {
      codec: "h264",
      width: 1920,
      height: 1080,
      fps: 30,
      frames: 150,
      durationSec: 5,
      audioCodec: "aac",
      audioSampleRate: 48000,
      audioChannels: 2,
      audioDurationSec: 5,
      containerDurationSec: 5,
    },
    renderElapsedMs: 1000,
    decodedPeakDbfs: -6,
  });
const history = () =>
  RenderHistoryEntrySchema.parse({
    job: { ...job(), kind: "render" },
    revisionNumber: 1,
    manifestId: "manifest-1",
    exportId: "export-1",
    output: { width: 1920, height: 1080, durationSec: 5, sizeBytes: 1024 },
  });

describe("proposal lifecycle contracts", () => {
  it("accepts pending, accepted and rejected records with matching versions", () => {
    const pending = record();
    expect(SceneProposalRecordSchema.parse(pending)).toEqual(pending);
    expect(
      SceneProposalRecordSchema.safeParse({
        ...pending,
        decision: "accepted",
        decidedAt: timestamp,
        acceptedVersion: 4,
      }).success,
    ).toBe(true);
    expect(
      SceneProposalRecordSchema.safeParse({
        ...pending,
        decision: "rejected",
        decidedAt: timestamp,
      }).success,
    ).toBe(true);
  });

  it("rejects inconsistent decision timestamps and acceptance versions", () => {
    const pending = record();
    for (const patch of [
      { decidedAt: timestamp },
      { acceptedVersion: 4 },
      { decision: "accepted", acceptedVersion: 4 },
      { decision: "accepted", decidedAt: timestamp },
      { decision: "accepted", decidedAt: timestamp, acceptedVersion: 3 },
      { decision: "accepted", decidedAt: timestamp, acceptedVersion: 5 },
      { decision: "rejected" },
      { decision: "rejected", decidedAt: timestamp, acceptedVersion: 4 },
    ]) {
      expect(
        SceneProposalRecordSchema.safeParse({ ...pending, ...patch }).success,
        JSON.stringify(patch),
      ).toBe(false);
    }
  });

  it("rejects changes to scene identity, duration and blank proposed narration", () => {
    const value = record();
    for (const patch of [
      { id: "other" },
      { estimatedDurationSec: 6 },
      { narration: "   " },
    ]) {
      expect(
        SceneProposalRecordSchema.safeParse({
          ...value,
          proposed: { ...value.proposed, ...patch },
        }).success,
      ).toBe(false);
    }
    expect(
      SceneProposalRecordSchema.safeParse({ ...value, sceneId: "other" })
        .success,
    ).toBe(false);
  });

  it("binds measured correction to direction, word bounds and unchanged visual fields", () => {
    const value = {
      original,
      proposed,
      model: "fixture",
      promptVersion: "narration-1.2.0",
      attempts: 1,
      correction: { sourceManifestId: "manifest-1", targetWords: 8 },
    };
    expect(SceneProposalResultSchema.safeParse(value).success).toBe(true);
    for (const patch of [
      { narration: original.narration },
      { narration: "One two three four five." },
      { narration: original.narration + " Eleven twelve." },
      { props: { ...proposed.props, headline: "Changed visual" } },
    ]) {
      expect(
        SceneProposalResultSchema.safeParse({
          ...value,
          proposed: { ...proposed, ...patch },
        }).success,
      ).toBe(false);
    }
    for (const targetWords of [5, 10, 16]) {
      expect(
        SceneProposalResultSchema.safeParse({
          ...value,
          correction: { ...value.correction, targetWords },
        }).success,
      ).toBe(false);
    }
  });

  it("requires completed proposal jobs to carry a result and noncompleted jobs not to", () => {
    const value = proposalJob();
    expect(
      SceneProposalJobSchema.safeParse({ ...value, proposal: null }).success,
    ).toBe(false);
    for (const status of ["queued", "running", "failed", "cancelled"]) {
      const active = { ...value, job: { ...value.job, status } };
      expect(SceneProposalJobSchema.safeParse(active).success).toBe(false);
      expect(
        SceneProposalJobSchema.safeParse({ ...active, proposal: null }).success,
      ).toBe(true);
    }
    expect(
      SceneProposalJobSchema.safeParse({
        ...value,
        job: { ...value.job, kind: "render" },
      }).success,
    ).toBe(false);
  });

  it("rejects individually mismatched job, project, revision, request and correction identities", () => {
    const value = proposalJob();
    for (const patch of [
      { id: "other" },
      { projectId: "other" },
      { revisionId: "other" },
    ]) {
      expect(
        SceneProposalJobSchema.safeParse({
          ...value,
          job: { ...value.job, ...patch },
        }).success,
      ).toBe(false);
    }
    for (const patch of [
      { sceneId: "other" },
      { expectedVersion: 4 },
      { instructions: "Different instructions" },
    ]) {
      expect(
        SceneProposalJobSchema.safeParse({
          ...value,
          request: { ...value.request, ...patch },
        }).success,
      ).toBe(false);
    }
    const correction = { sourceManifestId: "manifest-1", targetWords: 8 };
    const corrected = {
      ...value,
      request: { ...value.request, correction },
      proposal: { ...record(), correction },
    };
    expect(SceneProposalJobSchema.safeParse(corrected).success).toBe(true);
    for (const changed of [
      undefined,
      { ...correction, sourceManifestId: "other" },
      { ...correction, targetWords: 7 },
    ]) {
      expect(
        SceneProposalJobSchema.safeParse({
          ...corrected,
          request: { ...corrected.request, correction: changed },
        }).success,
      ).toBe(false);
    }
  });

  it("bounds optimistic approval versions and rejects extra fields", () => {
    for (const expectedVersion of [1, 2147483647]) {
      expect(ApproveRevisionRequestSchema.parse({ expectedVersion })).toEqual({
        expectedVersion,
      });
    }
    for (const expectedVersion of [0, -1, 1.5, 2147483648, "3"]) {
      expect(
        ApproveRevisionRequestSchema.safeParse({ expectedVersion }).success,
      ).toBe(false);
    }
    expect(
      ApproveRevisionRequestSchema.safeParse({
        expectedVersion: 3,
        force: true,
      }).success,
    ).toBe(false);
  });

  it("only publishes voice preview asset identity for completed preview jobs", () => {
    const value = {
      job: { ...job(), kind: "voice-preview" },
      narrationSettings: { voiceId: "af_sarah", speed: 1 },
      assetId: "asset-1",
    };
    expect(VoicePreviewResponseSchema.safeParse(value).success).toBe(true);
    expect(
      VoicePreviewResponseSchema.safeParse({ ...value, assetId: null }).success,
    ).toBe(false);
    for (const status of ["queued", "running", "failed", "cancelled"]) {
      const active = { ...value, job: { ...value.job, status } };
      expect(VoicePreviewResponseSchema.safeParse(active).success).toBe(false);
      expect(
        VoicePreviewResponseSchema.safeParse({ ...active, assetId: null })
          .success,
      ).toBe(true);
    }
    expect(
      VoicePreviewResponseSchema.safeParse({
        ...value,
        job: { ...value.job, kind: "prepare-media" },
      }).success,
    ).toBe(false);
  });
});

describe("export metadata contracts", () => {
  it("requires the exact eight artifact fingerprints", () => {
    const value = metadata();
    expect(Object.keys(value.files).sort()).toEqual(
      [...ExportFileNameSchema.options].sort(),
    );
    const { ["captions.vtt"]: omitted, ...incomplete } = value.files;
    expect(omitted.sizeBytes).toBe(1024);
    expect(
      ExportArtifactMetadataSchema.safeParse({ ...value, files: incomplete })
        .success,
    ).toBe(false);
    expect(
      ExportArtifactMetadataSchema.safeParse({
        ...value,
        files: { ...value.files, "extra.json": value.files["manifest.json"] },
      }).success,
    ).toBe(false);
  });

  it("enforces artifact-specific byte limits including exact boundaries", () => {
    const value = metadata();
    for (const name of ExportFileNameSchema.options) {
      const limit = name === "video.mp4" ? 512 * 1024 * 1024 : 2 * 1024 * 1024;
      const withSize = (sizeBytes: number) => ({
        ...value,
        files: { ...value.files, [name]: { sha256: hash, sizeBytes } },
      });
      expect(
        ExportArtifactMetadataSchema.safeParse(withSize(limit)).success,
        name,
      ).toBe(true);
      expect(
        ExportArtifactMetadataSchema.safeParse(withSize(limit + 1)).success,
        name,
      ).toBe(false);
    }
  });

  it("rejects malformed fingerprints and nonpositive or fractional file sizes", () => {
    for (const sha256 of ["", "a".repeat(63), "A".repeat(64), "g".repeat(64)]) {
      expect(
        FileFingerprintSchema.safeParse({ sizeBytes: 1, sha256 }).success,
      ).toBe(false);
    }
    for (const sizeBytes of [0, -1, 1.5, NaN]) {
      expect(
        FileFingerprintSchema.safeParse({ sizeBytes, sha256: hash }).success,
      ).toBe(false);
    }
    expect(
      FileFingerprintSchema.safeParse({ sizeBytes: 1, sha256: hash }).success,
    ).toBe(true);
  });

  it("bounds render measurements without equating schema validity with media verification", () => {
    const value = metadata();
    for (const patch of [
      { renderElapsedMs: -1 },
      { renderElapsedMs: MAX_RENDER_ELAPSED_MS + 1 },
      { decodedPeakDbfs: -61 },
      { decodedPeakDbfs: 0.1 },
      { manifestSha256: "invalid" },
      { modelRelease: "unknown" },
    ]) {
      expect(
        ExportArtifactMetadataSchema.safeParse({ ...value, ...patch }).success,
      ).toBe(false);
    }
    for (const patch of [
      { frames: 0 },
      { fps: 0 },
      { audioDurationSec: 0 },
      { audioChannels: 1.5 },
    ]) {
      expect(
        ExportArtifactMetadataSchema.safeParse({
          ...value,
          video: { ...value.video, ...patch },
        }).success,
      ).toBe(false);
    }
  });

  it("requires render history output to belong to a completed render export", () => {
    const value = history();
    expect(
      RenderHistoryEntrySchema.safeParse({ ...value, exportId: null }).success,
    ).toBe(false);
    expect(
      RenderHistoryEntrySchema.safeParse({
        ...value,
        job: { ...value.job, kind: "prepare-media" },
      }).success,
    ).toBe(false);
    for (const status of ["queued", "running", "failed", "cancelled"]) {
      const active = { ...value, job: { ...value.job, status } };
      expect(RenderHistoryEntrySchema.safeParse(active).success).toBe(false);
      expect(
        RenderHistoryEntrySchema.safeParse({
          ...active,
          exportId: null,
          output: null,
        }).success,
      ).toBe(true);
    }
    // Historical completed rows may predate verified metadata.
    expect(
      RenderHistoryEntrySchema.safeParse({ ...value, output: null }).success,
    ).toBe(true);
  });
});
