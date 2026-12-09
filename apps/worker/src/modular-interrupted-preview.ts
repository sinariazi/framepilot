import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  realpath,
  readdir,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  compileCompletedMicroSection,
  continueInterruptedModularDocumentary,
  loadGatewayApiKey,
  RETIRED_QWEN4_MODEL,
  modularPlanDigest,
  reconcileMicroUsage,
  validateModularDocumentaryPlan,
  validateModularEpisodeTransition,
} from "@framepilot/ai";
import {
  generateCaptionRecord,
  inspectPcmWav,
  KokoroSpeechProvider,
  KOKORO_ID,
  loadCaptionSource,
  LocalAssetStore,
  synthesizeScene,
  validateCaptionRecord,
  WhisperCaptionProvider,
} from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { StoryboardSchema, ThemeSchema } from "@framepilot/schemas";
import { artifactHash } from "@framepilot/storage";
import {
  compileAudioTimeline,
  type VerifiedSceneAudio,
} from "@framepilot/timeline";
import { COMPONENT_VERSION } from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { renderNarrated } from "../../cli/src/narrated-render.ts";
import { verifyCalibratedSpeech } from "./documentary-pacing.ts";
import themeInput from "../../../examples/theme.json" with { type: "json" };

const sourceName = "fp059-real-modular-0DXaaaaD";
const jobId = "f8d9fef5-3848-467e-b24a-5f0096336472";
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const same = (left: unknown, right: unknown) =>
  assert.deepEqual(
    JSON.parse(JSON.stringify(left)),
    JSON.parse(JSON.stringify(right)),
  );

