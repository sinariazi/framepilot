import { createHash, randomUUID } from "node:crypto";
import {
  link,
  mkdir,
  readdir,
  readFile,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  CaptionRecoveryRequestSchema,
  CaptionRecoveryReceiptSchema,
  IdSchema,
  type CaptionRecoveryReceipt,
  type CaptionRecoveryRequest,
} from "@framepilot/schemas";
import { CaptionError, validateCaptions } from "./captions.ts";
import {
  validateCaptionRecord,
  type CaptionRecord,
  type CaptionSource,
} from "./caption-record.ts";
import { KOKORO_ID } from "./kokoro.ts";
import { QWEN_ID } from "./qwen.ts";

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const spacing = (value: string) => value.trim().replace(/\s+/gu, " ");

export function captionRecoveryEvidence(
  record: CaptionRecord,
  source: CaptionSource,
) {
  const raw = validateCaptionRecord(record, source);
  if (
    !["en", "en-us"].includes(source.language.toLowerCase()) ||
    source.asset.mimeType !== "audio/wav" ||
    source.asset.provenance.source !== "generated" ||
    ![KOKORO_ID, QWEN_ID].some(
      (id) => id === source.asset.provenance.provider,
    ) ||
    !["whisper-cpp-base.en", "whisper-cpp-small.en"].includes(raw.provider) ||
    digest(source.transcript) !== source.narrationHash ||
    raw.cues.length > 64 ||
    raw.cues.some((cue) => cue.text.length > 120)
  )
    throw new CaptionError(
      "INVALID_INPUT",
      "Unsupported caption recovery evidence.",
    );
  return {
    rawSha256: digest(JSON.stringify(raw)),
    audioAssetId: raw.audioAssetId,
    audioSha256: raw.audioSha256,
    rawCues: raw.cues,
  };
}

export function verifyCaptionRecovery(
  revisionId: string,
  record: CaptionRecord,
  source: CaptionSource,
  input: CaptionRecoveryReceipt,
) {
  const receipt = CaptionRecoveryReceiptSchema.parse(input);
  const evidence = captionRecoveryEvidence(record, source);
  if (
    receipt.revisionId !== revisionId ||
    receipt.sceneId !== source.sceneId ||
    receipt.rawSha256 !== evidence.rawSha256 ||
    receipt.audioSha256 !== evidence.audioSha256 ||
    receipt.audioAssetId !== evidence.audioAssetId ||
    digest(JSON.stringify(validateCaptionRecord(receipt.rawRecord, source))) !==
      evidence.rawSha256
  )
    throw new CaptionError("STALE", "Caption recovery evidence changed.");
  if (
    receipt.texts.length !== evidence.rawCues.length ||
    spacing(receipt.texts.join(" ")) !== spacing(source.transcript)
  )
    throw new CaptionError(
      "INVALID_CUES",
      "Corrected cues must reproduce the complete approved script exactly.",
    );
  // The reviewer confirms each timed cue against playback. No new timestamps,
  // cue IDs, semantic edits, number substitutions or inferred word timings.
  return validateCaptions(
    evidence.rawCues.map((cue, i) => ({
      ...cue,
      text: receipt.texts[i]!.trim(),
    })),
    source.asset.durationMs,
  );
}

export function makeCaptionRecovery(
  revisionId: string,
  record: CaptionRecord,
  source: CaptionSource,
  request: CaptionRecoveryRequest,
) {
  const receipt = CaptionRecoveryReceiptSchema.parse({
    ...CaptionRecoveryRequestSchema.parse(request),
    schemaVersion: 1,
    revisionId,
    reviewedAt: new Date().toISOString(),
    rawRecord: validateCaptionRecord(record, source),
  });
  verifyCaptionRecovery(revisionId, record, source, receipt);
  return receipt;
}

function receiptDirectory(dataDir: string, revisionId: string) {
  return join(dataDir, "caption-recovery", digest(IdSchema.parse(revisionId)));
}
function receiptPath(
  dataDir: string,
  revisionId: string,
  sceneId: string,
  rawSha256: string,
) {
  const key = digest(JSON.stringify([IdSchema.parse(sceneId), rawSha256]));
  return join(receiptDirectory(dataDir, revisionId), key + ".json");
}
export async function captionRecoveryCount(
  dataDir: string,
  revisionId: string,
) {
  try {
    return (await readdir(receiptDirectory(dataDir, revisionId))).filter(
      (name) => /^[a-f0-9]{64}\.json$/.test(name),
    ).length;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
}

export async function hasCaptionRecovery(dataDir: string, revisionId: string) {
  return (await captionRecoveryCount(dataDir, revisionId)) > 0;
}

export async function readCaptionRecovery(
  dataDir: string,
  revisionId: string,
  record: CaptionRecord,
  source: CaptionSource,
) {
  // Ordinary eligible records only. Unsupported providers cannot opt in.
  let evidence;
  try {
    evidence = captionRecoveryEvidence(record, source);
  } catch (error) {
    if (error instanceof CaptionError && error.code === "INVALID_INPUT")
      return undefined;
    throw error;
  }
  const path = receiptPath(
    dataDir,
    revisionId,
    source.sceneId,
    evidence.rawSha256,
  );
  let bytes: string;
  try {
    bytes = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const receipt = CaptionRecoveryReceiptSchema.parse(JSON.parse(bytes));
  verifyCaptionRecovery(revisionId, record, source, receipt);
  return receipt;
}

export async function saveCaptionRecovery(
  dataDir: string,
  revisionId: string,
  record: CaptionRecord,
  source: CaptionSource,
  receipt: CaptionRecoveryReceipt,
) {
  verifyCaptionRecovery(revisionId, record, source, receipt);
  const path = receiptPath(
    dataDir,
    revisionId,
    source.sceneId,
    receipt.rawSha256,
  );
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = path + "." + randomUUID() + ".tmp";
  await writeFile(temp, JSON.stringify(receipt, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  try {
    // Atomic no-overwrite publication; parallel submissions cannot replace
    // the listening evidence accepted for this exact checkpoint.
    await link(temp, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const existing = await readCaptionRecovery(
      dataDir,
      revisionId,
      record,
      source,
    );
    if (
      !existing ||
      JSON.stringify(existing.texts) !== JSON.stringify(receipt.texts)
    )
      throw new CaptionError(
        "STALE",
        "A different review already exists for this checkpoint.",
      );
  } finally {
    await unlink(temp);
  }
}
