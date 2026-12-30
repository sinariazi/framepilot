import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  aggregateSegmentRecognition,
  assemblePcmSegments,
  corroboratedSegmentRecognition,
  SEGMENT_RECOGNITION_POLICY,
  exactRecognition,
  generateCaptionRecord,
  inspectPcmWav,
  MAX_SPEECH_SEGMENTS,
  planSpeechSegments,
  splitFailedSpeechSegment,
  SPEECH_SEGMENT_POLICY,
  QWEN_ID,
  QwenBatchFailure,
  synthesizeScene,
  validateCaptionRecord,
  type AssetStore,
  type CaptionProvider,
  type CaptionRecord,
  type CaptionSource,
  type MeasuredCaptionInput,
  type SpeechProvider,
  type SceneSpeechSettings,
  type SceneSpeechRecord,
} from "@framepilot/media";
import { isQwenDeferCode } from "@framepilot/runtime";
import { checkedSpeech } from "./artifact-cache.ts";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const spacing = (s: string) => s.trim().replace(/\s+/gu, " ");
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";
const MAX_ADAPTIVE_PASSES = 6;
const MAX_DEEP_SPLITS = 3;
type Receipt = {
  identity: string;
  source: CaptionSource;
  primary: CaptionRecord;
  alternate: CaptionRecord;
  accepted: boolean;
};

async function readReceipt<T>(path: string): Promise<T | undefined> {
  try {
    const envelope = JSON.parse(await readFile(path, "utf8")) as {
      payload: T;
      sha256: string;
    };
    if (
      !envelope.payload ||
      digest(JSON.stringify(envelope.payload)) !== envelope.sha256
    )
      throw new Error("Segment recovery checkpoint checksum mismatch.");
    return envelope.payload;
  } catch (e) {
    if (missing(e)) return undefined;
    throw e;
  }
}
async function publishReceipt(path: string, receipt: object) {
  const temp = path + "." + randomUUID() + ".tmp";
  await writeFile(
    temp,
    JSON.stringify({
      payload: receipt,
      sha256: digest(JSON.stringify(receipt)),
    }) + "\n",
    {
      flag: "wx",
      mode: 0o600,
    },
  );
  try {
    await link(temp, path);
  } finally {
    await unlink(temp);
  }
}

