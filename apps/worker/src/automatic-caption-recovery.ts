import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  eligibleAutomaticCaptionRecovery,
  reviewAutomaticCaptionRecovery,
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
    alternate: (
      primary: string,
    ) => Promise<
      { provider: CaptionProvider; modelSha256: string } | undefined
    >;
  },
) {
  const reviewed = reviewMeasuredCaptionBatch(inputs, authoredReview);
  let attempts = 0;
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
      if (!eligibleAutomaticCaptionRecovery(input.record, input.source))
        continue;
      attempts++;
      const alternate = await options.alternate(input.record.provider);
      if (!alternate || alternate.provider.id === input.record.provider)
        continue;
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
          method: "independent-whisper-exact-script-v1",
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
      if (recovered) entry.result = recovered;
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
