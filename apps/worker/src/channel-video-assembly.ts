import { createHash } from "node:crypto";
import { inspectPcmWav } from "@framepilot/media";
import {
  ChannelVideoApprovalV1Schema,
  ChannelVideoManifestV1Schema,
  ChannelVideoSceneReferenceV1Schema,
  compileChannelSceneArtifactV1,
  IdSchema,
  LIMITS,
  type ChannelVideoSceneReferenceV1,
} from "@framepilot/schemas";
import {
  artifactHash,
  checkedCacheKey,
  validateChannelNarrationBinding,
  type ChannelNarrationBindingRepository,
} from "@framepilot/storage";
import type { createChannelDirectorWorkflow } from "./channel-director-workflow.ts";
import { openChannelApprovalJournal } from "./channel-narration-journal.ts";

type Scope = { projectId: string; revisionId: string };
type Storyboards = Pick<ChannelNarrationBindingRepository, "getStoryboard">;
type Director = Pick<
  ReturnType<typeof createChannelDirectorWorkflow>,
  "verify"
>;
type CaptionMode = "burned-in" | "sidecar";

function hash(input: unknown) {
  return artifactHash(JSON.parse(JSON.stringify(input)));
}

function referenceOnly(input: ChannelVideoSceneReferenceV1) {
  return {
    id: input.id,
    sceneId: input.sceneId,
    narrationReceiptSha256: input.narrationReceiptSha256,
    directorSha256: input.directorSha256,
    sceneSha256: input.sceneSha256,
  };
}