async function main() {
  const [mode, ...extra] = process.argv.slice(2);
  assert(
    !extra.length &&
      (mode === "--inspect" ||
        mode === "--private-preview" ||
        mode === "--authorize-reserved-timeout-continuation"),
    "Expected explicit inspection or private preview.",
  );
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const source = join(tmp, sourceName);
  assert.equal(await realpath(source), source);
  const output = await realpath(
    process.env.FRAMEPILOT_INTERRUPTED_PREVIEW_TARGET ?? "",
  );
  assert.equal(dirname(output), tmp);
  assert.match(basename(output), /^fp059-interrupted-preview-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(output)).mode & 0o077, 0);
  assert.equal((await readdir(output)).length, 0);
  const ledger = join("data", "hosted-modular-generation", jobId);
  // All source bytes consumed below are verified against the preserved manifest.
  // Never open a writable checkpoint store, mutate the database or call a gateway.
  const manifestBytes = await readFile(join(source, "SHA256SUMS"));
  const manifestHash = digest(manifestBytes);
  assert.equal(manifestHash, process.env.FRAMEPILOT_INTERRUPTED_SOURCE_SHA256);
  assert.equal(
    manifestHash,
    "1920899bdec9690720673140735afec98690a56580ea53dbd5c8f20f2668c000",
  );
  const members = new Map<string, string>();
  for (const line of manifestBytes.toString("utf8").trimEnd().split("\n")) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    assert(match && match[1] && match[2]);
    const name = match[2];
    assert(
      name
        .split("/")
        .every(
          (part) =>
            /^[A-Za-z0-9_.-]+$/.test(part) && part !== "." && part !== "..",
        ),
    );
    assert(!members.has(name));
    members.set(name, match[1]);
  }
  async function verified(name: string) {
    const hash = members.get(name);
    assert(hash, "Source file not bound: " + name);
    const path = join(source, name);
    assert.equal(await realpath(path), path);
    const info = await lstat(path);
    assert(
      info.isFile() && !info.isSymbolicLink() && info.size <= 32 * 1024 * 1024,
    );
    const bytes = await readFile(path);
    assert.equal(digest(bytes), hash, name);
    return bytes;
  }
  const read = async (name: string) =>
    JSON.parse((await verified(name)).toString("utf8"));
  const save = async (name: string, value: unknown) =>
    writeFile(join(output, name), serial(value), { flag: "wx", mode: 0o600 });
  const auth = await read("authorization.json");
  const terminal = await read("terminal-job.json");
  const outcome = await read("outcome.json");
  assert.equal(terminal.id, jobId);
  assert.equal(terminal.status, "failed");
  assert.equal(outcome.jobStatus, "failed");
  assert.equal(outcome.storyboardPublishedToDraft, false);
  assert.equal(outcome.editorialApproval, false);
  assert.equal(outcome.acceptedRecords, 51);
  const binding = await read(join(ledger, "hosted-authorization.json"));
  assert.equal(binding.policy, "modular-hosted-fresh-ledger-v1");
  assert.equal(binding.model, RETIRED_QWEN4_MODEL);
  assert.equal(binding.budgetNanoUsd, 750_000_000);
  same(binding.rates, auth.selection.rates);
  assert.equal(binding.request.runId, jobId);
  const stored = await read(join(ledger, "plan.json"));
  const plan = validateModularDocumentaryPlan(stored.plan);
  assert.equal(stored.planDigest, modularPlanDigest(plan));
  assert.equal(plan.runId, jobId);
  assert.equal(plan.outlineSourceRunId, jobId);
  same(plan.brief, auth.brief);
  same(plan.brief, binding.request.brief);
  same(plan.identity, binding.identity);
  assert.equal(plan.outline.sections.length, 8);
  assert(
    !members.has(join(ledger, "session-001.outcome.json")),
    "Unexpected sealed session.",
  );
  const start = await read(join(ledger, "session-001.start.json"));
  same(start, { session: 1, binding, previousSeal: null, inventory: {} });
  const raw = (
    await verified(join(ledger, "session-001.usage.jsonl"))
  ).toString("utf8");
  assert(raw.endsWith("\n"));
  const lines = raw.trimEnd().split("\n");
  assert(lines.length >= 4 && lines.length % 2 === 0);
  const prior = reconcileMicroUsage(
    lines.slice(0, -2).join("\n") + "\n",
    binding.rates,
    binding.budgetNanoUsd,
  );
  const reserved = JSON.parse(lines.at(-2)!);
  const unknown = JSON.parse(lines.at(-1)!);
  assert.equal(reserved.event, "reserved");
  assert.equal(reserved.request, prior.requests + 1);
  assert.deepEqual(unknown, {
    event: "unknown",
    request: reserved.request,
    code: "TIMEOUT",
  });
  assert(
    Number.isSafeInteger(reserved.inputTokenAllowance) &&
      reserved.inputTokenAllowance >= 32768,
  );
  assert(
    Number.isSafeInteger(reserved.outputTokenAllowance) &&
      reserved.outputTokenAllowance > 0 &&
      reserved.outputTokenAllowance <= 16384,
  );
  assert.equal(
    reserved.reservedNanoUsd,
    reserved.inputTokenAllowance * binding.rates.inputNanoUsd +
      reserved.outputTokenAllowance * binding.rates.outputNanoUsd,
  );
  const totalReserved = prior.reservedNanoUsd + reserved.reservedNanoUsd;
  assert(totalReserved <= binding.budgetNanoUsd);
  const records = (await read("accepted-records.json")) as {
    episode_index: number;
    stage: number;
    sha256: string;
    payload: unknown;
  }[];
  assert.equal(records.length, 51);
  const master = records[0]!;
  assert.equal(master.episode_index, -1);
  assert.equal(master.stage, 0);
  assert.equal(master.sha256, artifactHash(master.payload));
  same(master.payload, plan);
  let row = 1;
  const episodes = [];
  const initial = [];
  for (let index = 0; index < 3; index++) {
    const name = "episode-" + String(index + 1).padStart(2, "0");
    const count = index < 2 ? 24 : 2;
    const episodeDir = join(ledger, name);
    const end = await read(join(episodeDir, "attempt-001.outcome.json"));
    assert.equal(end.status, index < 2 ? "complete" : "blocked");
    assert.equal(end.stages, count);
    assert.equal(end.attempt, 1);
    let previous:
      ReturnType<typeof validateModularEpisodeTransition> | undefined;
    for (let stage = 1; stage <= count; stage++) {
      const file = join(
        episodeDir,
        "checkpoint-" + String(stage).padStart(3, "0") + ".json",
      );
      const checkpoint = validateModularEpisodeTransition(
        plan,
        index,
        previous,
        await read(file),
      );
      const db = records[row++]!;
      assert.equal(db.episode_index, index);
      assert.equal(db.stage, stage);
      assert.equal(db.sha256, artifactHash(db.payload));
      same(db.payload, checkpoint);
      previous = checkpoint;
    }
    assert(previous);
    initial.push({ index, attempts: 1, checkpoint: previous });
    if (index < 2) {
      const compiled = compileCompletedMicroSection(previous);
      const storyboard = StoryboardSchema.parse({
        ...compiled.storyboard,
        scenes: compiled.storyboard.scenes.map((scene, i) => ({
          ...scene,
          id: name + "-scene-" + String(i + 1).padStart(2, "0"),
        })),
      });
      assert.equal(storyboard.scenes.length, 8);
      await save(name + "-storyboard.json", storyboard);
      await save(name + "-script.json", compiled.script);
      episodes.push({
        name,
        storyboard,
        plannedDurationSec: storyboard.scenes.reduce(
          (n, s) => n + s.estimatedDurationSec,
          0,
        ),
      });
    }
  }
  assert.equal(row, records.length);
  const review = {
    sourceManifestSha256: manifestHash,
    originalJobId: jobId,
    model: RETIRED_QWEN4_MODEL,
    terminalError: "TIMEOUT",
    acceptedRecords: records.length,
    completeEpisodes: 2,
    partialEpisodeStages: 2,
    settledRequests: prior.requests,
    unknownRequests: 1,
    unknownRequestId: reserved.request,
    settledReportedEstimateNanoUsd: prior.estimatedNanoUsd,
    unknownReservationNanoUsd: reserved.reservedNanoUsd,
    cumulativeReservationNanoUsd: totalReserved,
    originalCapNanoUsd: binding.budgetNanoUsd,
    unreservedNanoUsd: binding.budgetNanoUsd - totalReserved,
    billingReconciled: false,
    continuationAuthorized: false,
    editorialApproval: false,
    measuredAudioCertified: false,
    newHostedRequests: 0,
    episodes: episodes.map(({ name, storyboard, plannedDurationSec }) => ({
      name,
      title: storyboard.title,
      plannedDurationSec,
      scenes: storyboard.scenes.map(({ id, type, narration }) => ({
        id,
        type,
        narration,
      })),
    })),
  };
  await save("review.json", review);
  console.log(serial(review));
  if (mode === "--inspect") return;
  if (mode === "--authorize-reserved-timeout-continuation") {
    assert.equal(totalReserved, 115630080);
    assert.equal(prior.requests, 52);
    assert.equal(reserved.request, 53);
    const directory = join(tmp, "fp059-continuation-" + jobId);
    // One deterministic directory across all explicitly authorized attempts.
    // Never choose a new directory to bypass previously consumed allowance.
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const result = await continueInterruptedModularDocumentary(
      directory,
      {
        sourceManifestSha256: manifestHash,
        plan,
        initial,
        originalJournal: raw,
        originalCapNanoUsd: binding.budgetNanoUsd,
        rates: binding.rates,
      },
      {
        authorized: true,
        apiKey: loadGatewayApiKey(root),
        signal: AbortSignal.timeout(3 * 60 * 60 * 1000),
        onEpisode: (event) =>
          console.log(
            JSON.stringify({ event: "continuation.episode", ...event }),
          ),
      },
    );
    await save("continuation-result.json", result);
    if (result.result) {
      await save("storyboard-for-review.json", result.result.storyboard);
      await save("script-for-review.json", result.result.script);
    }
    console.log(
      serial({
        ...result,
        result: undefined,
        recoveryDirectory: directory,
        editorialApproval: false,
      }),
    );
    return;
  }
  // A local private diagnostic preview is not editorial approval of the source
  // documentary. No extra language-model calls or measured choreography.
  process.env.DATABASE_URL = "";
  process.env.AI_GATEWAY_API_KEY = "";
  process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION = "0";
  process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY = "0";
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
  process.env.OLLAMA_MODEL = "qwen3:4b";
  process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA = "0";
  process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA = "0";
  process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
  process.env.FRAMEPILOT_DATA_DIR = join(output, "assets");
  const config = loadRuntimeConfig();
  const signal = AbortSignal.timeout(3600000);
  await verifyCalibratedSpeech(
    root,
    {
      provider: KOKORO_ID,
      voiceId: "af_sarah",
      speed: 1,
      language: plan.brief.language,
    },
    signal,
  );
  const theme = ThemeSchema.parse(themeInput);
  assert.equal(theme.id, plan.brief.themeId);
  const modelDir = resolve(root, "models", "kokoro");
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
    ffmpegPath: config.ffmpegPath,
    modelPath: resolve(root, "models/whisper/ggml-base.en.bin"),
  });
  const store = await LocalAssetStore.create(config.dataDir);
  const results = [];
  for (const { name, storyboard, plannedDurationSec } of episodes) {
    const runId = randomUUID();
    const directory = join(root, "data", "cli", runId);
    await mkdir(join(directory, "audio-manifests"), {
      recursive: true,
      mode: 0o700,
    });
    const sources: VerifiedSceneAudio[] = [];
    for (const [index, scene] of storyboard.scenes.entries()) {
      signal.throwIfAborted();
      console.log("Preparing local media: " + scene.id);
      const speech = await synthesizeScene(speechProvider, store, scene, {
        language: plan.brief.language,
        voiceId: "af_sarah",
        speed: 1,
        signal,
      });
      const captionSource = await loadCaptionSource(
        scene,
        speech,
        plan.brief.language,
        store,
      );
      const audio = await store.read(captionSource.asset.id);
      const pcm = inspectPcmWav(audio.bytes);
      assert.equal(pcm.sampleRate, 24000);
      assert.equal(pcm.durationMs, captionSource.asset.durationMs);
      assert(pcm.peak > 0);
      const captions = validateCaptionRecord(
        await generateCaptionRecord(
          captionProvider,
          store,
          captionSource,
          signal,
        ),
        captionSource,
      );
      await save(scene.id + "-speech.json", speech);
      await save(scene.id + "-captions.json", captions);
      sources.push({
        sceneId: scene.id,
        asset: captionSource.asset,
        captions: captions.cues,
        pauseAfterMs: index === storyboard.scenes.length - 1 ? 0 : 250,
      });
    }
    const manifest = selectNarratedRender(
      compileAudioTimeline(storyboard, theme, sources, {
        manifestId: runId,
        projectId: runId,
        revisionId: runId,
        componentVersion: COMPONENT_VERSION,
        seed: 42,
      }),
      "burned-in",
    ).manifest;
    const input = serial(manifest);
    const hash = digest(input);
    await writeFile(join(directory, "audio-manifests", hash + ".json"), input, {
      flag: "wx",
      mode: 0o600,
    });
    await renderNarrated([runId, hash, "--burned-in", "--approve"], {
      id: runId,
      projectId: runId,
      revisionId: runId,
    });
    const result = join(output, name + "-preview");
    await cp(join(directory, "narrated-exports", hash + "-burned-in"), result, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    results.push({
      name,
      runId,
      output: result,
      plannedDurationSec,
      measuredDurationSec: manifest.durationInFrames / manifest.format.fps,
      scenes: manifest.scenes.length,
      captions: manifest.scenes.reduce(
        (n, scene) => n + scene.captions.length,
        0,
      ),
    });
    console.log(serial(results.at(-1)));
  }
  await save("preview-report.json", {
    sourceManifestSha256: manifestHash,
    results,
    newHostedRequests: 0,
    measuredChoreographyGenerated: false,
    editorialApproval: false,
    fullDocumentaryComplete: false,
  });
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Interrupted documentary inspection failed.",
  );
  process.exitCode = 1;
});
