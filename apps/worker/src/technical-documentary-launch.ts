import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  AiError,
  allocateDurations,
  compileCompletedMicroSection,
  generateScript,
  generateStoryboard,
  initializeModularProduction,
  modularPlanDigest,
  OllamaProvider,
  planModularDocumentary,
  runLocalModularDocumentary,
  runLocalModularEpisode,
  validateModularDocumentaryPlan,
  validateModularEpisodeCheckpoint,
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
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  architectureArtworkForDiagram,
  CreativeBriefSchema,
  DOCUMENTARY_PACING_PROFILE_ID,
  narratedRenderDeadlines,
  ScriptSchema,
  standardTechnicalArtworkIssue,
  StoryboardSchema,
  ThemeSchema,
  VideoManifestSchema,
  type Script,
} from "@framepilot/schemas";
import { manifestHash } from "@framepilot/storage";
import {
  compileAudioTimeline,
  type VerifiedSceneAudio,
} from "@framepilot/timeline";
import { COMPONENT_VERSION } from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { preflightGenerationPacing } from "./documentary-pacing.ts";
import { verifyExport } from "./export-artifacts.ts";
import { planMeasuredChoreography } from "./measured-choreography.ts";
import { runSupervised } from "./process-supervisor.ts";

// Detached, private qualification of the first real channel documentary.
// No database, hosted provider, application route, or publication side effect.
// Reuse existing modular authoring, media, choreography and renderer contracts.
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const sha = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

