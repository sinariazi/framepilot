import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  aggregateSegmentRecognition,
  assemblePcmSegments,
  corroboratedSegmentRecognition,
  SEGMENT_RECOGNITION_POLICY,
  legacyExactRecognition,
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
    parent?: { revisionId: string; source: CaptionSource } | undefined;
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
  function scope(revisionId: string, original: CaptionSource) {
    const key = digest(
      JSON.stringify([
        SPEECH_SEGMENT_POLICY,
        revisionId,
        input.scene.id,
        original.asset.sha256,
      ]),
    );
    const dir = join(options.dataDir, "caption-segment-recovery", key);

    const fingerprint = digest(
      JSON.stringify({
        policy: SPEECH_SEGMENT_POLICY,
        revision: revisionId,
        original: original.asset.sha256,
        narration: original.narrationHash,
        provider: provider.id,
        voice: settings.voiceId,
        language: settings.language,
        speed: settings.speed,
        primary: primary.id,
        alternate: alternate.id,
        fingerprints: options.fingerprints,
      }),
    );

    return { dir, fingerprint };
  }
  const { dir, fingerprint } = scope(options.revisionId, input.source);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const inherited = new Map<
    string,
    { revisionId: string; position: string; original: string }
  >();
  const parent = options.parent;
  const previous =
    parent &&
    parent.revisionId !== options.revisionId &&
    parent.source.sceneId === input.scene.id &&
    parent.source.language === settings.language &&
    parent.source.narrationHash === digest(parent.source.transcript)
      ? planSpeechSegments(parent.source.transcript)
      : [];
  async function priorClip(text: string) {
    if (!parent || previous.length > MAX_SPEECH_SEGMENTS) return;
    const i = previous.indexOf(text);
    if (
      i < 0 ||
      previous.lastIndexOf(text) !== i ||
      plan.indexOf(text) !== plan.lastIndexOf(text)
    )
      return;
    const prior = scope(parent.revisionId, parent.source);
    const position = String(i);
    const identity = digest(
      JSON.stringify([prior.fingerprint, position, text]),
    );
    const receipt = await readReceipt<Receipt>(
      join(prior.dir, digest(position) + ".json"),
    );
    if (receipt?.identity !== identity) return;
    const clip = await checkReceipt(receipt, identity, text);
    if (!clip.decision) return;
    inherited.set(identity, {
      revisionId: parent.revisionId,
      position,
      original: parent.source.asset.sha256,
    });
    console.log(
      JSON.stringify({
        event: "media.caption.segment-inherited",
        revisionId: options.revisionId,
        sourceRevisionId: parent.revisionId,
        sceneId: input.scene.id,
        position,
        decision: clip.decision,
      }),
    );
    return clip;
  }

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
    const first = legacyExactRecognition(receipt.primary, receipt.source);
    const second = legacyExactRecognition(receipt.alternate, receipt.source);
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

  async function attempt(
    text: string,
    position: string,
    context?: ReturnType<typeof assemblePcmSegments>,
  ) {
    const expectedHash =
      context && createHash("sha256").update(context.bytes).digest("hex");
    function checkContext(source: CaptionSource) {
      if (expectedHash && source.asset.sha256 !== expectedHash)
        throw new Error("Context recording differs from its measured parts.");
    }
    const identity = digest(JSON.stringify([fingerprint, position, text]));
    // Position keyed independently of fingerprint so an unchecked runtime
    // change cannot create an unlimited new attempt budget.
    const path = join(dir, digest(position) + ".json");
    const saved = await readReceipt<Receipt>(path);
    if (saved) {
      checkContext(saved.source);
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
      if (restored.decision || !/^\d+$/.test(position)) return restored;
      return (await priorClip(text)) ?? restored;
    }
    if (/^\d+$/.test(position)) {
      const prior = await priorClip(text);
      if (prior) return prior;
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
      checkContext(source);
      await checkSource(source, text);
    } else if (context) {
      // Only concatenate previously checked audio. This branch cannot invoke TTS.
      signal.throwIfAborted();
      const asset = await store.put(context.bytes, {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: context.durationMs,
        provenance: { source: "generated", provider: provider.id },
      });
      if (asset.kind !== "audio") throw Error("Expected context audio.");
      source = {
        sceneId: input.scene.id,
        narrationHash: digest(text),
        language: settings.language,
        asset,
        transcript: text,
      };
      checkContext(source);
      await checkSource(source, text);
      signal.throwIfAborted();
      await publishReceipt(stagePath, { identity, source });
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
    const primaryExact = legacyExactRecognition(first, source);
    const alternateExact = legacyExactRecognition(second, source);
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
  const groups: {
    clips: typeof verified;
    resolved: boolean;
    split?: typeof verified;
  }[] = [];
  let adaptive = 0;
  let held = false;
  let deepSplits = 0;
  for (const [i, text] of plan.entries()) {
    signal.throwIfAborted();
    const first = await attempt(text, String(i));
    if (first?.decision) {
      groups.push({ clips: [first], resolved: true });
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
    const split: typeof verified = [];
    let completed = 0;
    for (const [j, part] of smaller.entries()) {
      const result = await attempt(part, i + "." + j);
      if (result) split.push(result);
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
        if (!child) held = true;
        if (child?.decision) grandchildren.push(child);
      }
      if (grandchildren.length === pieces.length) {
        children.push(...grandchildren);
        completed++;
      }
    }
    if (completed === smaller.length)
      groups.push({ clips: children, resolved: true });
    else if (split.length !== smaller.length) held = true;
    else
      groups.push({
        clips: [first],
        resolved: false,
        split: smaller.length > 1 ? split : undefined,
      });
  }
  if (held) return undefined;

  // Find a complete partition of the script. Prefer verified single groups.
  // A held group can also be measured with one adjacent passage, without
  // changing words, guessing cue times or transferring old recognition.
  const paths = new Map<number, typeof verified>([[0, []]]);
  let windows = 0;
  for (const [i, group] of groups.entries()) {
    signal.throwIfAborted();
    const prefix = paths.get(i);
    if (!prefix) continue;
    if (group.resolved && !paths.has(i + 1))
      paths.set(i + 1, [...prefix, ...group.clips]);
    const next = groups[i + 1];
    if (!next || (paths.has(i + 1) && next.resolved) || paths.has(i + 2))
      continue;
    const variants = [[...group.clips, ...next.clips]];
    if (group.split || next.split)
      variants.push([
        ...(group.split ?? group.clips),
        ...(next.split ?? next.clips),
      ]);
    for (const clips of variants) {
      if (windows >= 6) break;
      const text = clips.map((c) => c.receipt.source.transcript).join(" ");
      if (
        text.split(/\s+/u).length > 48 ||
        clips.reduce((n, c) => n + c.receipt.source.asset.durationMs + 100, 0) >
          30000
      )
        continue;
      windows++;
      const position =
        "context-v1-" +
        i +
        "-" +
        digest(
          JSON.stringify(
            clips.map((c) => [
              c.receipt.identity,
              c.receipt.source.asset.sha256,
            ]),
          ),
        );
      const window = await attempt(
        text,
        position,
        assemblePcmSegments(clips.map((c) => c.bytes)),
      );
      if (window?.decision) {
        paths.set(i + 2, [...prefix, window]);
        break;
      }
    }
  }
  const complete = paths.get(groups.length);
  if (!complete) return undefined;
  verified.push(...complete);
  if (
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
      // Assembly identity depends on exact bytes/inputs, not on the
      // current recognition decision version. Keep the existing namespace.
      "segment-corroboration-v2",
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
    ...(inherited.has(v.receipt.identity)
      ? { inheritedFrom: inherited.get(v.receipt.identity) }
      : {}),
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
