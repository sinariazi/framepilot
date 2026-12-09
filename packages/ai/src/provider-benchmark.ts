import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { CreativeBriefSchema, SceneSchema } from "@framepilot/schemas";
import { z } from "zod";
import { loadGatewayApiKey } from "./gateway-credentials.ts";
import {
  AiError,
  DraftGenerationError,
  GatewayProvider,
  GATEWAY_MODEL,
  DOCUMENTARY_PROMPT_VERSION,
  DOCUMENTARY_SCRIPT_POLICY_VERSION,
  PROMPT_VERSION,
  benchmarkNextDocumentarySection,
  benchmarkRecoveredDocumentaryVisuals,
  createAiProvider,
  generateDraft,
  proposeScene,
  type GatewayUsageEvent,
  type DraftOptions,
} from "./index.ts";

const FIXTURE = "fp059-generation-p7fzre9t";
const FIXTURE_HASH =
  "5c90eed2e7384b0ca3df5a425a48c5ed280d2af08b0d99b0988bd0794006667a";
const RECOVERY = "fp061-benchmark-5VoMTT";
const RECOVERY_HASH =
  "5e9777bcd99960ac374b1b38b48844732362be59b5008b61ab43f7775a541120";
const SCRIPT_HASH =
  "b7262c9432dffdb6841c67c02d66333a19797b49eb0f95364a532e31f73e6cf7";
const VISUAL_RECOVERY = "fp061-benchmark-z6iWjf";
const VISUAL_RECOVERY_HASH =
  "aafc7d4df10ff9c5c1fbb55678fef7dfa528a3c8edba5d4e54350494ccc58e4e";
const VISUAL_HASH =
  "e047682e85705bf3b8b45b95efab63c5225b01860790f5c2407484e40a227ac0";
const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");

function checkpoint(root: string): unknown {
  const dir = realpathSync(join(root, "tmp", FIXTURE));
  assert.equal(dirname(dir), realpathSync(join(root, "tmp")));
  assert.equal(basename(dir), FIXTURE);
  const sums = readFileSync(join(dir, "SHA256SUMS"));
  assert.equal(digest(sums), FIXTURE_HASH);
  const members = new Set<string>();
  for (const line of sums.toString("utf8").trim().split("\n")) {
    const match = /^([a-f0-9]{64})  ([a-zA-Z0-9._-]+)$/.exec(line);
    assert(match, "Unexpected evidence manifest entry.");
    const [, hash, name] = match;
    assert(name && name !== "." && name !== ".." && !members.has(name));
    const path = join(dir, name);
    assert.equal(realpathSync(path), path);
    assert.equal(digest(readFileSync(path)), hash);
    members.add(name);
  }
  assert(members.has("interrupted-generation.json"));
  const value = JSON.parse(
    readFileSync(join(dir, "interrupted-generation.json"), "utf8"),
  );
  assert.equal(value.kind, "documentary-checkpoint");
  assert.equal(value.data.sections.length, 2);
  return value.data;
}

function recoveredScript(root: string): unknown {
  const dir = realpathSync(join(root, "tmp", RECOVERY));
  assert.equal(dirname(dir), realpathSync(join(root, "tmp")));
  assert.equal(basename(dir), RECOVERY);
  const sums = readFileSync(join(dir, "SHA256SUMS"));
  assert.equal(digest(sums), RECOVERY_HASH);
  const expected = new Set([
    "accepted-script.json",
    "report.json",
    "usage.jsonl",
  ]);
  let script: unknown;
  for (const line of sums.toString("utf8").trim().split("\n")) {
    const match = /^([a-f0-9]{64})  \.\/([a-z.-]+)$/.exec(line);
    assert(match, "Unexpected recovery manifest entry.");
    const [, hash, name] = match;
    assert(name && expected.delete(name), "Unexpected recovery file.");
    const path = join(dir, name);
    assert.equal(realpathSync(path), path);
    const bytes = readFileSync(path);
    assert.equal(digest(bytes), hash);
    if (name === "accepted-script.json") {
      assert.equal(hash, SCRIPT_HASH);
      script = JSON.parse(bytes.toString("utf8"));
    }
  }
  assert.equal(expected.size, 0);
  assert(script, "Recovered narration missing.");
  return script;
}