async function read(path: string): Promise<unknown> {
  const stat = await lstat(path);
  assert(stat.isFile() && !stat.isSymbolicLink() && !(stat.mode & 0o077));
  assert(stat.size <= 2 * 1024 * 1024, "Oversized private record");
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

async function save(path: string, value: unknown) {
  if (existsSync(path)) {
    assert.deepEqual(
      await read(path),
      JSON.parse(serial(value)),
      "Retained record differs: " + path,
    );
    return;
  }
  await writeFile(path, serial(value), { flag: "wx", mode: 0o600 });
}

async function privateDir(path: string) {
  if (!existsSync(path)) await mkdir(path, { mode: 0o700 });
  const stat = await lstat(path);
  assert(stat.isDirectory() && !stat.isSymbolicLink() && !(stat.mode & 0o077));
  assert.equal(await realpath(path), path);
}

async function main() {
  const [mode, runId, ...extra] = process.argv.slice(2);
  assert(
    !extra.length &&
      [
        "--author-pilot",
        "--revise-pilot",
        "--correct-pilot",
        "--replan-pilot",
        "--render-pilot",
        "--author-all",
        "--render-all",
      ].includes(mode ?? "") &&
      runId &&
      /^sot-queues-001(?:-[a-z0-9]+)?$/.test(runId),
    "Expected an explicit launch phase and a sot-queues-001 run ID.",
  );
  const root = findWorkspaceRoot();
  const tmp = await realpath(join(root, "tmp"));
  const target = join(tmp, runId);
  const modular = join(target, "modular");
  const fresh = !existsSync(target);
  assert(!fresh || mode === "--author-pilot", "Start with author-pilot.");
  await privateDir(target);
  await privateDir(modular);
  console.log("Evidence:", target);

  Object.assign(process.env, {
    DATABASE_URL: "",
    AI_GATEWAY_API_KEY: "",
    OLLAMA_BASE_URL: "http://127.0.0.1:11434",
    OLLAMA_MODEL: "gemma4:12b",
    FRAMEPILOT_ALLOW_REMOTE_OLLAMA: "0",
    FRAMEPILOT_ALLOW_HOST_OLLAMA: "0",
    FRAMEPILOT_ENABLE_HOSTED_GENERATION: "0",
    FRAMEPILOT_ENABLE_HOSTED_RECOVERY: "0",
    FRAMEPILOT_ENABLE_CALIBRATED_PACING: "1",
    FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY: "1",
    FRAMEPILOT_RENDER_CONCURRENCY: "1",
    FRAMEPILOT_INFERENCE_CONCURRENCY: "1",
    FRAMEPILOT_DATA_DIR: join(target, "assets"),
  });
  const config = loadRuntimeConfig();
  const signal = AbortSignal.timeout(6 * 60 * 60 * 1000);
  const provider = new OllamaProvider({
    baseUrl: config.ollamaBaseUrl,
    model: config.ollamaModel,
    access: config.ollamaAccess,
    timeoutMs: config.inferenceTimeoutMs,
    discoveryTimeoutMs: config.diagnosticTimeoutMs,
  });
  const model = (await provider.listModels(signal)).find(
    (entry) => entry.name === "gemma4:12b",
  );
  assert(
    model?.digest && /^[a-f0-9]{64}$/.test(model.digest),
    "Local model digest unavailable.",
  );
  const identity = {
    provider: "ollama" as const,
    model: model.name,
    digest: model.digest,
  };
  const theme = ThemeSchema.parse({
    schemaVersion: 1,
    id: "midnight",
    name: "Midnight",
    background: "#172033",
    foreground: "#F4F6FA",
    accent: "#A99BF8",
    font: "sans",
  });
  const brief = CreativeBriefSchema.parse({
    schemaVersion: 1,
    topic:
      "How Message Queues Actually Work: synchronous versus asynchronous processing, producers and consumers, acknowledgements, retries, dead-letter queues, delivery guarantees, idempotency, and architecture trade-offs",
    audience: "Software engineers learning system design",
    tone: "educational",
    language: "en",
    targetDurationSec: 900,
    format: { width: 1920, height: 1080, fps: 30 },
    themeId: theme.id,
    instructions:
      "Explain concrete request and message flows. Use clear vendor-neutral examples. Separate acknowledgement from completion, delivery from processing, and retries from duplicate handling. Distinguish broker-specific guarantees from general concepts. No invented measurements or universal claims.",
  });
  await preflightGenerationPacing(
    root,
    brief,
    DOCUMENTARY_PACING_PROFILE_ID,
    signal,
  );
  const planPath = join(modular, "plan.json");
  if (fresh) {
    await save(join(target, "outline-intent.json"), {
      brief,
      identity,
      runId,
      theme,
    });
    const planned = await planModularDocumentary(provider, brief, {
      identity,
      runId,
      signal,
    });
    initializeModularProduction(modular, planned);
  }
  // Missing plan after an interrupted outline request is a HOLD, not a new request.
  const stored = (await read(planPath)) as {
    plan: unknown;
    planDigest: string;
  };
  const plan = validateModularDocumentaryPlan(stored.plan);
  assert.deepEqual(plan.brief, brief);
  assert.deepEqual(plan.identity, identity);
  assert.equal(plan.runId, runId);
  assert.equal(stored.planDigest, modularPlanDigest(plan));
  initializeModularProduction(modular, plan);
  assert.equal(plan.pacingProfileId, DOCUMENTARY_PACING_PROFILE_ID);
  await save(join(target, "outline.json"), plan.outline);

  if (mode === "--author-pilot") {
    for (;;) {
      const result = await runLocalModularEpisode(modular, plan, 0, provider, {
        signal,
      });
      console.log("Chapter 1:", result.status, "attempt", result.attempts);
      if (result.status === "complete") {
        await save(join(target, "pilot-checkpoint.json"), result.checkpoint);
        break;
      }
      assert.equal(
        result.status,
        "retryable",
        "Chapter attempts exhausted; retain evidence.",
      );
    }
  }

  const checkpoint = validateModularEpisodeCheckpoint(
    plan,
    0,
    await read(join(target, "pilot-checkpoint.json")),
  );
  const pilot = compileCompletedMicroSection(checkpoint);
  const id = (index: number) =>
    "episode-01-scene-" + String(index + 1).padStart(2, "0");
  const pilotBoard = StoryboardSchema.parse({
    ...pilot.storyboard,
    scenes: pilot.storyboard.scenes.map((scene, i) => ({
      ...scene,
      id: id(i),
    })),
  });
  const pilotScript = ScriptSchema.parse({
    ...pilot.script,
    segments: pilot.script.segments.map((segment, i) => ({
      ...segment,
      id: id(i),
    })),
  });
  await save(join(target, "pilot-script.json"), pilotScript);
  await save(join(target, "pilot-storyboard.json"), pilotBoard);
  if (mode === "--author-pilot") {
    console.log("PILOT AUTHORING COMPLETE; actual storyboard retained.");
    return;
  }

  // A separately versioned editorial revision retains the master outline and
  // rejected chapter. Use the existing short chapter authoring contract, not
  // a handcrafted replacement or a rewrite of the modular checkpoint.
  const revisionPath = join(target, "pilot-editorial-v2.json");
  const revisionIntent = join(target, "pilot-editorial-v2-intent.json");
  const chapterBrief = CreativeBriefSchema.parse({
    ...checkpoint.input.brief,
    visualSources: ["technical-artwork"],
  });
  const revisionBrief = CreativeBriefSchema.parse({
    ...chapterBrief,
    topic:
      "Message queues in software architecture — " +
      checkpoint.input.section.heading +
      ": " +
      checkpoint.input.section.objective,
    instructions:
      "This is chapter one of a continuous 15-minute documentary, not a standalone video. Thesis: " +
      plan.outline.thesis +
      ". Next chapter: " +
      plan.outline.sections[1]!.heading +
      ". Build a progressive opening around one concrete software request and the corresponding asynchronous alternative. Cover distinct steps: the user-visible need, request path, waiting for a result, consequences of a slow dependency, the alternative enqueue path, the response boundary, what remains asynchronous, and the transition to producer/consumer roles. Use distinct explanations rather than rephrasing blocking or latency. Keep the example architecture consistent and depict only supported technical components. Do not equate synchronous response semantics with blocking threads, imply enqueue is always durable, promise responsiveness, or claim fire-and-forget is universal. Distinguish broker acceptance from job completion. No invented measurements, universal delivery guarantees, vendor-specific claims or greetings. Do not cover the later chapters in depth.",
  });
  const planning = {
    profileId: DOCUMENTARY_PACING_PROFILE_ID,
    trailingPause: true,
  } as const;
  const revisionBinding = {
    policy: "opening-chapter-editorial-v2",
    planDigest: modularPlanDigest(plan),
    originalScriptSha256: sha(serial(pilotScript)),
    originalStoryboardSha256: sha(serial(pilotBoard)),
    brief: revisionBrief,
    identity,
  };

  function checkEditorialScript(script: Script) {
    // Conservative lexical warning/gate, not factual or semantic approval.
    const normalized = (text: string) =>
      text
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, " ")
        .split(/\s+/)
        .filter(Boolean);
    const pairs = script.segments.map((segment) => {
      const words = normalized(segment.narration);
      return new Set(words.slice(1).map((word, i) => words[i] + " " + word));
    });
    for (let i = 0; i < pairs.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = pairs[i]!;
        const b = pairs[j]!;
        const overlap = [...a].filter((word) => b.has(word)).length;
        if (overlap / Math.max(1, Math.min(a.size, b.size)) >= 0.45)
          throw new AiError(
            "SCHEMA_INVALID",
            "Scenes " +
              (j + 1) +
              " and " +
              (i + 1) +
              " repeat too much wording. Advance the example with distinct concrete stages.",
          );
      }
    }
  }

  if (mode === "--revise-pilot" && !existsSync(revisionPath)) {
    assert(
      !existsSync(revisionIntent),
      "Prior editorial request unresolved; retain evidence.",
    );
    await writeFile(revisionIntent, serial(revisionBinding), {
      flag: "wx",
      mode: 0o600,
    });
    const result = await generateScript(provider, revisionBrief, {
      model: identity.model,
      signal,
      narrationPlanning: planning,
      executionPlanning: true,
      finalScriptReasoningRepair: true,
      validateScript: checkEditorialScript,
      onAttemptRejected: (event) => console.log(JSON.stringify(event)),
    });
    assert.equal(result.model, identity.model);
    assert.equal(result.data.segments.length, pilotScript.segments.length);
    checkEditorialScript(result.data);
    const currentModel = (await provider.listModels(signal)).find(
      (entry) => entry.name === identity.model,
    );
    assert.equal(currentModel?.digest, identity.digest);
    await save(revisionPath, { binding: revisionBinding, result });
  }
  let activeScript = pilotScript;
  const revised = existsSync(revisionPath);
  if (revised) {
    const record = (await read(revisionPath)) as {
      binding: unknown;
      result: { model: string; data: unknown };
    };
    assert.deepEqual(record.binding, revisionBinding);
    assert.equal(record.result.model, identity.model);
    const generated = ScriptSchema.parse(record.result.data);
    assert.equal(generated.segments.length, pilotScript.segments.length);
    checkEditorialScript(generated);
    activeScript = ScriptSchema.parse({
      ...generated,
      segments: generated.segments.map((segment, i) => ({
        ...segment,
        id: id(i),
      })),
    });
    await save(join(target, "pilot-revised-script.json"), activeScript);
  } else {
    assert(
      !existsSync(revisionIntent),
      "Prior editorial request unresolved; retain evidence.",
    );
  }
  if (mode === "--revise-pilot") {
    assert(revised);
    console.log(
      "REVISED CHAPTER SCRIPT RETAINED; editorial review required before visual replan.",
    );
    return;
  }
  // Preserve the factually rejected v2 and use a narrower supported example.
  const correctionPath = join(target, "pilot-editorial-v3.json");
  const correctionIntent = join(target, "pilot-editorial-v3-intent.json");
  const correctionBrief = CreativeBriefSchema.parse({
    ...chapterBrief,
    topic:
      "Message queues in software architecture: synchronous report-generation request versus an asynchronous API submitting a report-generation job to one queue and one worker",
    instructions:
      "Opening chapter of a continuous 15-minute documentary. Next chapter: Producer and Consumer Roles. Use one report-generation example throughout, with only client, API, message queue and worker as architecture actors. In the synchronous alternative, the client waits for the API to return the report; a slow operation delays the response, but this does not imply a blocked operating-system thread. In the asynchronous alternative the client submits a job, the API enqueues it, and only after broker acceptance the API can return an accepted or pending status, not a finished report. The worker receives the job from the queue and processes it separately. Separate broker acknowledgement, API acceptance and eventual job completion; durability depends on configuration and a queue can fill or fail. Do not promise responsiveness, successful processing, exactly-once delivery or instant response. No fan-out, multiple subscriber services, payment, inventory, order events, polling, databases or external services in this simple opening example. Eight distinct stages: introduce the concrete user need, synchronous request path, slow processing consequence, asynchronous submission, broker acceptance and pending response, worker processing, limitation and transition to producer/consumer roles. Use natural spoken English and no invented metrics or guarantees.",
  });
  const correctionBinding = {
    policy: "opening-chapter-editorial-v3",
    planDigest: modularPlanDigest(plan),
    originalScriptSha256: sha(serial(pilotScript)),
    rejectedV2ScriptSha256: revised ? sha(serial(activeScript)) : null,
    brief: correctionBrief,
    identity,
  };
  function checkCorrection(script: Script) {
    checkEditorialScript(script);
    const narration = script.segments
      .map((segment) => segment.narration)
      .join(" ");
    if (
      /\b(?:payment|inventory|Order_Created|fire.and.forget|polls?|polling|pulls?|pulling|fan.out|subscribers?|success status|request is considered fulfilled)\b/i.test(
        narration,
      )
    )
      throw new AiError(
        "SCHEMA_INVALID",
        "Keep the single client/API/queue/worker report-job example. No unsupported routing, success claim or additional service.",
      );
    if (
      !["client", "API", "queue", "worker"].every((role) =>
        new RegExp("\\b" + role + "\\b", "i").test(narration),
      )
    )
      throw new AiError(
        "SCHEMA_INVALID",
        "Explain the actual client, API, queue and worker roles.",
      );
  }
  if (mode === "--correct-pilot" && !existsSync(correctionPath)) {
    assert(revised, "Expected retained v2 editorial evidence.");
    assert(
      !existsSync(correctionIntent),
      "Prior correction unresolved; retain evidence.",
    );
    await writeFile(correctionIntent, serial(correctionBinding), {
      flag: "wx",
      mode: 0o600,
    });
    const result = await generateScript(provider, correctionBrief, {
      model: identity.model,
      signal,
      narrationPlanning: planning,
      executionPlanning: true,
      finalScriptReasoningRepair: true,
      validateScript: checkCorrection,
      onAttemptRejected: (event) => console.log(JSON.stringify(event)),
    });
    assert.equal(result.model, identity.model);
    assert.equal(result.data.segments.length, pilotScript.segments.length);
    checkCorrection(result.data);
    const currentModel = (await provider.listModels(signal)).find(
      (entry) => entry.name === identity.model,
    );
    assert.equal(currentModel?.digest, identity.digest);
    await save(correctionPath, { binding: correctionBinding, result });
  }
  const corrected = existsSync(correctionPath);
  if (corrected) {
    assert(revised);
    const record = (await read(correctionPath)) as {
      binding: unknown;
      result: { model: string; data: unknown };
    };
    assert.deepEqual(record.binding, correctionBinding);
    assert.equal(record.result.model, identity.model);
    const generated = ScriptSchema.parse(record.result.data);
    assert.equal(generated.segments.length, pilotScript.segments.length);
    checkCorrection(generated);
    activeScript = ScriptSchema.parse({
      ...generated,
      segments: generated.segments.map((segment, i) => ({
        ...segment,
        id: id(i),
      })),
    });
    await save(join(target, "pilot-corrected-script.json"), activeScript);
  } else {
    assert(
      !existsSync(correctionIntent),
      "Prior correction unresolved; retain evidence.",
    );
  }
  if (mode === "--correct-pilot") {
    assert(corrected);
    console.log(
      "CORRECTED CHAPTER SCRIPT RETAINED; factual review required before visual replan.",
    );
    return;
  }
  assert(
    !revised || corrected,
    "V2 factual review HOLD; use the explicit correction phase.",
  );
  assert(
    !revised || (mode !== "--author-all" && mode !== "--render-all"),
    "Full documentary revision integration awaits revised pilot approval.",
  );
  const activeBrief = corrected
    ? correctionBrief
    : revised
      ? revisionBrief
      : chapterBrief;
  const revisedDurations = revised
    ? allocateDurations(activeScript, activeBrief, planning)
    : undefined;
  const expectedScenes = activeScript.segments.map((segment, i) => ({
    id: segment.id,
    narration: segment.narration,
    estimatedDurationSec: revised
      ? revisedDurations![i]!
      : pilotBoard.scenes[i]!.estimatedDurationSec,
  }));
  const technicalScope = corrected
    ? "pilot-corrected"
    : revised
      ? "pilot-revised"
      : "pilot";

  // The old documentary concept planner is retained as authoring evidence.
  // Replan visuals only through the existing standard-artwork slot planner.
  // This is a separate private qualification, not a rewrite of the episode.
  const technicalPath = join(target, technicalScope + "-technical-plan.json");
  const technicalIntent = join(
    target,
    technicalScope + "-technical-intent.json",
  );
  const binding = {
    policy: corrected
      ? "corrected-chapter-standard-artwork-v3"
      : revised
        ? "revised-chapter-standard-artwork-v2"
        : "retained-chapter-standard-artwork-v1",
    planDigest: modularPlanDigest(plan),
    scriptSha256: sha(serial(activeScript)),
    originalStoryboardSha256: sha(serial(pilotBoard)),
    identity,
  };
  if (mode === "--replan-pilot" && !existsSync(technicalPath)) {
    assert(
      !existsSync(technicalIntent),
      "Prior visual request unresolved; inspect retained evidence.",
    );
    await writeFile(technicalIntent, serial(binding), {
      flag: "wx",
      mode: 0o600,
    });
    const result = await generateStoryboard(
      provider,
      activeBrief,
      activeScript,
      {
        model: identity.model,
        signal,
        narrationPlanning: {
          profileId: DOCUMENTARY_PACING_PROFILE_ID,
          trailingPause: true,
        },
        shortDraftVisuals: true,
        executionPlanning: true,
        // Reuse the existing scene-level visual validation and recovery only.
        // No automatic short creation, narration generation or job submission.
        automaticPrivateProduction: true,
        requireExecutionExample: false,
        onAttemptRejected: (event) => console.log(JSON.stringify(event)),
      },
    );
    assert.equal(result.model, identity.model);
    assert.deepEqual(
      result.data.scenes.map(({ id, narration, estimatedDurationSec }) => ({
        id,
        narration,
        estimatedDurationSec,
      })),
      expectedScenes,
    );
    assert.equal(
      standardTechnicalArtworkIssue(
        result.data.scenes.map((scene) => ({ scene })),
      ),
      undefined,
    );
    const currentModel = (await provider.listModels(signal)).find(
      (entry) => entry.name === identity.model,
    );
    assert.equal(currentModel?.digest, identity.digest);
    await save(technicalPath, { binding, result });
  }
  let technicalPilot = pilotBoard;
  if (existsSync(technicalPath)) {
    const storedVisual = (await read(technicalPath)) as {
      binding: unknown;
      result: { model: string; data: unknown };
    };
    assert.deepEqual(storedVisual.binding, binding);
    assert.equal(storedVisual.result.model, identity.model);
    technicalPilot = StoryboardSchema.parse(storedVisual.result.data);
    assert.equal(technicalPilot.themeId, pilotBoard.themeId);
    assert.deepEqual(technicalPilot.format, pilotBoard.format);
    assert.deepEqual(
      technicalPilot.scenes.map(({ id, narration, estimatedDurationSec }) => ({
        id,
        narration,
        estimatedDurationSec,
      })),
      expectedScenes,
    );
    assert.equal(
      standardTechnicalArtworkIssue(
        technicalPilot.scenes.map((scene) => ({ scene })),
      ),
      undefined,
    );
    await save(
      join(target, technicalScope + "-technical-storyboard.json"),
      technicalPilot,
    );
  } else {
    assert(
      !existsSync(technicalIntent),
      "Prior visual request unresolved; inspect retained evidence.",
    );
  }
  if (mode === "--replan-pilot") {
    console.log(
      "TECHNICAL VISUAL REPLAN COMPLETE; selected narration and original chapter checkpoint preserved.",
    );
    return;
  }

  if (mode === "--author-all") {
    assert(
      existsSync(join(target, "pilot-export.json")),
      "Review the original pilot export first.",
    );
    const result = await runLocalModularDocumentary(modular, plan, provider, {
      signal,
      onEpisode: (event) => console.log(JSON.stringify(event)),
    });
    assert(
      result.status === "complete" && result.result,
      "Documentary incomplete; retain episode checkpoints.",
    );
    assert.deepEqual(
      result.result.storyboard.scenes.slice(0, 8),
      pilotBoard.scenes,
    );
    assert.deepEqual(
      result.result.script.segments.slice(0, 8),
      pilotScript.segments,
    );
    await save(join(target, "full-result.json"), result.result);
    await save(join(target, "full-script.json"), result.result.script);
    await save(join(target, "full-storyboard.json"), result.result.storyboard);
    console.log(
      "FULL AUTHORING COMPLETE; review actual script and storyboard.",
    );
    return;
  }

  const full = mode === "--render-all";
  assert(
    !full || !existsSync(technicalPath),
    "Full visual integration must reuse the approved technical pilot and replan later chapters before rendering.",
  );
  assert(
    !revised || existsSync(technicalPath),
    "Revised pilot requires an accepted technical visual plan.",
  );
  const scope = full ? "full" : technicalScope;
  const board = full
    ? StoryboardSchema.parse(await read(join(target, "full-storyboard.json")))
    : technicalPilot;
  const script = full
    ? ScriptSchema.parse(await read(join(target, "full-script.json")))
    : activeScript;
  assert.deepEqual(
    board.scenes.map(({ id, narration }) => ({ id, narration })),
    script.segments.map(({ id, narration }) => ({ id, narration })),
  );
  assert.equal(board.themeId, theme.id);
  assert.deepEqual(board.format, brief.format);
  if (full) {
    const result = (await read(join(target, "full-result.json"))) as {
      planDigest: string;
      storyboard: unknown;
      script: unknown;
    };
    assert.equal(result.planDigest, modularPlanDigest(plan));
    assert.deepEqual(result.storyboard, board);
    assert.deepEqual(result.script, script);
    assert.deepEqual(board.scenes.slice(0, 8), pilotBoard.scenes);
    assert.equal(board.scenes.length, 64);
  }
  assert(
    board.scenes.some(
      (scene) =>
        scene.type === "diagram" &&
        "objectVersion" in scene.props &&
        architectureArtworkForDiagram(scene.props, 2) !== undefined,
    ),
    "Technical artwork HOLD: no eligible diagram in the actual generated board.",
  );

  const records = join(
    target,
    corrected
      ? "media-records-editorial-v3"
      : revised
        ? "media-records-editorial-v2"
        : "media-records",
  );
  await privateDir(records);
  const store = await LocalAssetStore.create(config.dataDir);
  const speechProvider = new KokoroSpeechProvider({
    pythonPath:
      process.env.KOKORO_PYTHON_PATH ??
      resolve(root, "models/kokoro/.venv/bin/python"),
    scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
    modelPath: resolve(root, "models/kokoro/kokoro-v1.0.onnx"),
    voicesPath: resolve(root, "models/kokoro/voices-v1.0.bin"),
  });
  const captionProvider = new WhisperCaptionProvider({
    whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
    ffmpegPath: config.ffmpegPath,
    modelPath: resolve(root, "models/whisper/ggml-base.en.bin"),
  });
  const sources: VerifiedSceneAudio[] = [];
  let reused = 0;
  for (const [index, scene] of board.scenes.entries()) {
    signal.throwIfAborted();
    const path = join(records, scene.id + ".json");
    let speech: unknown;
    let captions: unknown;
    if (existsSync(path)) {
      const record = (await read(path)) as {
        scene: unknown;
        speech: unknown;
        captions: unknown;
      };
      assert.deepEqual(record.scene, scene);
      speech = record.speech;
      captions = record.captions;
      reused++;
    } else {
      console.log("Measuring:", scene.id);
      speech = await synthesizeScene(speechProvider, store, scene, {
        language: brief.language,
        voiceId: "af_sarah",
        speed: 1,
        signal,
      });
      const captionSource = await loadCaptionSource(
        scene,
        speech,
        brief.language,
        store,
      );
      captions = await generateCaptionRecord(
        captionProvider,
        store,
        captionSource,
        signal,
      );
      await save(path, { scene, speech, captions });
    }
    const captionSource = await loadCaptionSource(
      scene,
      speech,
      brief.language,
      store,
    );
    const raw = validateCaptionRecord(captions, captionSource);
    const audio = await store.read(captionSource.asset.id);
    const pcm = inspectPcmWav(audio.bytes);
    assert.equal(sha(audio.bytes), captionSource.asset.sha256);
    assert.equal(pcm.sampleRate, 24000);
    assert.equal(pcm.durationMs, captionSource.asset.durationMs);
    assert(pcm.peak > 0);
    // Exact script reconciliation is fail-closed, not a silent numeric repair.
    const reconciliation = reconcileCaptionRecord(raw, captionSource);
    await save(
      join(records, scene.id + "-reconciliation.json"),
      reconciliation,
    );
    sources.push({
      sceneId: scene.id,
      asset: captionSource.asset,
      captions: reconciliation.corrected.cues,
      pauseAfterMs: index === board.scenes.length - 1 ? 0 : 250,
    });
  }

  const measuredPath = join(target, scope + "-measured-manifest.json");
  const preparedPath = join(target, scope + "-prepared-manifest.json");
  const measured = existsSync(measuredPath)
    ? VideoManifestSchema.parse(await read(measuredPath))
    : compileAudioTimeline(board, theme, sources, {
        manifestId: randomUUID(),
        projectId: randomUUID(),
        revisionId: randomUUID(),
        componentVersion: COMPONENT_VERSION,
        seed: 42,
      });
  assert.deepEqual(
    measured.scenes.map((entry) => entry.scene),
    board.scenes,
  );
  assert.deepEqual(measured.theme, theme);
  const measuredReplay = compileAudioTimeline(board, theme, sources, {
    manifestId: measured.id,
    projectId: measured.projectId,
    revisionId: measured.revisionId,
    componentVersion: COMPONENT_VERSION,
    seed: 42,
  });
  assert.deepEqual(measured, measuredReplay);
  await save(measuredPath, measured);
  const prepared = existsSync(preparedPath)
    ? VideoManifestSchema.parse(await read(preparedPath))
    : selectNarratedRender(
        await planMeasuredChoreography(provider, measured, signal, undefined, {
          compactLocal: true,
          executionDirector: true,
          requireStandardArtwork: !full && existsSync(technicalPath),
          onScene: (event) => console.log(JSON.stringify(event)),
        }),
        "burned-in",
      ).manifest;
  assert.deepEqual(
    prepared.scenes.map((entry) => entry.scene),
    board.scenes,
  );
  assert.equal(prepared.durationInFrames, measured.durationInFrames);
  assert.deepEqual(prepared.theme, theme);
  assert.deepEqual(prepared.assets, measured.assets);
  assert.deepEqual(
    prepared.scenes.map((entry) => ({
      start: entry.startFrame,
      duration: entry.durationInFrames,
      audio: entry.audioAssetId,
      captions: entry.captions,
    })),
    measured.scenes.map((entry) => ({
      start: entry.startFrame,
      duration: entry.durationInFrames,
      audio: entry.audioAssetId,
      captions: entry.captions,
    })),
  );
  await save(preparedPath, prepared);

  const artwork = prepared.scenes.filter(
    (entry) => entry.architectureArtwork,
  ).length;
  const execution = prepared.scenes.filter(
    (entry) => entry.executionBinding,
  ).length;
  const choreography = prepared.scenes.filter(
    (entry) => entry.choreography,
  ).length;
  assert(
    artwork > 0 && execution + choreography > 0,
    "Technical visual HOLD: no bound artwork or measured motion.",
  );
  const renderId = runId + "-" + scope;
  const cli = join(root, "data", "cli");
  await mkdir(cli, { recursive: true, mode: 0o700 });
  assert.equal(await realpath(cli), cli);
  const directory = join(cli, renderId);
  await privateDir(directory);
  await privateDir(join(directory, "audio-manifests"));
  const hash = sha(serial(prepared));
  await save(join(directory, "audio-manifests", hash + ".json"), prepared);
  const output = join(directory, "narrated-exports", hash + "-burned-in");
  await provider.releaseIfRunning(signal);
  if (!existsSync(output)) {
    console.log("Rendering", scope, prepared.durationInFrames, "frames");
    await runSupervised(
      process.execPath,
      [
        "--import",
        "tsx",
        resolve(root, "apps/cli/src/render-worker.ts"),
        renderId,
        hash,
        prepared.id,
        prepared.projectId,
        prepared.revisionId,
        ...(full ? ["--modular"] : []),
      ],
      {
        cwd: resolve(root, "apps/worker"),
        signal,
        timeoutMs: narratedRenderDeadlines(prepared.durationInFrames)
          .supervisorMs,
      },
    );
  }
  const metadata = await verifyExport(
    output,
    prepared,
    manifestHash(prepared),
    config,
    signal,
    full ? "modular" : "standard",
  );
  const receipt = {
    scope,
    output,
    planDigest: modularPlanDigest(plan),
    manifestSha256: hash,
    scenes: prepared.scenes.length,
    frames: prepared.durationInFrames,
    durationSec: prepared.durationInFrames / prepared.format.fps,
    architectureArtworkBindings: artwork,
    executionBindings: execution,
    choreographyBindings: choreography,
    metadata,
    editorialApproval: false,
    publicationAllowed: false,
  };
  await save(join(target, scope + "-export.json"), receipt);
  console.log(serial({ ...receipt, mediaRecordsReusedThisInvocation: reused }));
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Private technical launch failed.",
  );
  process.exitCode = 1;
});
