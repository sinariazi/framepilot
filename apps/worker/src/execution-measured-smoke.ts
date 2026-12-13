import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
  synthesizeScene,
  validateCaptionRecord,
  WhisperCaptionProvider,
} from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  APPROVED_LOCAL_MODEL,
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
// This pins the real Gemma-authored example reviewed at 20aca193. Other
// scenes are excluded from this test, not approved or changed.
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
  assert.ok(
    process.argv.length === 3 ||
      (process.argv.length === 5 && process.argv[3] === "--resume-media") ||
      (process.argv.length === 6 &&
        process.argv[3] === "--resume-media" &&
        process.argv[5] === "--replay-proposal"),
    "Supply retained storyboard-result.json [--resume-media <evidence directory> [--replay-proposal]].",
  );
  const resume =
    process.argv.length >= 5 ? resolve(root, process.argv[4]!) : undefined;
  const replayProposal = process.argv.length === 6;
  const sourcePath = resolve(root, process.argv[2]!);
  const bytes = readFileSync(sourcePath);
  const scriptBytes = readFileSync(
    join(dirname(sourcePath), "accepted-script.json"),
  );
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
  const source = JSON.parse(bytes.toString("utf8"));
  const retained = JSON.parse(scriptBytes.toString("utf8"));
  assert.equal(source.model, APPROVED_LOCAL_MODEL);
  assert.equal(retained.model, APPROVED_LOCAL_MODEL);
  const board = StoryboardSchema.parse(source.data);
  const script = ScriptSchema.parse(retained.data);
  assert.deepEqual(
    board.scenes.map(({ id, narration }) => ({ id, narration })),
    script.segments.map(({ id, narration }) => ({ id, narration })),
  );
  const eligible = board.scenes.filter((_, index) =>
    executionExampleReady(board.scenes, index),
  );
  assert.equal(eligible.length, 1);
  const scene = eligible[0]!;
  assert.equal(scene.id, "worked_example");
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
    sourceSha,
    scriptSha,
    modelDigest,
    sceneId: scene.id,
    excludedScenes: board.scenes
      .filter((item) => item.id !== scene.id)
      .map((item) => item.id),
  });
  save("selected-storyboard.json", selected);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  const events: Parameters<
    NonNullable<MeasuredChoreographyOptions["onScene"]>
  >[0][] = [];
  let phase = "preflight";
  let inferenceRequests = 0;
  let proposalReplays = 0;
  try {
    // Capture actual provider-validated creative data before the execution
    // compiler can reject it. No retry or synthetic substitution.
    class EvidenceProvider extends OllamaProvider {
      override async generate<T>(
        request: GenerationRequest<T>,
      ): Promise<GenerationResult<T>> {
        if (replayProposal) {
          assert.ok(resume);
          assert.equal(++proposalReplays, 1);
          // Replay only after measured source verification. Retain the exact
          // original bytes and expose the wire-only flattening separately.
          // No event, outcome, or caption reference is edited here.
          const bytes = readFileSync(join(resume, "model-proposal.json"));
          const original = JSON.parse(bytes.toString("utf8"));
          const outcome = JSON.parse(
            readFileSync(join(resume, "outcome.json"), "utf8"),
          );
          assert.equal(outcome.passed, false);
          assert.equal(outcome.phase, "execution-director");
          assert.equal(outcome.inferenceRequests, 1);
          assert.equal(original.model, APPROVED_LOCAL_MODEL);
          assert.equal(original.data.decision, "cache-read");
          const { requests, ...header } = original.data;
          assert.ok(
            Array.isArray(requests) &&
              requests.length > 0 &&
              requests.length <= 4,
          );
          const adapted = {
            ...header,
            steps: requests.flatMap((group: { steps: unknown[] }) => {
              assert.deepEqual(Object.keys(group), ["steps"]);
              assert.ok(
                Array.isArray(group.steps) &&
                  group.steps.length > 0 &&
                  group.steps.length <= 7,
              );
              return group.steps;
            }),
          };
          const data = request.validator.parse(adapted);
          assert.deepEqual(data, adapted);
          save("adapted-proposal.json", adapted);
          save("proposal-replay.json", {
            source: resume,
            sha256: sha(bytes),
            originalContract: "grouped-cache-milestones",
            compiledContract: "execution-director-cache-4.0.0",
            wireAdaptation: "flatten-original-groups-without-changing-steps",
            originalGroupCount: requests.length,
            semanticStepCount: adapted.steps.length,
            newInference: false,
            manualCreativeEdits: false,
          });
          writeFileSync(join(target, "model-proposal.json"), bytes, {
            flag: "wx",
            mode: 0o600,
          });
          return { data, model: original.model, metrics: original.metrics };
        }
        assert.equal(
          ++inferenceRequests,
          1,
          "Only one new director request is authorized.",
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
    if (resume) {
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
    assert.equal(inferenceRequests, replayProposal ? 0 : 1);
    assert.equal(proposalReplays, replayProposal ? 1 : 0);
    save("execution-binding.json", entry.executionBinding);
    save("prepared-manifest.json", resolved);
    phase = "lifecycle-coverage";
    const compiled = compileBoundExecution(
      resolved,
      entry,
      entry.executionBinding,
    ).compiled;
    const plan = entry.executionBinding.plan;
    // The spoken example explicitly covers miss, database retrieval, fill,
    // reply and a later same-record hit. Validate coverage, never author it.
    const miss = plan.events.find((event) => event.action === "cache-miss");
    const hit = plan.events.find((event) => event.action === "cache-hit");
    assert.ok(
      miss && hit,
      "Narrated miss and subsequent hit are both required.",
    );
    assert.notEqual(miss.request, hit.request, "Distinct requests required.");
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
    validateNarratedManifest(resolved, "burned-in");
    validateNarratedManifest(resolved, "sidecar");
    save("outcome.json", {
      passed: true,
      scope: "isolated-measured-worked-example",
      model: APPROVED_LOCAL_MODEL,
      inferenceRequests,
      reusedMeasuredMedia: Boolean(resume),
      proposalReplay: replayProposal,
      proposalReplays,
      audioDurationMs: pcm.durationMs,
      captionCount: captions.cues.length,
      frames: resolved.durationInFrames,
      executionBinding: true,
      rendered: false,
      fullStoryboardApproved: false,
      productionMutation: false,
    });
    console.log(
      "MEASURED EXECUTION QUALIFIED; rendering and full storyboard remain on hold",
    );
  } catch (error) {
    const detail =
      error instanceof Error
        ? error.message +
          (error.cause instanceof Error ? ": " + error.cause.message : "")
        : "Unknown measured execution error";
    save("outcome.json", {
      passed: false,
      scope: "isolated-measured-worked-example",
      phase,
      detail,
      inferenceRequests,
      proposalReplay: replayProposal,
      proposalReplays,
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
