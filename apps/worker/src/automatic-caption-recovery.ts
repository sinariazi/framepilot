import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  eligibleAutomaticCaptionRecovery,
  reviewAutomaticCaptionRecovery,
  reviewFreshCaptionRecovery,
  reviewSegmentedCaptionRecovery,
  SEGMENT_RECOGNITION_POLICY,
  SPEECH_SEGMENT_POLICY,
  type SegmentRecognitionEvidence,
  reviewMeasuredCaptionBatch,
  generateCaptionRecord,
  captionRecoveryEvidence,
  CaptionError,
  type CaptionProvider,
  type AssetStore,
  type MeasuredCaptionInput,
} from "@framepilot/media";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
// Preserve original recognition, alternative measured recognition and
// acceptance decision separately; never replace the primary checkpoint.
async function saveEvidence(
  dataDir: string,
  revisionId: string,
  evidence: object,
) {
  const bytes = JSON.stringify(evidence) + "\n";
  const dir = join(dataDir, "caption-automatic-recovery", hash(revisionId));
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, hash(bytes) + ".json"),
    temporary = path + "." + randomUUID() + ".tmp";
  await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
  try {
    await link(temporary, path);
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code !== "EEXIST" ||
      (await readFile(path, "utf8")) !== bytes
    )
      throw error;
  } finally {
    await unlink(temporary);
  }
  return hash(bytes);
}
export async function reviewCaptionsWithAutomaticRecovery(
  inputs: readonly MeasuredCaptionInput[],
  authoredReview: boolean,
  options: {
    dataDir: string;
    revisionId: string;
    store: AssetStore;
    signal: AbortSignal;
    beforeInference?: () => Promise<void>;
    segmented?: (
      input: MeasuredCaptionInput,
      alternate: { provider: CaptionProvider; modelSha256: string },
    ) => Promise<
      | {
          input: MeasuredCaptionInput;
          independent: MeasuredCaptionInput["record"];
          speech: unknown;
          provenance: {
            policy: string;
            decisionPolicy: typeof SEGMENT_RECOGNITION_POLICY;
            receipts: readonly SegmentRecognitionEvidence[];
          };
          commit: () => Promise<void>;
        }
      | undefined
    >;
    regenerate?: (
      input: MeasuredCaptionInput,
      alternate: CaptionProvider,
    ) => Promise<{
      input: MeasuredCaptionInput;
      independent: MeasuredCaptionInput["record"];
      speech: unknown;
      commit: () => Promise<void>;
    }>;
    alternate: (
      primary: string,
    ) => Promise<
      { provider: CaptionProvider; modelSha256: string } | undefined
    >;
  },
) {
  const reviewed = reviewMeasuredCaptionBatch(inputs, authoredReview);
  let attempts = 0;
  let regenerated = false;
  for (const entry of reviewed) {
    options.signal.throwIfAborted();
    const { input, result } = entry;
    if (
      result.status !== "held" ||
      result.issue.phase !== "caption-reconciliation" ||
      input.recovery ||
      attempts >= 6
    )
      continue;
    try {
      const eligible = eligibleAutomaticCaptionRecovery(
        input.record,
        input.source,
      );
      if (!eligible) {
        console.log(
          JSON.stringify({
            event: "media.caption.recovery-admission",
            revisionId: options.revisionId,
            sceneId: input.scene.id,
            reason: "primary-transcript-ineligible",
            segmentedAvailable: !!options.segmented,
          }),
        );
        // Admission for correcting existing audio is not admission for
        // synthesizing new audio. Fresh segments must pass their own guards.
        if (!options.segmented || regenerated) continue;
      }
      attempts++;
      const alternate = await options.alternate(input.record.provider);
      if (!alternate || alternate.provider.id === input.record.provider) {
        console.log(
          JSON.stringify({
            event: "media.caption.recovery-admission",
            revisionId: options.revisionId,
            sceneId: input.scene.id,
            reason: "independent-recognizer-unavailable",
          }),
        );
        continue;
      }
      await options.beforeInference?.();
      options.signal.throwIfAborted();
      const candidate = await generateCaptionRecord(
        alternate.provider,
        options.store,
        input.source,
        options.signal,
      );
      const recovered = reviewAutomaticCaptionRecovery(
        input,
        candidate,
        authoredReview,
      );
      const evidenceSha256 = await saveEvidence(
        options.dataDir,
        options.revisionId,
        {
          schemaVersion: 1,
          revisionId: options.revisionId,
          sceneId: input.scene.id,
          method: "independent-whisper-exact-script-v2",
          modelSha256: alternate.modelSha256,
          primary: input.record,
          primarySha256: captionRecoveryEvidence(input.record, input.source)
            .rawSha256,
          candidate,
          accepted: !!recovered,
          ...(recovered ? { correctedCues: recovered.cues } : {}),
        },
      );
      console.log(
        JSON.stringify({
          event: "media.caption.automatic-recovery",
          revisionId: options.revisionId,
          sceneId: input.scene.id,
          audioAssetId: input.source.asset.id,
          candidateProvider: candidate.provider,
          evidenceSha256,
          accepted: !!recovered,
        }),
      );
      if (recovered) {
        entry.result = recovered;
      } else if (options.segmented && !regenerated) {
        regenerated = true;
        const segmented = await options.segmented(input, alternate);
        if (!segmented) {
          console.log(
            JSON.stringify({
              event: "media.caption.segmented-recovery-held",
              revisionId: options.revisionId,
              sceneId: input.scene.id,
            }),
          );
          continue;
        }
        const accepted =
          segmented.provenance.policy === SPEECH_SEGMENT_POLICY &&
          segmented.provenance.decisionPolicy === SEGMENT_RECOGNITION_POLICY
            ? reviewSegmentedCaptionRecovery(
                input,
                segmented.input,
                segmented.independent,
                segmented.provenance.receipts,
                authoredReview,
              )
            : undefined;
        const evidenceSha256 = await saveEvidence(
          options.dataDir,
          options.revisionId,
          {
            schemaVersion: 1,
            method: SEGMENT_RECOGNITION_POLICY,
            revisionId: options.revisionId,
            sceneId: input.scene.id,
            originalAudio: input.source.asset,
            originalPrimary: input.record,
            originalIndependent: candidate,
            freshSpeech: segmented.speech,
            freshPrimary: segmented.input.record,
            freshIndependent: segmented.independent,
            segmentProvenance: segmented.provenance,
            accepted: !!accepted,
          },
        );
        options.signal.throwIfAborted();
        if (accepted) {
          await segmented.commit();
          entry.input = segmented.input;
          entry.result = accepted;
        }
        console.log(
          JSON.stringify({
            event: "media.caption.segmented-recovery",
            revisionId: options.revisionId,
            sceneId: input.scene.id,
            evidenceSha256,
            accepted: !!accepted,
          }),
        );
      } else if (options.regenerate && !regenerated) {
        // Reserve once for this revision and original audio, even across
        // process restarts or manual retries. A crash leaves a review hold.
        const dir = join(
          options.dataDir,
          "caption-automatic-recovery",
          hash(options.revisionId),
        );
        const marker = join(
          dir,
          hash("fresh-v1:" + input.scene.id + ":" + input.source.asset.sha256) +
            ".attempt",
        );
        await options.beforeInference?.();
        options.signal.throwIfAborted();
        try {
          await writeFile(marker, "reserved\n", { flag: "wx", mode: 0o600 });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
          throw error;
        }
        regenerated = true;
        const fresh = await options.regenerate(input, alternate.provider);
        const accepted = reviewFreshCaptionRecovery(
          input,
          fresh.input,
          fresh.independent,
          authoredReview,
        );
        const evidenceSha256 = await saveEvidence(
          options.dataDir,
          options.revisionId,
          {
            schemaVersion: 1,
            method: "fresh-speech-dual-exact-script-v1",
            revisionId: options.revisionId,
            sceneId: input.scene.id,
            originalAudio: input.source.asset,
            originalPrimary: input.record,
            originalIndependent: candidate,
            freshSpeech: fresh.speech,
            freshPrimary: fresh.input.record,
            freshIndependent: fresh.independent,
            alternateModelSha256: alternate.modelSha256,
            accepted: !!accepted,
          },
        );
        options.signal.throwIfAborted();
        if (accepted) {
          await fresh.commit();
          entry.input = fresh.input;
          entry.result = accepted;
        }
        console.log(
          JSON.stringify({
            event: "media.caption.fresh-speech-recovery",
            revisionId: options.revisionId,
            sceneId: input.scene.id,
            evidenceSha256,
            accepted: !!accepted,
          }),
        );
      }
    } catch (error) {
      options.signal.throwIfAborted();
      if (!(error instanceof CaptionError)) throw error;
      console.log(
        JSON.stringify({
          event: "media.caption.automatic-recovery-held",
          revisionId: options.revisionId,
          sceneId: input.scene.id,
          code: error.code,
        }),
      );
    }
  }
  return reviewed;
}