export async function recoverSegmentedSpeech(
  input: MeasuredCaptionInput,
  options: {
    dataDir: string;
    revisionId: string;
    store: AssetStore;
    provider: SpeechProvider;
    primary: CaptionProvider;
    alternate: CaptionProvider;
    settings: SceneSpeechSettings;
    fingerprints: { speech: string; caption: string; alternate: string };
    signal: AbortSignal;
    beforeInference?: () => Promise<void>;
  },
) {
  const { store, provider, primary, alternate, settings, signal } = options;
  if (
    input.recovery ||
    input.source.transcript !== input.scene.narration ||
    input.source.narrationHash !== digest(input.scene.narration) ||
    provider.id !== QWEN_ID ||
    primary.id === alternate.id ||
    input.record.provider !== primary.id ||
    !["en", "en-us"].includes(settings.language.toLowerCase())
  )
    return undefined;
  const plan = planSpeechSegments(input.scene.narration);
  if (
    !plan.length ||
    plan.length > MAX_SPEECH_SEGMENTS ||
    spacing(plan.join(" ")) !== spacing(input.scene.narration)
  )
    return undefined;
  // Bound attempts across process restarts and fingerprint changes. The path is
  // revision + original audio + policy. Fingerprints must match every receipt.
  const key = digest(
    JSON.stringify([
      SPEECH_SEGMENT_POLICY,
      options.revisionId,
      input.scene.id,
      input.source.asset.sha256,
    ]),
  );
  const dir = join(options.dataDir, "caption-segment-recovery", key);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const fingerprint = digest(
    JSON.stringify({
      policy: SPEECH_SEGMENT_POLICY,
      revision: options.revisionId,
      original: input.source.asset.sha256,
      narration: input.source.narrationHash,
      provider: provider.id,
      voice: settings.voiceId,
      language: settings.language,
      speed: settings.speed,
      primary: primary.id,
      alternate: alternate.id,
      fingerprints: options.fingerprints,
    }),
  );

  async function checkSource(source: CaptionSource, text: string) {
    signal.throwIfAborted();
    if (
      source.sceneId !== input.scene.id ||
      source.transcript !== text ||
      source.narrationHash !== digest(text) ||
      source.language !== settings.language ||
      source.asset.provenance.source !== "generated" ||
      source.asset.provenance.provider !== provider.id
    )
      throw new Error("Segment recovery checkpoint identity mismatch.");
    const loaded = await store.read(source.asset.id);
    const pcm = inspectPcmWav(loaded.bytes);
    if (
      !isDeepStrictEqual(loaded.asset, source.asset) ||
      pcm.sampleRate !== 24000 ||
      !pcm.peak ||
      pcm.peak >= 32767 ||
      pcm.durationMs !== source.asset.durationMs
    )
      throw new Error("Segment recovery checkpoint audio changed.");
    return loaded.bytes;
  }
  async function checkReceipt(
    receipt: Receipt,
    identity: string,
    text: string,
  ) {
    if (
      receipt.identity !== identity ||
      receipt.primary.provider !== primary.id ||
      receipt.alternate.provider !== alternate.id
    )
      throw new Error("Segment recovery checkpoint identity mismatch.");
    const bytes = await checkSource(receipt.source, text);
    const first = exactRecognition(receipt.primary, receipt.source);
    const second = exactRecognition(receipt.alternate, receipt.source);
    if ((first && second) !== receipt.accepted)
      throw new Error("Segment recovery checkpoint decision mismatch.");
    return {
      receipt,
      bytes,
      decision: corroboratedSegmentRecognition(
        receipt.primary,
        receipt.alternate,
        receipt.source,
      ),
    };
  }

  async function attempt(text: string, position: string) {
    const identity = digest(JSON.stringify([fingerprint, position, text]));
    // Position keyed independently of fingerprint so an unchecked runtime
    // change cannot create an unlimited new attempt budget.
    const path = join(dir, digest(position) + ".json");
    const saved = await readReceipt<Receipt>(path);
    if (saved) {
      const restored = await checkReceipt(saved, identity, text);
      console.log(
        JSON.stringify({
          event: "media.caption.segment-restored",
          revisionId: options.revisionId,
          sceneId: input.scene.id,
          position,
          decision: restored.decision ?? "held",
        }),
      );
      return restored;
    }
    const stagePath = path + ".speech.json";
    const staged = await readReceipt<{
      identity: string;
      source: CaptionSource;
    }>(stagePath);
    let source: CaptionSource;
    if (staged) {
      if (staged.identity !== identity)
        throw new Error("Segment recovery checkpoint identity mismatch.");
      source = staged.source;
      await checkSource(source, text);
    } else {
      await options.beforeInference?.();
      signal.throwIfAborted();
      const marker = path + ".attempt";
      try {
        await writeFile(marker, identity + "\n", { flag: "wx", mode: 0o600 });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST") return undefined;
        throw e;
      }
      let made;
      try {
        made = await provider.synthesize({
          text,
          language: settings.language,
          voiceId: settings.voiceId,
          speed: settings.speed,
          signal,
        });
      } catch (e) {
        if (
          e instanceof QwenBatchFailure &&
          isQwenDeferCode(e.reason) &&
          !e.completed.length
        )
          await unlink(marker);
        throw e;
      }
      signal.throwIfAborted();
      const pcm = inspectPcmWav(made.bytes);
      if (
        pcm.sampleRate !== 24000 ||
        !pcm.peak ||
        pcm.peak >= 32767 ||
        made.description.durationMs !== pcm.durationMs ||
        made.description.provenance.source !== "generated" ||
        made.description.provenance.provider !== provider.id
      )
        throw new Error("Invalid generated speech segment.");
      const asset = await store.put(made.bytes, made.description);
      if (asset.kind !== "audio")
        throw new Error("Expected speech segment asset.");
      source = {
        sceneId: input.scene.id,
        narrationHash: digest(text),
        language: settings.language,
        asset,
        transcript: text,
      };
      signal.throwIfAborted();
      await publishReceipt(stagePath, { identity, source });
    }

    async function recognize(captionProvider: CaptionProvider, suffix: string) {
      const recordPath = path + suffix;
      const previous = await readReceipt<{
        identity: string;
        record: CaptionRecord;
      }>(recordPath);
      if (previous) {
        if (
          previous.identity !== identity ||
          previous.record.provider !== captionProvider.id
        )
          throw new Error("Segment recognition checkpoint identity mismatch.");
        return validateCaptionRecord(previous.record, source);
      }
      await options.beforeInference?.();
      const record = await generateCaptionRecord(
        captionProvider,
        store,
        source,
        signal,
      );
      signal.throwIfAborted();
      await publishReceipt(recordPath, { identity, record });
      return record;
    }
    const first = await recognize(primary, ".primary.json");
    const second = await recognize(alternate, ".alternate.json");
    const primaryExact = exactRecognition(first, source);
    const alternateExact = exactRecognition(second, source);
    const accepted = primaryExact && alternateExact;
    const receipt: Receipt = {
      identity,
      source,
      primary: first,
      alternate: second,
      accepted,
    };
    signal.throwIfAborted();
    await publishReceipt(path, receipt);
    const decision = corroboratedSegmentRecognition(first, second, source);
    console.log(
      JSON.stringify({
        event: "media.caption.segment-recovery",
        revisionId: options.revisionId,
        sceneId: input.scene.id,
        position,
        accepted: !!decision,
        legacyDualExact: accepted,
        decision: decision ?? "held",
      }),
    );
    return checkReceipt(receipt, identity, text);
  }

  const verified: NonNullable<Awaited<ReturnType<typeof attempt>>>[] = [];
  let adaptive = 0;
  let held = false;
  let deepSplits = 0;
  for (const [i, text] of plan.entries()) {
    signal.throwIfAborted();
    const first = await attempt(text, String(i));
    if (first?.decision) {
      verified.push(first);
      continue;
    }
    // A crashed/reserved attempt is held; do not retry an uncertain operation.
    if (!first || adaptive >= MAX_ADAPTIVE_PASSES) {
      held = true;
      continue;
    }
    adaptive++;
    const smaller = splitFailedSpeechSegment(text);
    const children: typeof verified = [];
    let completed = 0;
    for (const [j, part] of smaller.entries()) {
      const result = await attempt(part, i + "." + j);
      if (result?.decision) {
        children.push(result);
        completed++;
        continue;
      }
      // A second clause split is permitted only for an unresolved, completed
      // child with a real boundary. Keep spent v1 reservations and never loop.
      const pieces = splitFailedSpeechSegment(part);
      if (!result || pieces.length !== 2 || deepSplits >= MAX_DEEP_SPLITS)
        continue;
      deepSplits++;
      const grandchildren = [];
      for (const [k, piece] of pieces.entries()) {
        const child = await attempt(piece, i + "." + j + "." + k);
        if (child?.decision) grandchildren.push(child);
      }
      if (grandchildren.length === pieces.length) {
        children.push(...grandchildren);
        completed++;
      }
    }
    if (completed === smaller.length) verified.push(...children);
    else held = true;
  }
  if (
    held ||
    spacing(verified.map((v) => v.receipt.source.transcript).join(" ")) !==
      spacing(input.scene.narration)
  )
    return undefined;
  const assembled = assemblePcmSegments(verified.map((v) => v.bytes));
  // Reuse the identical assembled asset on a later retry; never register a
  // second candidate merely because review or a later workflow phase held.
  const assembledSha256 = createHash("sha256")
    .update(assembled.bytes)
    .digest("hex");
  const assemblyIdentity = digest(
    JSON.stringify([
      SEGMENT_RECOGNITION_POLICY,
      fingerprint,
      assembledSha256,
      verified.map((v) => [
        v.receipt.identity,
        v.receipt.source.asset.id,
        v.receipt.source.asset.sha256,
      ]),
    ]),
  );
  const assemblyPath = join(dir, "assembly-" + assemblyIdentity + ".json");
  const savedAssembly = await readReceipt<{
    identity: string;
    speech: SceneSpeechRecord;
  }>(assemblyPath);
  if (savedAssembly && savedAssembly.identity !== assemblyIdentity)
    throw new Error("Segment assembly checkpoint identity mismatch.");
  const speech =
    savedAssembly?.speech ??
    (await synthesizeScene(
      {
        id: provider.id,
        async synthesize() {
          return {
            bytes: assembled.bytes,
            description: {
              kind: "audio",
              mimeType: "audio/wav",
              durationMs: assembled.durationMs,
              provenance: { source: "generated", provider: provider.id },
            },
          };
        },
      },
      store,
      input.scene,
      settings,
    ));
  const source = await checkedSpeech(
    speech,
    input.scene,
    settings.language,
    provider.id,
    settings.voiceId,
    settings.speed,
    store,
  );
  if (
    !source ||
    source.asset.sha256 !== assembledSha256 ||
    source.asset.durationMs !== assembled.durationMs ||
    source.asset.provenance.source !== "generated" ||
    source.asset.provenance.provider !== provider.id
  )
    throw new Error("Assembled speech failed validation.");
  signal.throwIfAborted();
  if (!savedAssembly)
    await publishReceipt(assemblyPath, { identity: assemblyIdentity, speech });

  // Preserve the actual primary and secondary records, including raw text.
  // Never label a mixed selection as a single Whisper model.
  const receipts = verified.map((v, i) => ({
    ...v.receipt,
    decision: v.decision!,
    offsetMs: assembled.offsetsMs[i]!,
  }));
  const fresh = {
    ...input,
    source,
    record: aggregateSegmentRecognition(
      receipts,
      source,
      "primary",
      primary.id,
    ),
  };
  const independent = aggregateSegmentRecognition(
    receipts,
    source,
    "alternate",
    alternate.id,
  );
  return {
    input: fresh,
    independent,
    speech,
    provenance: {
      policy: SPEECH_SEGMENT_POLICY,
      decisionPolicy: SEGMENT_RECOGNITION_POLICY,
      fingerprint,
      receipts,
    } as const,
  };
}