function retainedVisual(root: string) {
  const dir = realpathSync(join(root, "tmp", VISUAL_RECOVERY));
  assert.equal(dirname(dir), realpathSync(join(root, "tmp")));
  assert.equal(basename(dir), VISUAL_RECOVERY);
  const sums = readFileSync(join(dir, "SHA256SUMS"));
  assert.equal(digest(sums), VISUAL_RECOVERY_HASH);
  const expected = new Set(["report.json", "usage.jsonl", "visual-01.json"]);
  let visual: unknown;
  for (const line of sums.toString("utf8").trim().split("\n")) {
    const match = /^([a-f0-9]{64})  \.\/([a-z0-9.-]+)$/.exec(line);
    assert(match, "Unexpected visual recovery manifest entry.");
    const [, hash, name] = match;
    assert(name && expected.delete(name));
    const path = join(dir, name);
    assert.equal(realpathSync(path), path);
    const bytes = readFileSync(path);
    assert.equal(digest(bytes), hash);
    if (name === "visual-01.json") {
      assert.equal(hash, VISUAL_HASH);
      visual = JSON.parse(bytes.toString("utf8"));
    }
  }
  assert.equal(expected.size, 0);
  return z
    .strictObject({
      data: SceneSchema,
      model: z.literal(GATEWAY_MODEL),
      metrics: z.strictObject({
        elapsedMs: z.number().nonnegative(),
        promptTokens: z.number().int().nonnegative(),
        outputTokens: z.number().int().nonnegative(),
        attempts: z.literal(1),
        reasoningRemoved: z.boolean(),
      }),
      attempts: z.literal(1),
    })
    .parse(visual);
}

