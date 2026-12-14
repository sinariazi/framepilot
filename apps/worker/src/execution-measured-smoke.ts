import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createReadStream,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  OllamaProvider,
  type GenerationRequest,
  type GenerationResult,
} from "@framepilot/ai";
import {
  generateCaptionRecord,
  inspectPcmWav,
  KokoroSpeechProvider,
  loadCaptionSource,
  LocalAssetStore,
  reconcileCaptionRecord,
  synthesizeScene,
  validateCaptionRecord,
  WhisperCaptionProvider,
} from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  APPROVED_LOCAL_MODEL,
  AUTHORED_QUEUE_DIRECTOR_VERSION,
  AssetSchema,
  CreativeBriefSchema,
  ScriptSchema,
  VideoManifestSchema,
  StoryboardSchema,
  compileBoundExecution,
  executionExampleReady,
} from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import {
  COMPONENT_VERSION,
  validateNarratedManifest,
} from "@framepilot/video/contracts";
import {
  planMeasuredChoreography,
  type MeasuredChoreographyOptions,
} from "./measured-choreography.ts";

// Evidence-specific engineering test, not a second production workflow.
// Historical mode pins the real Gemma-authored example reviewed at 20aca193.
// Authored queue mode consumes the unchanged accepted local draft and checks
// its authoring receipts. Other scenes are excluded, not approved or changed.
const sourceSha =
  "d8fe064f1c84f1b6ff653aa094a7ea83b90c1596c8eff787ec19e407e6eee965";
const scriptSha =
  "d5948c6c48509c52f229852b37b576e0cf5c0b685fa1864a8428460363598ab3";
const modelDigest =
  "c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6";
const sha = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
// Exact existing Studio Midnight theme snapshot (project-form.ts).
const theme = {
  schemaVersion: 1,
  id: "midnight",
  name: "Midnight",
  background: "#172033",
  foreground: "#F4F6FA",
  accent: "#A99BF8",
  font: "sans",
};