// Internal verification and editorial approval boundary. An approval binds
// a manifest, not a legacy revision status, queue job or render permission.
// Only a trusted operator may invoke approve after reviewing the exact digest.
export function createChannelVideoAssembly(
  boards: Storyboards,
  director: Director,
  directory: string,
  keyInput: Uint8Array,
) {
  if (keyInput.byteLength !== 32)
    throw new Error("Expected private channel approval key.");
  const key = Buffer.from(keyInput);

  async function prepare(
    scopeInput: Scope,
    referencesInput: unknown,
    captionMode: CaptionMode,
    signal?: AbortSignal,
  ) {
    const scope = {
      projectId: IdSchema.parse(scopeInput.projectId),
      revisionId: IdSchema.parse(scopeInput.revisionId),
    };
    if (captionMode !== "burned-in" && captionMode !== "sidecar")
      throw new Error("Explicit caption mode required.");
    if (
      !Array.isArray(referencesInput) ||
      referencesInput.length < 1 ||
      referencesInput.length > LIMITS.maxScenes
    )
      throw new Error("Complete ordered channel scene references required.");
    const references = referencesInput.map((entry) =>
      ChannelVideoSceneReferenceV1Schema.parse(entry),
    );
    signal?.throwIfAborted();
    const board = await boards.getStoryboard(scope);
    const storyboard = board?.revision.storyboard;
    if (
      !board ||
      !storyboard ||
      board.revision.status !== "draft" ||
      board.revision.id !== scope.revisionId ||
      board.revision.projectId !== scope.projectId ||
      hash(board.revision) !== board.revisionSha256 ||
      hash(board.profile) !== board.profileSha256
    )
      throw new Error("Exact frozen channel storyboard required.");
    if (
      references.length !== storyboard.scenes.length ||
      references.some(
        (entry, i) => entry.sceneId !== storyboard.scenes[i]!.id,
      ) ||
      new Set(references.map((entry) => entry.id)).size !== references.length
    )
      throw new Error("Complete ordered channel scene references required.");

    const format = board.revision.brief.format;
    const samplesPerFrame = 24000 / format.fps;
    const entries = [];
    let startFrame = 0;
    for (const ref of references) {
      signal?.throwIfAborted();
      const verified = await director.verify(
        { ...scope, sceneId: ref.sceneId },
        ref,
        signal,
      );
      const { artifact } = compileChannelSceneArtifactV1(verified.artifact);
      const narration = validateChannelNarrationBinding(
        verified.receipt,
        ref.narrationReceiptSha256,
        board,
        ref.sceneId,
      );
      if (
        verified.directorSha256 !== ref.directorSha256 ||
        hash(verified.evidence) !== ref.directorSha256 ||
        verified.evidence.sceneSha256 !== ref.sceneSha256 ||
        verified.evidence.revisionSha256 !== board.revisionSha256 ||
        verified.evidence.narrationReceiptSha256 !==
          ref.narrationReceiptSha256 ||
        hash(verified.evidence.artifact) !== ref.sceneSha256 ||
        verified.receiptSha256 !== ref.narrationReceiptSha256 ||
        hash(artifact) !== ref.sceneSha256 ||
        artifact.id !== ref.id ||
        artifact.origin !== "director-output" ||
        artifact.projectId !== scope.projectId ||
        artifact.profileSha256 !== board.profileSha256 ||
        hash(artifact.profileSnapshot) !== board.profileSha256 ||
        hash(artifact.reference) !== hash(narration.reference) ||
        hash(artifact.source) !== hash(narration.source) ||
        hash(artifact.audioAsset) !== hash(narration.audioAsset) ||
        hash(artifact.narrationSettings) !== hash(narration.settings) ||
        hash(artifact.format) !== hash(format) ||
        artifact.captionSha256 !== hash(narration.source.captions)
      )
        throw new Error("Scene differs from authenticated video identity.");

      // Measure one owned scene at a time; don't retain the complete WAV set
      // in memory for long-form documentaries.
      const bytes = verified.audio.bytes;
      const measured = inspectPcmWav(bytes);
      if (
        createHash("sha256").update(bytes).digest("hex") !==
          artifact.audioAsset.sha256 ||
        bytes.length !== artifact.audioAsset.sizeBytes ||
        measured.sampleRate !== 24000 ||
        measured.peak === 0 ||
        measured.durationMs !== artifact.source.audioDurationMs
      )
        throw new Error("Video scene audio measurement mismatch.");
      const durationInFrames = artifact.source.durationInFrames;
      if (
        durationInFrames !==
        Math.ceil((measured.durationMs * format.fps) / 1000)
      )
        throw new Error(
          "Video scene duration differs from measured narration.",
        );
      entries.push({
        ...referenceOnly(ref),
        startFrame,
        durationInFrames,
        audioAssetId: artifact.audioAsset.id,
        audioSha256: artifact.audioAsset.sha256,
        captionSha256: artifact.captionSha256,
        audioStartSample: startFrame * samplesPerFrame,
        audioSamples: measured.frames,
        silenceSamples: durationInFrames * samplesPerFrame - measured.frames,
      });
      startFrame += durationInFrames;
      if (startFrame > LIMITS.maxVideoSeconds * format.fps)
        throw new Error("Complete channel video exceeds duration limit.");
    }
    const current = await boards.getStoryboard(scope);
    if (!current || hash(current) !== hash(board))
      throw new Error("Channel storyboard changed during video assembly.");
    signal?.throwIfAborted();
    const manifest = ChannelVideoManifestV1Schema.parse({
      version: 1,
      kind: "channel-video-cut",
      ...scope,
      revisionSha256: board.revisionSha256,
      profile: {
        presetId: board.profile.theme.id,
        presetVersion: board.profile.revision,
      },
      profileSha256: board.profileSha256,
      editVersion: board.editVersion,
      format,
      audioSampleRate: 24000,
      captionMode,
      durationInFrames: startFrame,
      totalAudioSamples: startFrame * samplesPerFrame,
      scenes: entries,
    });
    return { manifest, sha256: hash(manifest) };
  }

  return {
    prepare,
    async approve(
      scope: Scope,
      references: unknown,
      captionMode: CaptionMode,
      reviewedManifestSha256: string,
      approvedBy: string,
      signal?: AbortSignal,
    ) {
      checkedCacheKey(reviewedManifestSha256);
      const operator = IdSchema.parse(approvedBy);
      const journal = await openChannelApprovalJournal(directory, key);
      const prepared = await prepare(scope, references, captionMode, signal);
      if (prepared.sha256 !== reviewedManifestSha256)
        throw new Error("Reviewed channel video fingerprint differs.");
      signal?.throwIfAborted();
      const approval = ChannelVideoApprovalV1Schema.parse({
        version: 1,
        kind: "channel-video-editorial-approval",
        manifestSha256: prepared.sha256,
        manifest: prepared.manifest,
        approvedBy: operator,
        approvedAt: new Date().toISOString(),
      });
      const approvalSha256 = await journal.seal(approval);
      return { approval, approvalSha256 };
    },
    async verifyApproved(
      scope: Scope,
      approvalSha256: string,
      expectedManifestSha256: string,
      signal?: AbortSignal,
    ) {
      checkedCacheKey(approvalSha256);
      checkedCacheKey(expectedManifestSha256);
      signal?.throwIfAborted();
      const journal = await openChannelApprovalJournal(directory, key);
      const approval = ChannelVideoApprovalV1Schema.parse(
        await journal.read(approvalSha256),
      );
      if (
        hash(approval) !== approvalSha256 ||
        approval.manifestSha256 !== expectedManifestSha256 ||
        hash(approval.manifest) !== expectedManifestSha256 ||
        approval.manifest.projectId !== scope.projectId ||
        approval.manifest.revisionId !== scope.revisionId
      )
        throw new Error("Exact approved channel video required.");
      const prepared = await prepare(
        scope,
        approval.manifest.scenes.map(referenceOnly),
        approval.manifest.captionMode,
        signal,
      );
      if (prepared.sha256 !== expectedManifestSha256)
        throw new Error("Approved channel video binding changed.");
      return { approval, approvalSha256 };
    },
  };
}