// This specific recovery source was interrupted before its manifest was
// written. The operator seals it locally and supplies the manifest digest.
// Validate the report against the recorded run and the already pinned scene.
function retainedVisualPrefix(root: string, manifestHash: string) {
  assert(/^[a-f0-9]{64}$/.test(manifestHash), "Invalid resume manifest hash.");
  const name = "fp061-benchmark-3YhmPJ";
  const dir = realpathSync(join(root, "tmp", name));
  assert.equal(dirname(dir), realpathSync(join(root, "tmp")));
  assert.equal(basename(dir), name);
  const sums = readFileSync(join(dir, "SHA256SUMS"));
  assert.equal(digest(sums), manifestHash);
  const names = Array.from(
    { length: 6 },
    (_, index) => "visual-" + String(index + 1).padStart(2, "0") + ".json",
  );
  const expected = new Set(["report.json", "usage.jsonl", ...names]);
  const files = new Map<string, Buffer>();
  for (const line of sums.toString("utf8").trim().split("\n")) {
    const match = /^([a-f0-9]{64})  \.\/([a-z0-9.-]+)$/.exec(line);
    assert(match, "Unexpected prefix manifest entry.");
    const [, hash, member] = match;
    assert(member && expected.delete(member));
    const path = join(dir, member);
    assert.equal(realpathSync(path), path);
    const bytes = readFileSync(path);
    assert.equal(digest(bytes), hash);
    files.set(member, bytes);
  }
  assert.equal(expected.size, 0);
  const report = JSON.parse(files.get("report.json")!.toString("utf8"));
  assert.equal(report.passed, false);
  assert.equal(report.mode, "hosted");
  assert.equal(report.fixture, "recovered-visuals");
  assert.equal(report.model, GATEWAY_MODEL);
  assert.equal(report.fixtureSha256, FIXTURE_HASH);
  assert.equal(report.recoveredEvidenceSha256, RECOVERY_HASH);
  assert.equal(report.recoveredScriptSha256, SCRIPT_HASH);
  assert.equal(report.retainedVisualSha256, VISUAL_HASH);
  assert.equal(report.retainedVisualEvidenceSha256, VISUAL_RECOVERY_HASH);
  assert.deepEqual(report.failure, {
    code: "HTTP_ERROR",
    detail: "storyboard: Gateway returned HTTP 429.",
  });
  assert.equal(report.persisted, false);
  assert.equal(report.editorialApproval, false);
  assert.equal(report.usage.requests, 6);
  assert.equal(report.usage.unknownRequests, 1);
  assert.equal(report.usage.blocked, true);
  assert.equal(report.usage.reservedNanoUsd, 24084480);
  assert.equal(report.usage.estimatedReportedUsageNanoUsd, 384760);
  const journal = files
    .get("usage.jsonl")!
    .toString("utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(journal.length, 12);
  const tokens = [
    [603, 56, 80460],
    [455, 59, 66740],
    [349, 49, 52540],
    [452, 57, 65720],
    [797, 110, 119300],
  ];
  for (let i = 0; i < 6; i++) {
    assert.deepEqual(journal[i * 2], {
      event: "reserved",
      request: i + 1,
      inputTokenAllowance: 32768,
      outputTokenAllowance: 2048,
      reservedNanoUsd: 4014080,
    });
    if (i < 5) {
      const [promptTokens, outputTokens, estimatedNanoUsd] = tokens[i]!;
      assert.deepEqual(journal[i * 2 + 1], {
        event: "settled",
        request: i + 1,
        promptTokens,
        outputTokens,
        reasoningTokens: 0,
        estimatedNanoUsd,
      });
    } else {
      assert.deepEqual(journal[i * 2 + 1], {
        event: "unknown",
        request: 6,
        code: "HTTP_ERROR",
      });
    }
  }
  const stage = z.strictObject({
    data: SceneSchema,
    model: z.literal(GATEWAY_MODEL),
    metrics: z.strictObject({
      elapsedMs: z.number().nonnegative(),
      promptTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      attempts: z.literal(1),
      reasoningRemoved: z.boolean(),
    }),
    attempts: z.literal(1),
  });
  const retained = names.map((member) =>
    stage.parse(JSON.parse(files.get(member)!.toString("utf8"))),
  );
  assert.deepEqual(retained[0], retainedVisual(root));
  for (const [index, result] of retained.slice(1).entries()) {
    assert.equal(result.metrics.promptTokens, tokens[index]![0]);
    assert.equal(result.metrics.outputTokens, tokens[index]![1]);
  }
  return retained;
}

// Conservative spacing for this detached recovery only. No automatic
// retry after HTTP 429, and no assertion about the actual provider limit.
function spacedFetch(): typeof fetch {
  let lastCompleted: number | undefined;
  return async (input, init) => {
    if (lastCompleted !== undefined) {
      const wait = Math.max(0, 15000 - (performance.now() - lastCompleted));
      await delay(wait, undefined, { signal: init?.signal ?? undefined });
    }
    try {
      return await fetch(input, init);
    } finally {
      lastCompleted = performance.now();
    }
  };
}

function integerEnv(key: string) {
  const raw = process.env[key] ?? "";
  if (!/^\d+$/.test(raw))
    throw new AiError("INVALID_REQUEST", key + " must be explicitly set.");
  return Number(raw);
}

async function main() {
  const [mode = "local", fixture = "section", ...extra] = process.argv.slice(2);
  assert(
    (mode === "local" || mode === "hosted") &&
      (fixture === "section" ||
        fixture === "short" ||
        (mode === "hosted" && fixture === "recovered-visuals")) &&
      extra.length === 0,
    "Usage: provider:benchmark local|hosted section|short; hosted recovered-visuals",
  );
  const root = findWorkspaceRoot();
  const config = loadRuntimeConfig();
  const source = fixture !== "short" ? checkpoint(root) : undefined;
  const recovered =
    fixture === "recovered-visuals" ? recoveredScript(root) : undefined;
  const prefixHash = process.env.FP061_VISUAL_RESUME_SHA256;
  if (prefixHash !== undefined && fixture !== "recovered-visuals")
    throw new AiError("INVALID_REQUEST", "Unexpected visual resume digest.");
  const retained =
    fixture === "recovered-visuals"
      ? prefixHash !== undefined
        ? retainedVisualPrefix(root, prefixHash)
        : [retainedVisual(root)]
      : [];
  if (
    mode === "local" &&
    (config.ollamaScope !== "loopback" || config.ollamaAccess.allowRemote)
  )
    throw new AiError(
      "INVALID_REQUEST",
      "The local benchmark requires loopback Ollama with remote access disabled.",
    );
  if (mode === "hosted" && process.env.FP061_AUTHORIZE_HOSTED !== "1")
    throw new AiError(
      "INVALID_REQUEST",
      "Explicit hosted benchmark and spending authorization is required.",
    );
  mkdirSync(resolve(root, "tmp"), { recursive: true });
  const dir = mkdtempSync(join(root, "tmp", "fp061-benchmark-"));
  const journal = openSync(join(dir, "usage.jsonl"), "wx", 0o600);
  const recordUsage = (event: GatewayUsageEvent) => {
    writeFileSync(journal, JSON.stringify(event) + "\n");
    fsyncSync(journal);
  };
  const save = (name: string, value: unknown) =>
    writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  let provider: ReturnType<typeof createAiProvider> | undefined;
  const model = mode === "local" ? config.ollamaModel : GATEWAY_MODEL;
  const rejections: unknown[] = [];
  let localModelDigest: string | undefined;
  const started = performance.now();
  try {
    provider =
      mode === "local"
        ? createAiProvider({ provider: "ollama", config })
        : createAiProvider({
            provider: "vercel-ai-gateway",
            options: {
              authorized: true,
              model: GATEWAY_MODEL,
              apiKey: loadGatewayApiKey(root),
              rates: {
                inputNanoUsd: integerEnv("FP061_INPUT_NANO_USD_PER_TOKEN"),
                outputNanoUsd: integerEnv("FP061_OUTPUT_NANO_USD_PER_TOKEN"),
                verifiedDate: process.env.FP061_PRICE_VERIFIED_DATE ?? "",
              },
              budgetNanoUsd: integerEnv("FP061_BUDGET_NANO_USD"),
              recordUsage,
              timeoutMs: config.inferenceTimeoutMs,
              fetchImpl: prefixHash === undefined ? undefined : spacedFetch(),
            },
          });
    if (mode === "local") {
      const installed = (await provider.listModels(controller.signal)).find(
        (entry) => entry.name === model,
      );
      assert(
        installed?.digest && /^[a-f0-9]{64}$/.test(installed.digest),
        "The local candidate needs an installed model digest.",
      );
      localModelDigest = installed.digest;
    }
    const options: DraftOptions & { model: string } = {
      model,
      signal: controller.signal,
      finalStoryboardReasoningRepair: mode === "hosted",
      onScriptAccepted: (accepted) => {
        assert.equal(accepted.model, model);
        save("accepted-script.json", {
          schemaVersion: 1,
          fixture,
          fixtureSha256: fixture === "section" ? FIXTURE_HASH : undefined,
          model,
          provider: mode === "hosted" ? "vercel-ai-gateway" : "ollama",
          localModelDigest,
          promptVersion:
            fixture === "section" ? DOCUMENTARY_PROMPT_VERSION : PROMPT_VERSION,
          scriptPolicyVersion:
            fixture === "section"
              ? DOCUMENTARY_SCRIPT_POLICY_VERSION
              : undefined,
          accepted,
          editorialApproval: false,
        });
      },
      onAttemptRejected: (rejection: unknown) => {
        rejections.push(rejection);
        console.error(JSON.stringify({ event: "attempt.rejected", rejection }));
      },
    };
    console.log("Evidence directory: " + dir);
    let result: unknown;
    if (fixture === "recovered-visuals") {
      result = await benchmarkRecoveredDocumentaryVisuals(
        provider,
        source,
        recovered,
        {
          ...options,
          fixtureSha256: FIXTURE_HASH,
          retainedVisuals: retained,
          // Explicit fixture-only selection, not automatic production policy.
          visualTypes: [
            "diagram",
            "comparison",
            "whiteboard",
            "typography",
            "whiteboard",
            "diagram",
            "diagram",
            "typography",
          ],
          onVisualAccepted: (index, accepted) =>
            save(
              "visual-" + String(index + 1).padStart(2, "0") + ".json",
              accepted,
            ),
        },
      );
    } else if (fixture === "section") {
      result = await benchmarkNextDocumentarySection(provider, source, options);
    } else {
      const brief = CreativeBriefSchema.parse({
        schemaVersion: 1,
        topic:
          "How a browser sends a request to an API and receives a response",
        audience: "Beginner software engineers",
        tone: "educational",
        language: "en",
        targetDurationSec: 30,
        format: { width: 1920, height: 1080, fps: 30 },
        themeId: "minimal-ink",
      });
      const draft = await generateDraft(provider, brief, options);
      const proposal = await proposeScene(
        provider,
        {
          brief,
          storyboard: draft.storyboard,
          sceneId: draft.storyboard.scenes[0]!.id,
          instructions:
            "Make this scene concise and explain only its actual narration using accurate visual relationships.",
        },
        options,
      );
      result = { draft, proposal };
    }
    if (mode === "local") {
      const installed = (await provider.listModels(controller.signal)).find(
        (entry) => entry.name === model,
      );
      assert.equal(installed?.digest, localModelDigest);
    }
    controller.signal.throwIfAborted();
    save("result.json", result);
    save("report.json", {
      passed: true,
      finalStoryboardReasoningRepair:
        mode === "hosted" && fixture !== "recovered-visuals",
      mode,
      model,
      fixture,
      fixtureSha256: fixture !== "short" ? FIXTURE_HASH : undefined,
      recoveredEvidenceSha256:
        fixture === "recovered-visuals" ? RECOVERY_HASH : undefined,
      recoveredScriptSha256:
        fixture === "recovered-visuals" ? SCRIPT_HASH : undefined,
      retainedVisualSha256:
        fixture === "recovered-visuals" ? VISUAL_HASH : undefined,
      retainedVisualEvidenceSha256:
        fixture === "recovered-visuals" ? VISUAL_RECOVERY_HASH : undefined,
      retainedPrefixSha256: prefixHash,
      retainedSceneCount: retained.length,
      minimumRequestSpacingMs: prefixHash === undefined ? undefined : 15000,
      elapsedMs: Math.round(performance.now() - started),
      localModelDigest,
      rejections,
      usage:
        provider instanceof GatewayProvider ? provider.summary() : undefined,
      persisted: false,
      editorialApproval: false,
    });
    console.log("FP-061 BOUNDED GENERATION BENCHMARK PASSED");
  } catch (error) {
    const failure =
      error instanceof AiError || error instanceof DraftGenerationError
        ? { code: error.code, detail: error.message.slice(0, 500) }
        : { code: "BENCHMARK_FAILED" };
    save("report.json", {
      passed: false,
      finalStoryboardReasoningRepair:
        mode === "hosted" && fixture !== "recovered-visuals",
      mode,
      model,
      fixture,
      fixtureSha256: fixture !== "short" ? FIXTURE_HASH : undefined,
      recoveredEvidenceSha256:
        fixture === "recovered-visuals" ? RECOVERY_HASH : undefined,
      recoveredScriptSha256:
        fixture === "recovered-visuals" ? SCRIPT_HASH : undefined,
      retainedVisualSha256:
        fixture === "recovered-visuals" ? VISUAL_HASH : undefined,
      retainedVisualEvidenceSha256:
        fixture === "recovered-visuals" ? VISUAL_RECOVERY_HASH : undefined,
      retainedPrefixSha256: prefixHash,
      retainedSceneCount: retained.length,
      minimumRequestSpacingMs: prefixHash === undefined ? undefined : 15000,
      failure,
      localModelDigest,
      elapsedMs: Math.round(performance.now() - started),
      rejections,
      usage:
        provider instanceof GatewayProvider ? provider.summary() : undefined,
      persisted: false,
      editorialApproval: false,
    });
    console.error(JSON.stringify(failure));
    console.error("Evidence directory: " + dir);
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
    closeSync(journal);
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof AiError
      ? error.code + ": " + error.message
      : "Benchmark setup failed.",
  );
  process.exitCode = 1;
});