async function main() {
  const root = findWorkspaceRoot();
  const authoredQueue = process.argv[2] === "--authored-queue";
  assert.ok(
    authoredQueue
      ? process.argv.length === 4 ||
          (process.argv.length === 6 && process.argv[4] === "--realign-small")
      : process.argv.length === 3 ||
          (process.argv.length === 5 && process.argv[3] === "--resume-media") ||
          (process.argv.length === 6 &&
            process.argv[3] === "--resume-media" &&
            process.argv[5] === "--reconcile-captions"),
    "Supply --authored-queue <accepted authoring directory> [--realign-small <failed measured directory>] or retained storyboard-result.json [--resume-media <original raw evidence directory> [--reconcile-captions]].",
  );
  const smallReplay =
    authoredQueue && process.argv.length === 6
      ? resolve(root, process.argv[5]!)
      : undefined;
  const resume =
    !authoredQueue && process.argv.length >= 5
      ? resolve(root, process.argv[4]!)
      : undefined;
  const reconcileCaptions = authoredQueue || process.argv.length === 6;
  const sourcePath = authoredQueue
    ? resolve(root, process.argv[3]!, "draft.json")
    : resolve(root, process.argv[2]!);
  const bytes = readFileSync(sourcePath);
  const scriptBytes = readFileSync(
    join(dirname(sourcePath), "accepted-script.json"),
  );
  const source = JSON.parse(bytes.toString("utf8"));
  const retained = JSON.parse(scriptBytes.toString("utf8"));
  assert.equal(retained.model, APPROVED_LOCAL_MODEL);
  const script = ScriptSchema.parse(retained.data);
  if (authoredQueue) {
    const read = (name: string) =>
      JSON.parse(readFileSync(join(dirname(sourcePath), name), "utf8"));
    const outcome = read("outcome.json");
    assert.equal(outcome.passed, true);
    assert.equal(outcome.scope, "authoring-only");
    assert.equal(outcome.detailedQueue, true);
    assert.equal(outcome.scriptReplay, false);
    assert.equal(outcome.manualCreativeEdits, false);
    assert.equal(outcome.measuredMedia, false);
    assert.equal(outcome.executionBinding, false);
    assert.equal(outcome.rendered, false);
    assert.equal(outcome.authoredQueueExamples, 1);
    assert.equal(outcome.executionReadyExamples, 1);
    assert.equal(outcome.authoredExamples, 0);
    assert.equal(outcome.model, APPROVED_LOCAL_MODEL);
    assert.ok(
      Number.isInteger(outcome.inferenceRequests) &&
        outcome.inferenceRequests >= 2 &&
        outcome.inferenceRequests <= outcome.diagnosticLimit &&
        outcome.diagnosticLimit === 8,
    );
    assert.equal(read("model.json").digest, modelDigest);
    const brief = CreativeBriefSchema.parse(read("brief.json"));
    assert.deepEqual(CreativeBriefSchema.parse(source.brief), brief);
    assert.equal(
      brief.topic,
      "How an asynchronous API accepts an email notification job before its worker finishes",
    );
    assert.equal(brief.targetDurationSec, 60);
    assert.equal(source.status, "review");
    assert.ok(String(source.promptVersion).endsWith("/exec-v6"));
    assert.equal(source.generation.script.model, APPROVED_LOCAL_MODEL);
    assert.equal(source.generation.storyboard.model, APPROVED_LOCAL_MODEL);
    assert.deepEqual(source.generation.script, {
      model: retained.model,
      metrics: retained.metrics,
      attempts: retained.attempts,
    });
    assert.deepEqual(ScriptSchema.parse(source.script), script);
  } else {
    assert.equal(
      sha(bytes),
      sourceSha,
      "Retained storyboard fingerprint mismatch.",
    );
    assert.equal(
      sha(scriptBytes),
      scriptSha,
      "Retained script fingerprint mismatch.",
    );
    assert.equal(source.model, APPROVED_LOCAL_MODEL);
  }
  const board = StoryboardSchema.parse(
    authoredQueue ? source.storyboard : source.data,
  );
  assert.deepEqual(
    board.scenes.map(({ id, narration }) => ({ id, narration })),
    script.segments.map(({ id, narration }) => ({ id, narration })),
  );
  const eligible = board.scenes.filter((_, index) =>
    executionExampleReady(board.scenes, index),
  );
  assert.equal(eligible.length, 1);
  const scene = eligible[0]!;
  if (authoredQueue) {
    assert.ok(scene.type === "diagram" && scene.queueExample);
    const frozen = script.segments.find((segment) => segment.id === scene.id);
    assert.deepEqual(scene.queueExample, frozen?.queueExample);
    assert.equal(board.scenes.length, 6);
    assert.equal(
      board.scenes.filter(
        (item) =>
          item.type === "diagram" && item.visualIntent === "conceptual-v1",
      ).length,
      5,
    );
  } else {
    assert.equal(scene.id, "worked_example");
  }
  assert.equal(board.themeId, theme.id);
  const selected = StoryboardSchema.parse({ ...board, scenes: [scene] });
  mkdirSync(join(root, "tmp"), { recursive: true });
  const target = mkdtempSync(join(root, "tmp", "fp060-execution-measured-"));
  const save = (name: string, value: unknown) =>
    writeFileSync(join(target, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  console.log("Evidence: " + target);
  save("source.json", {
    sourcePath,
    sourceSha: sha(bytes),
    scriptSha: sha(scriptBytes),
    authoredQueue,
    modelDigest,
    sceneId: scene.id,
    excludedScenes: board.scenes
      .filter((item) => item.id !== scene.id)
      .map((item) => item.id),
  });
  save("selected-storyboard.json", selected);
  if (authoredQueue) {
    writeFileSync(join(target, "accepted-draft.json"), bytes, {
      flag: "wx",
      mode: 0o600,
    });
    writeFileSync(join(target, "accepted-script.json"), scriptBytes, {
      flag: "wx",
      mode: 0o600,
    });
    save(
      "authoring-outcome.json",
      JSON.parse(
        readFileSync(join(dirname(sourcePath), "outcome.json"), "utf8"),
      ),
    );
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  const events: Parameters<
    NonNullable<MeasuredChoreographyOptions["onScene"]>
  >[0][] = [];
  let phase = "preflight";
  let inferenceRequests = 0;
  try {
    // Capture actual provider-validated creative data before the execution
    // compiler can reject it. No retry or synthetic substitution.
    class EvidenceProvider extends OllamaProvider {
      override async generate<T>(
        request: GenerationRequest<T>,
      ): Promise<GenerationResult<T>> {
        assert.equal(
          ++inferenceRequests,
          authoredQueue ? 0 : 1,
          authoredQueue
            ? "Authored queue must not call the model."
            : "Only one new director request is authorized.",
        );
        const result = await super.generate(request);
        save("model-proposal.json", result);
        return result;
      }
    }
    const provider = new EvidenceProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: APPROVED_LOCAL_MODEL,
      timeoutMs: 180_000,
    });
    const model = (await provider.listModels(controller.signal)).find(
      (item) => item.name === APPROVED_LOCAL_MODEL,
    );
    assert.equal(
      model?.digest,
      modelDigest,
      "Approved retained local model digest mismatch.",
    );
    assert.equal(
      (await provider.listRunningModels(controller.signal)).length,
      0,
      "Another Ollama model is loaded; stop before starting speech.",
    );
    save("model.json", model);
    const modelDir = resolve(root, "models", "kokoro");
    let manifest: ReturnType<typeof compileAudioTimeline>;
    let pcm: ReturnType<typeof inspectPcmWav>;
    let captions: ReturnType<typeof validateCaptionRecord>;
    if (smallReplay) {
      phase = "retained-queue-audio-verification";
      const read = (name: string) =>
        JSON.parse(readFileSync(join(smallReplay, name), "utf8"));
      const prior = read("source.json");
      assert.equal(prior.sourceSha, sha(bytes));
      assert.equal(prior.scriptSha, sha(scriptBytes));
      assert.equal(prior.modelDigest, modelDigest);
      assert.equal(prior.authoredQueue, true);
      assert.equal(prior.sceneId, scene.id);
      assert.deepEqual(
        StoryboardSchema.parse(read("selected-storyboard.json")),
        selected,
      );
      const oldOutcome = read("outcome.json");
      assert.equal(oldOutcome.passed, false);
      assert.equal(oldOutcome.phase, "script-caption-reconciliation");
      assert.equal(oldOutcome.inferenceRequests, 0);
      assert.equal(oldOutcome.rendered, false);
      const speech = read("speech.json");
      const asset = AssetSchema.parse(speech.asset);
      assert.ok(asset.kind === "audio" && asset.mimeType === "audio/wav");
      assert.equal(
        asset.sha256,
        "fdb001e322c7d99996ce6927b824a08cb1b16cc7f0ce883013b07ab0a6bcf51a",
      );
      assert.equal(asset.durationMs, 12969);
      const wav = readFileSync(join(smallReplay, "narration.wav"));
      assert.equal(sha(wav), asset.sha256);
      assert.equal(wav.byteLength, asset.sizeBytes);
      pcm = inspectPcmWav(wav);
      assert.equal(pcm.durationMs, asset.durationMs);
      assert.equal(pcm.sampleRate, 24000);
      assert.ok(pcm.peak > 0);
      const narrationHash = createHash("sha256")
        .update(scene.narration)
        .digest("hex");
      assert.equal(speech.schemaVersion, 1);
      assert.equal(speech.sceneId, scene.id);
      assert.equal(speech.language, "en-us");
      assert.equal(speech.narrationHash, narrationHash);
      assert.equal(speech.provider, "kokoro-onnx-v1.0");
      const captionSource = {
        sceneId: scene.id,
        narrationHash,
        language: "en-us",
        asset,
        transcript: scene.narration,
      };
      const previous = validateCaptionRecord(
        read("captions.json"),
        captionSource,
      );
      assert.equal(previous.provider, "whisper-cpp-base.en");
      save("previous-captions.json", previous);
      save("speech.json", speech);
      save("pcm.json", pcm);
      writeFileSync(join(target, "narration.wav"), wav, {
        flag: "wx",
        mode: 0o600,
      });
      phase = "small-caption-alignment";
      const modelPath = resolve(root, "models/whisper/ggml-small.en.bin");
      const modelHash = createHash("sha256");
      for await (const chunk of createReadStream(modelPath))
        modelHash.update(chunk);
      const digest = modelHash.digest("hex");
      assert.equal(
        digest,
        "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d",
      );
      const captionProvider = new WhisperCaptionProvider({
        whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
        ffmpegPath: "ffmpeg",
        modelPath,
        modelVariant: "small.en",
      });
      const cues = await captionProvider.align({
        audio: { asset, bytes: wav },
        transcript: scene.narration,
        language: "en-us",
        signal: controller.signal,
      });
      captions = validateCaptionRecord(
        { ...previous, provider: captionProvider.id, cues },
        captionSource,
      );
      save("captions.json", captions);
      save("media-replay.json", {
        source: smallReplay,
        audioSha256: asset.sha256,
        audioDurationMs: asset.durationMs,
        previousProvider: previous.provider,
        captionProvider: captions.provider,
        modelSha256: digest,
        newSpeech: false,
        newCaptionAlignment: true,
      });
      manifest = compileAudioTimeline(
        selected,
        theme,
        [
          {
            sceneId: scene.id,
            asset,
            captions: captions.cues,
            pauseAfterMs: 0,
          },
        ],
        {
          manifestId: "fp060-measured-example",
          projectId: "fp060-measured-review",
          revisionId: "retained-authoring-review",
          componentVersion: COMPONENT_VERSION,
          seed: 42,
        },
      );
    } else if (resume) {
      phase = "retained-media-verification";
      const read = (name: string) =>
        JSON.parse(readFileSync(join(resume, name), "utf8"));
      const prior = read("source.json");
      assert.equal(prior.sourceSha, sourceSha);
      assert.equal(prior.scriptSha, scriptSha);
      assert.equal(prior.modelDigest, modelDigest);
      assert.equal(prior.sceneId, scene.id);
      const old = VideoManifestSchema.parse(read("source-manifest.json"));
      assert.deepEqual(
        old.scenes.map((e) => e.scene),
        selected.scenes,
      );
      assert.equal(old.scenes.length, 1);
      const entry = old.scenes[0]!;
      const asset = old.assets.find((item) => item.id === entry.audioAssetId);
      assert.ok(asset?.kind === "audio" && asset.mimeType === "audio/wav");
      assert.equal(
        asset.sha256,
        "d038d41334868283a945d46c8e307493a2e06c0b23a246c9964e205cee835d66",
      );
      assert.equal(asset.durationMs, 17278);
      const wav = readFileSync(join(resume, "narration.wav"));
      assert.equal(sha(wav), asset.sha256);
      assert.equal(wav.byteLength, asset.sizeBytes);
      pcm = inspectPcmWav(wav);
      assert.equal(pcm.durationMs, asset.durationMs);
      assert.equal(pcm.sampleRate, 24000);
      assert.ok(pcm.peak > 0);
      const speech = read("speech.json");
      const narrationHash = createHash("sha256")
        .update(scene.narration)
        .digest("hex");
      assert.equal(speech.sceneId, scene.id);
      assert.equal(speech.narrationHash, narrationHash);
      assert.equal(speech.provider, "kokoro-onnx-v1.0");
      assert.deepEqual(speech.asset, asset);
      captions = validateCaptionRecord(read("captions.json"), {
        sceneId: scene.id,
        narrationHash,
        language: "en-us",
        asset,
        transcript: scene.narration,
      });
      assert.equal(captions.provider, "whisper-cpp-base.en");
      assert.deepEqual(captions.cues, entry.captions);
      manifest = compileAudioTimeline(
        selected,
        theme,
        [
          {
            sceneId: scene.id,
            asset,
            captions: captions.cues,
            pauseAfterMs: 0,
          },
        ],
        {
          manifestId: old.id,
          projectId: old.projectId,
          revisionId: old.revisionId,
          componentVersion: old.componentVersion,
          seed: old.seed,
        },
      );
      assert.deepEqual(manifest, old);
      save("media-replay.json", {
        source: resume,
        audioSha256: asset.sha256,
        audioDurationMs: asset.durationMs,
        captionCount: captions.cues.length,
        newSpeech: false,
        newCaptionAlignment: false,
      });
      save("speech.json", speech);
      save("pcm.json", pcm);
      save("captions.json", captions);
      writeFileSync(join(target, "narration.wav"), wav, {
        flag: "wx",
        mode: 0o600,
      });
      console.log(
        "Retained measured WAV, narration, captions and timeline: VERIFIED",
      );
    } else {
      const speechProvider = new KokoroSpeechProvider({
        pythonPath:
          process.env.KOKORO_PYTHON_PATH ??
          resolve(modelDir, ".venv", "bin", "python"),
        scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
        modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
        voicesPath: resolve(modelDir, "voices-v1.0.bin"),
      });
      const captionProvider = new WhisperCaptionProvider({
        whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
        ffmpegPath: "ffmpeg",
        modelPath: resolve(root, "models/whisper/ggml-base.en.bin"),
      });
      const store = await LocalAssetStore.create(join(target, "data"));
      phase = "speech";
      console.log("Synthesizing unchanged worked example");
      const speech = await synthesizeScene(speechProvider, store, scene, {
        language: "en-us",
        voiceId: "af_sarah",
        speed: 1,
        signal: controller.signal,
      });
      const captionSource = await loadCaptionSource(
        scene,
        speech,
        "en-us",
        store,
      );
      const loaded = await store.read(captionSource.asset.id);
      pcm = inspectPcmWav(loaded.bytes);
      assert.equal(sha(loaded.bytes), captionSource.asset.sha256);
      assert.equal(pcm.durationMs, captionSource.asset.durationMs);
      assert.equal(pcm.sampleRate, 24000);
      assert.ok(pcm.peak > 0);
      save("speech.json", speech);
      save("pcm.json", pcm);
      writeFileSync(join(target, "narration.wav"), loaded.bytes, {
        flag: "wx",
        mode: 0o600,
      });
      phase = "captions";
      console.log("Measuring actual captions");
      captions = validateCaptionRecord(
        await generateCaptionRecord(
          captionProvider,
          store,
          captionSource,
          controller.signal,
        ),
        captionSource,
      );
      save("captions.json", captions);
      manifest = compileAudioTimeline(
        selected,
        theme,
        [
          {
            sceneId: scene.id,
            asset: captionSource.asset,
            captions: captions.cues,
            pauseAfterMs: 0,
          },
        ],
        {
          manifestId: "fp060-measured-example",
          projectId: "fp060-measured-review",
          revisionId: "retained-authoring-review",
          componentVersion: COMPONENT_VERSION,
          seed: 42,
        },
      );
    }
    if (reconcileCaptions) {
      phase = "script-caption-reconciliation";
      const entry = manifest.scenes[0]!;
      const asset = manifest.assets.find((a) => a.id === entry.audioAssetId);
      assert.ok(asset?.kind === "audio" && !entry.executionBinding);
      const result = reconcileCaptionRecord(captions, {
        sceneId: scene.id,
        narrationHash: createHash("sha256")
          .update(scene.narration)
          .digest("hex"),
        language: "en-us",
        asset,
        transcript: scene.narration,
      });
      const timing = (cues: typeof captions.cues) =>
        cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs }));
      assert.deepEqual(timing(result.corrected.cues), timing(captions.cues));
      save("raw-source-manifest.json", manifest);
      save("caption-reconciliation.json", result);
      save("corrected-captions.json", result.corrected);
      // A new candidate from unbound measured source, never a rewrite of a
      // prior execution binding or an approved production revision.
      manifest = VideoManifestSchema.parse({
        ...manifest,
        scenes: [{ ...entry, captions: result.corrected.cues }],
      });
      captions = result.corrected;
      console.log(
        "Script-grounded caption reconciliation: " +
          result.changes.length +
          " changed cues; measured anchors preserved",
      );
    }
    save("source-manifest.json", manifest);
    phase = "execution-director";
    console.log("Selecting execution with actual measured caption anchors");
    const resolved = await planMeasuredChoreography(
      provider,
      manifest,
      controller.signal,
      scene.id,
      {
        compactLocal: true,
        executionDirector: true,
        executionRequired: true,
        requireStandardArtwork: true,
        onScene: (event) => {
          events.push(event);
          console.log(JSON.stringify(event));
        },
      },
    );
    const entry = resolved.scenes[0]!;
    assert.deepEqual(entry.scene, scene);
    assert.ok(entry.executionBinding, "No automatic execution selection.");
    assert.equal(entry.choreography, undefined);
    assert.equal(inferenceRequests, authoredQueue ? 0 : 1);
    assert.equal(
      entry.executionBinding.promptVersion,
      authoredQueue
        ? AUTHORED_QUEUE_DIRECTOR_VERSION
        : "execution-director-cache-5.0.0",
    );
    save("execution-binding.json", entry.executionBinding);
    save("prepared-manifest.json", resolved);
    phase = "lifecycle-coverage";
    const compiled = compileBoundExecution(
      resolved,
      entry,
      entry.executionBinding,
    ).compiled;
    const plan = entry.executionBinding.plan;
    if (authoredQueue) {
      assert.deepEqual(
        plan.events.map((event) => event.action),
        ["send", "accept", "enqueue", "acknowledge", "start-work", "process"],
      );
      assert.equal(plan.requests.length, 1);
      const ack = compiled.events.find(
        (event) => event.action === "acknowledge",
      )!;
      const start = compiled.events.find(
        (event) => event.action === "start-work",
      )!;
      assert.ok(
        ack.endFrame <= start.frame,
        "Acknowledgement must precede worker delivery in this illustrative trace.",
      );
      const atAcknowledgement = compiled.at(ack.endFrame - 1);
      assert.equal(atAcknowledgement.counts.acknowledged, 1);
      assert.equal(atAcknowledgement.counts.queued, 1);
      const final = compiled.at(resolved.durationInFrames - 1);
      assert.equal(final.counts.acknowledged, 1);
      assert.equal(final.counts.running, 1);
      assert.equal(final.counts.completed, 0);
      assert.equal(final.counts.failed, 0);
      save("lifecycle.json", {
        events: compiled.events,
        atAcknowledgement,
        final,
      });
    } else {
      // The spoken example explicitly covers miss, database retrieval, fill,
      // reply and a later same-record hit. Validate coverage, never author it.
      const miss = plan.events.find((event) => event.action === "cache-miss");
      const hit = plan.events.find((event) => event.action === "cache-hit");
      assert.ok(
        miss && hit,
        "Narrated miss and subsequent hit are both required.",
      );
      assert.notEqual(miss.request, hit.request, "Distinct requests required.");
      assert.equal(
        plan.requests.length,
        2,
        "Exactly two illustrated reads required for this retained narration.",
      );
      const missRequest = plan.requests.find(
        (request) => request.id === miss.request,
      )!;
      const hitRequest = plan.requests.find(
        (request) => request.id === hit.request,
      )!;
      assert.ok(missRequest.recordKey);
      assert.equal(missRequest.recordKey, hitRequest.recordKey);
      const missActions = plan.events
        .filter((event) => event.request === miss.request)
        .map((event) => event.action);
      const hitActions = plan.events
        .filter((event) => event.request === hit.request)
        .map((event) => event.action);
      const ordered = (
        actual: readonly string[],
        required: readonly string[],
      ) => {
        let index = -1;
        for (const action of required) {
          index = actual.indexOf(action, index + 1);
          if (index < 0) return false;
        }
        return true;
      };
      assert.ok(
        ordered(missActions, [
          "send",
          "accept",
          "cache-lookup",
          "cache-miss",
          "call",
          "database-result",
          "cache-fill",
          "reply",
        ]),
        "Incomplete narrated miss lifecycle.",
      );
      assert.ok(
        ordered(hitActions, [
          "send",
          "accept",
          "cache-lookup",
          "cache-hit",
          "reply",
        ]),
        "Incomplete narrated hit lifecycle.",
      );
      assert.ok(
        !hitActions.includes("call") &&
          !hitActions.includes("database-result") &&
          !hitActions.includes("cache-fill"),
        "Cache hit must bypass the database.",
      );
      assert.ok(
        plan.events.findIndex(
          (event) => event.request === miss.request && event.action === "reply",
        ) <
          plan.events.findIndex(
            (event) => event.request === hit.request && event.action === "send",
          ),
        "Subsequent hit must follow the first reply.",
      );
      const final = compiled.at(resolved.durationInFrames - 1);
      assert.ok(final.dataStore?.cachedKeys.includes(missRequest.recordKey));
      save("lifecycle.json", {
        missActions,
        hitActions,
        recordKey: missRequest.recordKey,
        final,
      });
    }
    validateNarratedManifest(resolved, "burned-in");
    validateNarratedManifest(resolved, "sidecar");
    save("outcome.json", {
      passed: true,
      scope: authoredQueue
        ? "isolated-authored-queue-measured-example"
        : "isolated-measured-worked-example",
      authoredQueue,
      model: APPROVED_LOCAL_MODEL,
      inferenceRequests,
      reusedMeasuredMedia: Boolean(resume),
      reusedMeasuredAudio: Boolean(resume || smallReplay),
      realignedWithSmall: Boolean(smallReplay),
      proposalReplay: false,
      proposalReplays: 0,
      captionReconciliation: reconcileCaptions,
      captionEditorialApproval: false,
      audioDurationMs: pcm.durationMs,
      captionCount: captions.cues.length,
      frames: resolved.durationInFrames,
      executionBinding: true,
      rendered: false,
      fullStoryboardApproved: false,
      productionMutation: false,
    });
    console.log(
      authoredQueue
        ? "AUTHORED QUEUE MEASURED EXECUTION QUALIFIED; rendering and full storyboard remain on hold"
        : "MEASURED EXECUTION QUALIFIED; rendering and full storyboard remain on hold",
    );
  } catch (error) {
    const detail =
      error instanceof Error
        ? error.message +
          (error.cause instanceof Error ? ": " + error.cause.message : "")
        : "Unknown measured execution error";
    save("outcome.json", {
      passed: false,
      scope: authoredQueue
        ? "isolated-authored-queue-measured-example"
        : "isolated-measured-worked-example",
      authoredQueue,
      phase,
      detail,
      inferenceRequests,
      proposalReplay: false,
      proposalReplays: 0,
      captionReconciliation: reconcileCaptions,
      captionEditorialApproval: false,
      rendered: false,
      fullStoryboardApproved: false,
      productionMutation: false,
    });
    console.error(phase + ": " + detail);
    process.exitCode = 1;
  } finally {
    save("scene-events.json", events);
    process.removeListener("SIGINT", cancel);
    console.log("Evidence: " + target);
  }
}
void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Measured execution smoke failed",
  );
  process.exitCode = 1;
});
