import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  AiError,
  OllamaProvider,
  generateScript,
  allocateDurations,
  type GenerationRequest,
  type GenerationResult,
} from "@framepilot/ai";
import {
  LocalAssetStore,
  KokoroSpeechProvider,
  WhisperCaptionProvider,
  synthesizeScene,
  loadCaptionSource,
  generateCaptionRecord,
  reconcileCaptionRecord,
  inspectPcmWav,
} from "@framepilot/media";
import {
  APPROVED_LOCAL_MODEL,
  CreativeBriefSchema,
  SceneSchema,
  StoryboardSchema,
  cacheExampleDiagram,
  cacheExampleNarration,
  compileBoundExecution,
  AUTHORED_CACHE_DIRECTOR_VERSION,
  executionExampleReady,
} from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import {
  COMPONENT_VERSION,
  validateNarratedManifest,
} from "@framepilot/video/contracts";
import { planMeasuredChoreography } from "./measured-choreography.ts";
import { retainedPacingRejectedScript } from "./retained-mechanism.ts";

// One fresh actual script request. Only the structured scene is measured;
// the remainder of the generated script is retained, not approved/rendered.
// Measured execution uses the same worker path and cannot call the model.
async function main() {
  const reviewOnly = process.argv[2] === "--review-paced-rejected-example";
  const repair = process.argv[2] === "--repair-rejected";
  const scriptOnly = process.argv[2] === "--script-only";
  assert.ok(
    process.argv.length === 2 ||
      (process.argv.length === 3 && scriptOnly) ||
      (process.argv.length === 4 && (reviewOnly || repair)),
    "Use no arguments, --script-only, --repair-rejected <prior evidence directory>, or --review-paced-rejected-example <prior evidence directory>.",
  );

  const root = findWorkspaceRoot();
  await mkdir(join(root, "tmp"), { recursive: true });
  const target = await mkdtemp(join(root, "tmp", "fp060-mechanism-first-"));
  const save = (name: string, data: unknown) =>
    writeFile(join(target, name), JSON.stringify(data, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  console.log("Evidence: " + target);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  let phase = "preflight",
    inferenceRequests = 0,
    speechRequests = 0,
    whisperRequests = 0;
  let directorRequests = 0;
  try {
    class EvidenceProvider extends OllamaProvider {
      override async generate<T>(
        request: GenerationRequest<T>,
      ): Promise<GenerationResult<T>> {
        if (reviewOnly)
          throw Error("No inference authorized for retained example review.");
        if (phase !== "script") {
          directorRequests++;
          throw Error("Unexpected inference after authoring.");
        }
        const attempt = ++inferenceRequests;
        assert.ok(
          attempt <= (scriptOnly ? 2 : 1),
          "Unexpected additional script inference.",
        );
        const evidenceName = scriptOnly
          ? "structured-response-" + attempt + ".json"
          : "structured-response.json";
        const resultName = scriptOnly
          ? "model-result-" + attempt + ".json"
          : "model-result.json";
        if (scriptOnly)
          await save("request-" + attempt + ".json", {
            maxTokens: request.maxTokens,
            contextTokens: request.contextTokens,
            think: request.think,
            maxAttempts: request.maxAttempts,
          });
        try {
          const result = await super.generate({
            ...request,
            onStructuredResponse: (evidence) =>
              save(evidenceName, evidence),
          });
          await save(resultName, result);
          return result;
        } catch (error) {
          if (scriptOnly && error instanceof AiError)
            await save("provider-error-" + attempt + ".json", {
              code: error.code,
              completionReason: error.completionReason,
              detail: error.message,
            });
          throw error;
        }
      }
    }
    const provider = new EvidenceProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: APPROVED_LOCAL_MODEL,
      timeoutMs: 180000,
    });
    const model = (await provider.listModels(controller.signal)).find(
      (item) => item.name === APPROVED_LOCAL_MODEL,
    );
    assert.equal(
      model?.digest,
      "c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6",
      "Approved installed model mismatch.",
    );
    assert.equal(
      (await provider.listRunningModels(controller.signal)).length,
      0,
      "Another model is active.",
    );
    await save("model.json", model);
    const brief = CreativeBriefSchema.parse({
      schemaVersion: 1,
      topic: scriptOnly
        ? "How a product catalog service uses cache-aside for repeated product reads"
        : "How a profile service uses cache-aside for repeated database reads",
      audience: "Curious adult learners",
      tone: "educational",
      language: "en",
      targetDurationSec: 60,
      format: { width: 1920, height: 1080, fps: 30 },
      themeId: "midnight",
      visualSources: ["technical-artwork"],
    });
    const theme = {
      schemaVersion: 1,
      id: "midnight",
      name: "Midnight",
      background: "#172033",
      foreground: "#F4F6FA",
      accent: "#A99BF8",
      font: "sans",
    };
    await save("brief.json", brief);
    let retainedRepair: unknown;
    let retainedScript:
      ReturnType<typeof retainedPacingRejectedScript> | undefined;
    if (process.argv.length === 4) {
      const prior = resolve(root, process.argv[3]!);
      const priorBrief = JSON.parse(
        await readFile(join(prior, "brief.json"), "utf8"),
      );
      const priorOutcome = JSON.parse(
        await readFile(join(prior, "outcome.json"), "utf8"),
      );
      const priorModel = JSON.parse(
        await readFile(join(prior, "model.json"), "utf8"),
      );
      const bytes = await readFile(join(prior, "structured-response.json"));
      const evidence = JSON.parse(bytes.toString("utf8"));
      assert.ok(
        isDeepStrictEqual(priorBrief, brief),
        "Retained brief mismatch.",
      );
      assert.equal(priorModel.digest, model!.digest);
      assert.equal(priorOutcome.passed, false);
      assert.equal(priorOutcome.phase, "script");
      assert.equal(priorOutcome.inferenceRequests, 1);
      assert.equal(priorOutcome.speechRequests, 0);
      assert.equal(priorOutcome.directorRequests, 0);
      assert.equal(evidence.model, APPROVED_LOCAL_MODEL);
      if (reviewOnly) {
        const modelBytes = await readFile(join(prior, "model-result.json"));
        const outcomeBytes = await readFile(join(prior, "outcome.json"));
        retainedScript = retainedPacingRejectedScript(
          evidence,
          JSON.parse(modelBytes.toString("utf8")),
          priorOutcome,
          brief,
        );
        await writeFile(join(target, "prior-model-result.json"), modelBytes, {
          flag: "wx",
          mode: 0o600,
        });
        await writeFile(join(target, "prior-outcome.json"), outcomeBytes, {
          flag: "wx",
          mode: 0o600,
        });
        await save("retained-example-source.json", {
          source: prior,
          structuredResponseSha256: createHash("sha256")
            .update(bytes)
            .digest("hex"),
          modelResultSha256: createHash("sha256")
            .update(modelBytes)
            .digest("hex"),
          outcomeSha256: createHash("sha256")
            .update(outcomeBytes)
            .digest("hex"),
          words: retainedScript.words,
          targetWords: retainedScript.targetWords,
          lower: retainedScript.lower,
          upper: retainedScript.upper,
          fullScriptAccepted: false,
          manualCreativeEdits: false,
          newInference: 0,
        });
        await save(
          "domain-validated-script-pacing-rejected.json",
          retainedScript.script,
        );
      } else {
        assert.equal(evidence.validation.passed, false);
        assert.ok(evidence.value && typeof evidence.value === "object");
        retainedRepair = evidence.value;
        await save("repair-source.json", {
          source: prior,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          originalRejected: true,
          manualCreativeEdits: false,
        });
      }
      await writeFile(join(target, "prior-structured-response.json"), bytes, {
        flag: "wx",
        mode: 0o600,
      });
    }
    phase = "script";
    let script;
    if (retainedScript) {
      script = retainedScript.script;
      console.log(
        "Reviewing exact domain-validated retained example; full script pacing remains rejected.",
      );
    } else {
      console.log(
        retainedRepair === undefined
          ? "Authoring fresh script and structured mechanism together"
          : "Revising the retained rejected script with one local AI request",
      );
      const result = await generateScript(provider, brief, {
        model: APPROVED_LOCAL_MODEL,
        signal: controller.signal,
        mechanismFirstCache: true,
        ...(scriptOnly ? { mechanismFirstAutoPacing: true } : {}),
        ...(retainedRepair === undefined
          ? {}
          : { mechanismFirstRepair: retainedRepair }),
        executionPlanning: true,
        requireExecutionExample: true,
        automaticPrivateProduction: true,
        onAttemptRejected: (event) => console.log(JSON.stringify(event)),
      });
      await save("accepted-script.json", result);
      script = result.data;
    }
    const authored = script.segments.filter((segment) => segment.cacheExample);
    assert.equal(authored.length, 1);
    const segment = authored[0]!,
      example = segment.cacheExample!;
    assert.equal(segment.narration, cacheExampleNarration(example));
    if (scriptOnly) {
      await save("outcome.json", {
        passed: true,
        phase: "script",
        scriptOnly: true,
        fullScriptAccepted: true,
        inferenceRequests,
        directorRequests,
        speechRequests,
        whisperRequests,
        rendered: false,
        fullStoryboardApproved: false,
        productionMutation: false,
      });
      console.log("SCRIPT-ONLY QUALIFIED; storyboard and export remain HOLD");
      return;
    }
    const duration = allocateDurations(script, brief)[
      script.segments.indexOf(segment)
    ]!;
    const scene = SceneSchema.parse({
      id: segment.id,
      type: "diagram",
      estimatedDurationSec: duration,
      narration: segment.narration,
      cacheExample: example,
      props: cacheExampleDiagram(segment.id, example),
    });
    const board = StoryboardSchema.parse({
      schemaVersion: 1,
      title: script.title,
      format: brief.format,
      themeId: brief.themeId,
      scenes: [scene],
    });
    assert.ok(
      executionExampleReady(board.scenes, 0),
      "Canonical graph not eligible.",
    );
    await save("selected-storyboard.json", board);
    console.log("Authored mechanism and independent graph: VERIFIED");
    phase = "speech";
    const store = await LocalAssetStore.create(join(target, "data"));
    const modelDir = resolve(root, "models", "kokoro");
    const speechProvider = new KokoroSpeechProvider({
      pythonPath:
        process.env.KOKORO_PYTHON_PATH ??
        resolve(modelDir, ".venv", "bin", "python"),
      scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
      modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
      voicesPath: resolve(modelDir, "voices-v1.0.bin"),
    });
    const whisper = new WhisperCaptionProvider({
      whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
      ffmpegPath: "ffmpeg",
      modelPath: resolve(root, "models/whisper/ggml-base.en.bin"),
    });
    speechRequests++;
    const speech = await synthesizeScene(speechProvider, store, scene, {
      language: "en-us",
      voiceId: "af_sarah",
      speed: 1,
      signal: controller.signal,
    });
    await save("speech.json", speech);
    const source = await loadCaptionSource(scene, speech, "en-us", store);
    const loaded = await store.read(source.asset.id);
    assert.equal(
      createHash("sha256").update(loaded.bytes).digest("hex"),
      source.asset.sha256,
    );
    const pcm = inspectPcmWav(loaded.bytes);
    assert.equal(pcm.durationMs, source.asset.durationMs);
    assert.ok(pcm.sampleRate === 24000 && pcm.peak > 0);
    await save("pcm.json", pcm);
    await writeFile(join(target, "narration.wav"), loaded.bytes, {
      flag: "wx",
      mode: 0o600,
    });
    phase = "captions";
    whisperRequests++;
    const raw = await generateCaptionRecord(
      whisper,
      store,
      source,
      controller.signal,
    );
    await save("raw-captions.json", raw);
    phase = "caption-reconciliation";
    const reconciliation = reconcileCaptionRecord(raw, source);
    await save("caption-reconciliation.json", reconciliation);
    await save("corrected-captions.json", reconciliation.corrected);
    assert.deepEqual(
      reconciliation.corrected.cues.map(({ id, startMs, endMs }) => ({
        id,
        startMs,
        endMs,
      })),
      raw.cues.map(({ id, startMs, endMs }) => ({ id, startMs, endMs })),
    );
    const manifest = compileAudioTimeline(
      board,
      theme,
      [
        {
          sceneId: scene.id,
          asset: source.asset,
          captions: reconciliation.corrected.cues,
          pauseAfterMs: 0,
        },
      ],
      {
        manifestId: "mechanism-first-measured",
        projectId: "mechanism-first-review",
        revisionId: "authored-example",
        componentVersion: COMPONENT_VERSION,
        seed: 42,
      },
    );
    await save("source-manifest.json", manifest);
    phase = "measured-execution";
    const bound = await planMeasuredChoreography(
      provider,
      manifest,
      controller.signal,
      scene.id,
      {
        executionDirector: true,
        executionRequired: true,
        requireStandardArtwork: true,
        compactLocal: true,
        onScene: (event) => console.log(JSON.stringify(event)),
      },
    );
    const entry = bound.scenes[0]!;
    assert.deepEqual(entry.scene, scene);
    assert.ok(entry.executionBinding);
    assert.equal(
      entry.executionBinding.promptVersion,
      AUTHORED_CACHE_DIRECTOR_VERSION,
    );
    const compiled = compileBoundExecution(
      bound,
      entry,
      entry.executionBinding,
    ).compiled;
    const final = compiled.at(entry.durationInFrames - 1);
    assert.equal(final.counts.completed, 2);
    assert.equal(final.counts.failed, 0);
    assert.deepEqual(
      final.items.map((item) => item.client),
      ["succeeded", "succeeded"],
    );
    assert.deepEqual(final.dataStore?.cachedKeys, [example.recordLabel]);
    assert.equal(inferenceRequests, reviewOnly ? 0 : 1);
    assert.equal(directorRequests, 0);
    await save("prepared-manifest.json", bound);
    await save("lifecycle.json", { events: compiled.events, final });
    validateNarratedManifest(bound, "sidecar");
    validateNarratedManifest(bound, "burned-in");
    await save("outcome.json", {
      passed: true,
      scope: reviewOnly
        ? "retained-domain-valid-pacing-rejected-worked-example"
        : repair
          ? "revised-mechanism-first-worked-example"
          : "fresh-mechanism-first-worked-example",
      retainedRepair: repair,
      retainedExampleReview: reviewOnly,
      fullScriptAccepted: !reviewOnly,
      inferenceRequests,
      directorRequests,
      speechRequests,
      whisperRequests,
      correctedCues: reconciliation.changes.length,
      frames: bound.durationInFrames,
      audioDurationMs: source.asset.durationMs,
      rendered: false,
      fullStoryboardApproved: false,
      editorialApproval: false,
      productionMutation: false,
    });
    console.log(
      reviewOnly
        ? "RETAINED AUTHORED EXAMPLE MEASURED EXECUTION QUALIFIED; full script pacing, storyboard and export remain HOLD"
        : "FRESH MECHANISM-FIRST AUTHORING AND MEASURED EXECUTION QUALIFIED; full storyboard and export remain HOLD",
    );
  } catch (error) {
    const detail =
      error instanceof Error
        ? error.message +
          (error.cause instanceof Error ? ": " + error.cause.message : "")
        : "Unknown qualification failure";
    await save("outcome.json", {
      passed: false,
      retainedRepair: repair,
      retainedExampleReview: reviewOnly,
      scriptOnly,
      fullScriptAccepted: false,
      phase,
      detail,
      inferenceRequests,
      directorRequests,
      speechRequests,
      whisperRequests,
      rendered: false,
      fullStoryboardApproved: false,
      productionMutation: false,
    });
    console.error(phase + ": " + detail);
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", cancel);
    console.log("Evidence: " + target);
  }
}
void main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Mechanism-first qualification failed",
  );
  process.exitCode = 1;
});
