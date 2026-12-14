import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  OllamaProvider,
  generateStoryboard,
  wordCount,
  automaticShortNarrationBudget,
  type GenerationRequest,
  type GenerationResult,
} from "@framepilot/ai";
import {
  APPROVED_LOCAL_MODEL,
  AUTHORED_CACHE_DIRECTOR_VERSION,
  CreativeBriefSchema,
  ScriptSchema,
  VideoManifestSchema,
  executionExampleReady,
  compileBoundExecution,
  availableConceptualDetails,
  type VideoManifest,
} from "@framepilot/schemas";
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
  compileAudioTimeline,
  type VerifiedSceneAudio,
} from "@framepilot/timeline";
import {
  COMPONENT_VERSION,
  validateNarratedManifest,
} from "@framepilot/video/contracts";
import {
  planMeasuredChoreography,
  automaticallyChoreograph,
} from "./measured-choreography.ts";
import { retainedPacingRejectedScript } from "./retained-mechanism.ts";

const sha = (data: Uint8Array | string) =>
  createHash("sha256").update(data).digest("hex");
// Private six-scene continuation, not a Studio revision or an approval.
// Reuse the qualified worked example. Other scenes use the real storyboard,
// measured media, and choreography paths; no manual creative replacements.
async function main() {
  const reuseMedia = process.argv[3] === "--reuse-measured";
  assert.ok(
    process.argv.length === 3 || (process.argv.length === 5 && reuseMedia),
    "Supply successful pacing evidence directory [--reuse-measured <successful full preparation directory>].",
  );
  const root = findWorkspaceRoot(),
    pacing = resolve(root, process.argv[2]!);
  const read = async (dir: string, name: string) =>
    JSON.parse(await readFile(join(dir, name), "utf8"));
  const pacingOutcome = await read(pacing, "outcome.json");
  assert.equal(pacingOutcome.passed, true);
  assert.equal(
    pacingOutcome.scope,
    "retained-mechanism-ordinary-narration-pacing",
  );
  assert.equal(pacingOutcome.fullScriptPacingAccepted, true);
  assert.equal(pacingOutcome.frozenExampleUnchanged, true);
  assert.equal(pacingOutcome.productionMutation, false);
  const receipt = await read(pacing, "source.json");
  const source = resolve(root, receipt.source);
  const originalOutcome = await read(source, "outcome.json");
  assert.equal(originalOutcome.passed, true);
  assert.equal(
    originalOutcome.scope,
    "retained-domain-valid-pacing-rejected-worked-example",
  );
  assert.equal(originalOutcome.fullScriptAccepted, false);
  assert.equal(originalOutcome.productionMutation, false);
  const brief = CreativeBriefSchema.parse(await read(pacing, "brief.json"));
  assert.deepEqual(brief, await read(source, "brief.json"));
  const bytes = await readFile(join(source, "prepared-manifest.json"));
  assert.equal(sha(bytes), receipt.preparedManifestSha256);
  const original = VideoManifestSchema.parse(
    JSON.parse(bytes.toString("utf8")),
  );
  assert.equal(original.scenes.length, 1);
  const frozen = original.scenes[0]!;
  assert.ok(frozen.executionBinding && frozen.scene.type === "diagram");
  assert.equal(
    frozen.executionBinding.promptVersion,
    AUTHORED_CACHE_DIRECTOR_VERSION,
  );
  const originalCompiled = compileBoundExecution(
    original,
    frozen,
    frozen.executionBinding,
  ).compiled;
  const asset = original.assets.find((item) => item.id === frozen.audioAssetId);
  assert.ok(asset?.kind === "audio" && asset.mimeType === "audio/wav");
  const wav = await readFile(join(source, "narration.wav"));
  assert.equal(sha(wav), receipt.audioSha256);
  assert.equal(sha(wav), asset.sha256);
  assert.equal(wav.length, asset.sizeBytes);
  const pcm = inspectPcmWav(wav);
  assert.equal(pcm.durationMs, asset.durationMs);
  assert.ok(pcm.sampleRate === 24000 && pcm.peak > 0);
  const raw = await readFile(join(source, "prior-structured-response.json"));
  const model = await readFile(join(source, "prior-model-result.json"));
  const rejectedOutcome = await read(source, "prior-outcome.json");
  assert.equal(sha(raw), receipt.structuredResponseSha256);
  assert.equal(sha(model), receipt.modelResultSha256);
  const retained = retainedPacingRejectedScript(
    JSON.parse(raw.toString("utf8")),
    JSON.parse(model.toString("utf8")),
    rejectedOutcome,
    brief,
  );
  const acceptedBytes = await readFile(join(pacing, "accepted-script.json"));
  const result = JSON.parse(acceptedBytes.toString("utf8"));
  assert.equal(result.model, APPROVED_LOCAL_MODEL);
  const script = ScriptSchema.parse(result.data);
  const revision = await read(pacing, "structured-response.json");
  assert.equal(revision.model, APPROVED_LOCAL_MODEL);
  assert.deepEqual(revision.validation, { passed: true });
  assert.deepEqual(
    revision.value.narrations,
    script.segments
      .filter((segment) => !segment.cacheExample)
      .map(({ id, narration }) => ({ id, narration })),
  );
  assert.deepEqual(
    script,
    ScriptSchema.parse({
      ...retained.script,
      segments: retained.script.segments.map((segment, index) =>
        segment.cacheExample
          ? segment
          : { ...segment, narration: script.segments[index]!.narration },
      ),
    }),
  );
  const words = script.segments.reduce(
    (sum, segment) => sum + wordCount(segment.narration, brief.language),
    0,
  );
  const budget = automaticShortNarrationBudget(
    brief.targetDurationSec,
    script.segments.length,
  );
  assert.equal(words, pacingOutcome.words);
  assert.ok(
    words >= Math.ceil(budget.targetWords * 0.85) &&
      words <= Math.floor(budget.targetWords * 1.15),
  );
  assert.equal(script.segments.length, 6);
  assert.equal(
    script.segments.filter((segment) => segment.cacheExample).length,
    1,
  );
  const authored = script.segments.find((segment) => segment.cacheExample)!;
  assert.equal(authored.id, frozen.scene.id);
  assert.equal(authored.narration, frozen.scene.narration);
  assert.deepEqual(authored.cacheExample, frozen.scene.cacheExample);
  const speech = await read(source, "speech.json");
  const narrationHash = sha(authored.narration);
  assert.equal(speech.provider, "kokoro-onnx-v1.0");
  assert.equal(speech.narrationHash, narrationHash);
  assert.equal(speech.sceneId, authored.id);
  assert.equal(speech.language, "en-us");
  assert.deepEqual(speech.asset, asset);
  const frozenReconciliation = reconcileCaptionRecord(
    await read(source, "raw-captions.json"),
    {
      sceneId: authored.id,
      narrationHash,
      language: "en-us",
      asset,
      transcript: authored.narration,
    },
  );
  assert.deepEqual(
    frozenReconciliation,
    await read(source, "caption-reconciliation.json"),
  );
  assert.deepEqual(frozenReconciliation.corrected.cues, frozen.captions);

  // The earlier full candidate stays immutable. Reuse its exact local
  // narration and caption records only after matching the accepted script.
  const reuseDir = reuseMedia ? resolve(root, process.argv[4]!) : undefined;
  const previousBytes = reuseDir
    ? await readFile(join(reuseDir, "prepared-manifest.json"))
    : undefined;
  const previous = previousBytes
    ? VideoManifestSchema.parse(JSON.parse(previousBytes.toString("utf8")))
    : undefined;
  if (reuseDir && previous && previousBytes) {
    const evidence = await read(reuseDir, "outcome.json");
    const provenance = await read(reuseDir, "source.json");
    assert.equal(evidence.scope, "retained-mechanism-full-video-preparation");
    assert.equal(evidence.passed, true);
    assert.equal(evidence.productionMutation, false);
    assert.equal(evidence.manualCreativeEdits, false);
    assert.equal(evidence.preparedManifestSha256, sha(previousBytes));
    assert.equal(provenance.acceptedScriptSha256, sha(acceptedBytes));
    assert.equal(provenance.retainedManifestSha256, sha(bytes));
    assert.equal(provenance.retainedAudioSha256, sha(wav));
    assert.deepEqual(
      previous.scenes.map(({ scene: { id, narration } }) => ({
        id,
        narration,
      })),
      script.segments.map(({ id, narration }) => ({ id, narration })),
    );
    assert.deepEqual(previous.format, brief.format);
    assert.deepEqual(previous.theme, original.theme);
    assert.equal(previous.scenes.length, 6);
  }

  await mkdir(join(root, "tmp"), { recursive: true });
  const target = await mkdtemp(
    join(root, "tmp", "fp060-mechanism-full-video-"),
  );
  console.log("Evidence: " + target);
  const save = (name: string, value: unknown) =>
    writeFile(join(target, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  await save("source.json", {
    pacing,
    source,
    acceptedScriptSha256: sha(acceptedBytes),
    retainedManifestSha256: sha(bytes),
    retainedAudioSha256: sha(wav),
    manualCreativeEdits: false,
    ...(reuseDir && previousBytes
      ? {
          reusedMeasuredSource: reuseDir,
          reusedMeasuredManifestSha256: sha(previousBytes),
        }
      : {}),
  });
  if (previousBytes)
    await writeFile(
      join(target, "reused-measured-manifest.json"),
      previousBytes,
      { flag: "wx", mode: 0o600 },
    );
  await writeFile(join(target, "accepted-script.json"), acceptedBytes, {
    flag: "wx",
    mode: 0o600,
  });
  await writeFile(join(target, "retained-manifest.json"), bytes, {
    flag: "wx",
    mode: 0o600,
  });
  await save("brief.json", brief);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  let phase = "preflight",
    storyboardRequests = 0,
    motionRequests = 0,
    speechRequests = 0,
    whisperRequests = 0,
    sceneId: string | undefined;
  const maxStoryboardRequests = 8,
    maxMotionRequests = 10;
  try {
    class EvidenceProvider extends OllamaProvider {
      override async generate<T>(
        request: GenerationRequest<T>,
      ): Promise<GenerationResult<T>> {
        assert.ok(
          phase === "storyboard" || phase === "ordinary-motion",
          "No inference authorized in " + phase,
        );
        assert.equal(
          request.model ?? APPROVED_LOCAL_MODEL,
          APPROVED_LOCAL_MODEL,
        );
        const index =
          phase === "storyboard" ? ++storyboardRequests : ++motionRequests;
        assert.ok(
          index <=
            (phase === "storyboard"
              ? maxStoryboardRequests
              : maxMotionRequests),
          "Inference review budget exhausted.",
        );
        const name = phase + "-" + index;
        const response = await super.generate({
          ...request,
          model: APPROVED_LOCAL_MODEL,
          maxAttempts: 1,
          onStructuredResponse: (evidence) =>
            save(name + "-response.json", evidence),
        });
        await save(name + "-result.json", response);
        return response;
      }
    }
    const provider = new EvidenceProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: APPROVED_LOCAL_MODEL,
      timeoutMs: 180000,
    });
    const installed = (await provider.listModels()).find(
      (item) => item.name === APPROVED_LOCAL_MODEL,
    );
    assert.equal(
      installed?.digest,
      "c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6",
    );
    assert.equal(
      (await provider.listRunningModels()).length,
      0,
      "Another model is active.",
    );
    phase = "storyboard";
    const boardResult = await generateStoryboard(provider, brief, script, {
      model: APPROVED_LOCAL_MODEL,
      signal: controller.signal,
      executionPlanning: true,
      requireExecutionExample: true,
      mechanismFirstCache: true,
      shortDraftVisuals: true,
      automaticPrivateProduction: true,
      onAttemptRejected: (event) => console.log(JSON.stringify(event)),
    });
    const board = boardResult.data;
    assert.equal(board.scenes.length, 6);
    assert.deepEqual(
      board.scenes.map(({ id, narration }) => ({ id, narration })),
      script.segments.map(({ id, narration }) => ({ id, narration })),
    );
    const frozenIndex = board.scenes.findIndex(
      (scene) => scene.id === authored.id,
    );
    assert.ok(executionExampleReady(board.scenes, frozenIndex));
    assert.equal(
      board.scenes.filter(
        (scene) =>
          scene.type === "diagram" && scene.visualIntent === "conceptual-v1",
      ).length,
      5,
    );
    const availableDetails = new Set(
      script.segments
        .filter((segment) => !segment.cacheExample)
        .flatMap((segment) => availableConceptualDetails(segment.narration)),
    );
    const chosenDetails = board.scenes.flatMap((scene) =>
      scene.type === "diagram" && scene.conceptualDetail
        ? [scene.conceptualDetail.kind]
        : [],
    );
    for (const kind of availableDetails)
      assert.ok(
        chosenDetails.includes(kind),
        "Private editorial qualification requires the supported illustrative detail: " +
          kind,
      );
    await save(
      "conceptual-details.json",
      board.scenes.flatMap((scene) =>
        scene.type === "diagram" && scene.conceptualDetail
          ? [{ sceneId: scene.id, ...scene.conceptualDetail }]
          : [],
      ),
    );
    const example = board.scenes[frozenIndex]!;
    // Planned duration may change after the accepted pacing revision; graph,
    // authored text and metadata are frozen. Measured local timing is reused.
    assert.deepEqual(
      { ...example, estimatedDurationSec: frozen.scene.estimatedDurationSec },
      frozen.scene,
    );
    await save("storyboard-result.json", boardResult);
    await save("storyboard.json", board);
    console.log(
      "Six-scene storyboard structurally verified; frozen example graph unchanged",
    );
    phase = "media";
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
    const audioDir = join(target, "audio");
    await mkdir(audioDir, { mode: 0o700 });
    const sources: VerifiedSceneAudio[] = [];
    for (const [index, scene] of board.scenes.entries()) {
      controller.signal.throwIfAborted();
      sceneId = scene.id;
      const name = "media-" + (index + 1);
      if (reuseDir && previous) {
        const old = previous.scenes[index]!;
        assert.equal(old.scene.id, scene.id);
        assert.equal(old.scene.narration, scene.narration);
        const oldAsset = previous.assets.find(
          (item) => item.id === old.audioAssetId,
        );
        assert.ok(
          oldAsset?.kind === "audio" && oldAsset.mimeType === "audio/wav",
        );
        const oldWav = await readFile(
          join(reuseDir, "audio", oldAsset.id + ".wav"),
        );
        assert.equal(sha(oldWav), oldAsset.sha256);
        assert.equal(oldWav.length, oldAsset.sizeBytes);
        const oldPcm = inspectPcmWav(oldWav);
        assert.equal(oldPcm.durationMs, oldAsset.durationMs);
        assert.ok(oldPcm.sampleRate === 24000 && oldPcm.peak > 0);
        const oldSpeech = await read(reuseDir, name + "-speech.json");
        const oldReconciliation = await read(
          reuseDir,
          name + "-reconciliation.json",
        );
        const narrationHash = sha(scene.narration);
        assert.equal(oldSpeech.sceneId, scene.id);
        assert.equal(oldSpeech.narrationHash, narrationHash);
        assert.equal(oldSpeech.language, "en-us");
        assert.equal(oldSpeech.provider, "kokoro-onnx-v1.0");
        assert.deepEqual(oldSpeech.asset, oldAsset);
        const recomputed = reconcileCaptionRecord(oldReconciliation.raw, {
          sceneId: scene.id,
          narrationHash,
          language: "en-us",
          asset: oldAsset,
          transcript: scene.narration,
        });
        assert.deepEqual(recomputed, oldReconciliation);
        assert.deepEqual(recomputed.corrected.cues, old.captions);
        if (scene.id === authored.id) {
          assert.deepEqual(oldAsset, asset);
          assert.deepEqual(oldWav, wav);
        }
        await writeFile(join(audioDir, oldAsset.id + ".wav"), oldWav, {
          flag: "wx",
          mode: 0o600,
        });
        await save(name + "-speech.json", oldSpeech);
        await save(name + "-reconciliation.json", recomputed);
        sources.push({
          sceneId: scene.id,
          asset: oldAsset,
          captions: old.captions,
          pauseAfterMs:
            scene.id === authored.id || index === board.scenes.length - 1
              ? 0
              : 250,
        });
        console.log("Reused exact measured speech and captions " + scene.id);
        continue;
      }
      if (scene.id === authored.id) {
        await writeFile(join(audioDir, asset.id + ".wav"), wav, {
          flag: "wx",
          mode: 0o600,
        });
        await save(name + "-speech.json", speech);
        await save(name + "-reconciliation.json", frozenReconciliation);
        sources.push({
          sceneId: scene.id,
          asset,
          captions: frozen.captions,
          pauseAfterMs: 0,
        });
        console.log("Reused measured example " + scene.id);
        continue;
      }
      speechRequests++;
      const record = await synthesizeScene(speechProvider, store, scene, {
        language: "en-us",
        voiceId: "af_sarah",
        speed: 1,
        signal: controller.signal,
      });
      const captionSource = await loadCaptionSource(
        scene,
        record,
        "en-us",
        store,
      );
      const loaded = await store.read(captionSource.asset.id);
      const audio = inspectPcmWav(loaded.bytes);
      assert.equal(sha(loaded.bytes), captionSource.asset.sha256);
      assert.equal(audio.durationMs, captionSource.asset.durationMs);
      assert.ok(audio.sampleRate === 24000 && audio.peak > 0);
      await save(name + "-speech.json", record);
      await writeFile(
        join(audioDir, captionSource.asset.id + ".wav"),
        loaded.bytes,
        { flag: "wx", mode: 0o600 },
      );
      whisperRequests++;
      const rawRecord = await generateCaptionRecord(
        whisper,
        store,
        captionSource,
        controller.signal,
      );
      await save(name + "-raw-captions.json", rawRecord);
      const reconciliation = reconcileCaptionRecord(rawRecord, captionSource);
      await save(name + "-reconciliation.json", reconciliation);
      sources.push({
        sceneId: scene.id,
        asset: captionSource.asset,
        captions: reconciliation.corrected.cues,
        pauseAfterMs: index === board.scenes.length - 1 ? 0 : 250,
      });
      console.log(
        "Measured " +
          scene.id +
          ": " +
          audio.durationMs +
          " ms; corrected cues " +
          reconciliation.changes.length,
      );
    }
    phase = "duration";
    const manifest = compileAudioTimeline(board, original.theme, sources, {
      manifestId: reuseMedia
        ? "mechanism-conceptual-review"
        : "mechanism-full-video-review",
      projectId: "mechanism-full-review",
      revisionId: reuseMedia ? "conceptual-six-scenes" : "paced-six-scenes",
      componentVersion: COMPONENT_VERSION,
      seed: 42,
    });
    if (previous) {
      assert.deepEqual(manifest.assets, previous.assets);
      const timing = (entry: VideoManifest["scenes"][number]) => ({
        id: entry.scene.id,
        startFrame: entry.startFrame,
        durationInFrames: entry.durationInFrames,
        audioAssetId: entry.audioAssetId,
        audioDurationMs: entry.audioDurationMs,
        captions: entry.captions,
      });
      assert.deepEqual(
        manifest.scenes.map(timing),
        previous.scenes.map(timing),
      );
    }
    await save("source-manifest.json", manifest);
    const duration = manifest.durationInFrames / manifest.format.fps;
    const tolerance = Math.max(2, brief.targetDurationSec * 0.1);
    await save("duration.json", {
      targetSec: brief.targetDurationSec,
      measuredSec: duration,
      toleranceSec: tolerance,
      passed: Math.abs(duration - brief.targetDurationSec) <= tolerance,
    });
    assert.ok(
      Math.abs(duration - brief.targetDurationSec) <= tolerance,
      "Measured duration outside unchanged automatic export tolerance: " +
        duration +
        " seconds.",
    );
    const measuredExample = manifest.scenes[frozenIndex]!;
    assert.equal(measuredExample.durationInFrames, frozen.durationInFrames);
    assert.deepEqual(measuredExample.captions, frozen.captions);
    phase = "frozen-execution";
    sceneId = authored.id;
    let prepared = await planMeasuredChoreography(
      provider,
      manifest,
      controller.signal,
      authored.id,
      {
        executionDirector: true,
        executionRequired: true,
        requireStandardArtwork: true,
        compactLocal: true,
        onScene: (event) => console.log(JSON.stringify(event)),
      },
    );
    const boundExample = prepared.scenes[frozenIndex]!;
    assert.ok(boundExample.executionBinding);
    assert.deepEqual(
      boundExample.executionBinding.plan,
      frozen.executionBinding.plan,
    );
    const compiled = compileBoundExecution(
      prepared,
      boundExample,
      boundExample.executionBinding,
    ).compiled;
    assert.deepEqual(compiled.events, originalCompiled.events);
    assert.deepEqual(
      compiled.at(boundExample.durationInFrames - 1),
      originalCompiled.at(frozen.durationInFrames - 1),
    );
    await save("frozen-rebinding.json", {
      sceneId: authored.id,
      oldRevision: original.revisionId,
      newRevision: prepared.revisionId,
      planUnchanged: true,
      localTimingUnchanged: true,
      audioSha256: sha(wav),
      newInference: 0,
    });
    phase = "ordinary-motion";
    for (const [index, entry] of prepared.scenes.entries()) {
      if (entry.scene.id === authored.id) continue;
      sceneId = entry.scene.id;
      assert.ok(
        automaticallyChoreograph(entry),
        "Expected ordinary technical animation.",
      );
      prepared = await planMeasuredChoreography(
        provider,
        prepared,
        controller.signal,
        entry.scene.id,
        {
          executionDirector: false,
          requireStandardArtwork: true,
          compactLocal: true,
          onScene: (event) => console.log(JSON.stringify(event)),
        },
      );
      assert.ok(
        prepared.scenes[index]!.choreography,
        "Ordinary scene missing measured choreography.",
      );
      const motion = prepared.scenes[index]!.choreography!;
      assert.equal(motion.continuity, undefined);
      assert.ok(
        motion.objectAnimation.plan.events.every(
          (event) => event.type === "highlight",
        ),
      );
      await save("motion-checkpoint-" + (index + 1) + ".json", prepared);
    }
    phase = "verification";
    assert.equal(speechRequests, reuseMedia ? 0 : 5);
    assert.equal(whisperRequests, reuseMedia ? 0 : 5);
    assert.equal(
      prepared.scenes.filter((entry) => entry.executionBinding).length,
      1,
    );
    assert.deepEqual(
      prepared.scenes[frozenIndex]!.executionBinding,
      boundExample.executionBinding,
    );
    validateNarratedManifest(prepared, "burned-in");
    validateNarratedManifest(prepared, "sidecar");
    const preparedBytes = Buffer.from(JSON.stringify(prepared, null, 2) + "\n");
    await writeFile(join(target, "prepared-manifest.json"), preparedBytes, {
      flag: "wx",
      mode: 0o600,
    });
    await save("outcome.json", {
      passed: true,
      scope: "retained-mechanism-full-video-preparation",
      preparedManifestSha256: sha(preparedBytes),
      scenes: prepared.scenes.length,
      words,
      durationSec: duration,
      targetSec: brief.targetDurationSec,
      storyboardRequests,
      motionRequests,
      scriptRequests: 0,
      authoredDirectorRequests: 0,
      speechRequests,
      whisperRequests,
      reusedSpeech: reuseMedia ? 6 : 1,
      reusedCaptions: reuseMedia ? 6 : 1,
      reusedAllMedia: reuseMedia,
      conceptualScenes: 5,
      conceptualDetails: chosenDetails,
      frozenPlanUnchanged: true,
      manualCreativeEdits: false,
      rendered: false,
      productionMutation: false,
      editorialApproval: false,
      publicationAllowed: false,
    });
    console.log(
      "FULL SIX-SCENE MEASURED PREPARATION QUALIFIED; private render ready, editorial HOLD",
    );
  } catch (error) {
    const detail =
      error instanceof Error
        ? error.message +
          (error.cause instanceof Error ? ": " + error.cause.message : "")
        : "Preparation failed";
    await save("outcome.json", {
      passed: false,
      phase,
      sceneId,
      detail,
      storyboardRequests,
      motionRequests,
      speechRequests,
      whisperRequests,
      rendered: false,
      productionMutation: false,
      editorialApproval: false,
    });
    console.error(phase + ": " + detail);
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", cancel);
    console.log("Evidence: " + target);
  }
}
void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Full review failed");
  process.exitCode = 1;
});
