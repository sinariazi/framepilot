import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { benchmarkMicroDocumentarySection } from "./documentary.ts";
import { openMicroCheckpointStore } from "./documentary-micro-store.ts";
import { DOCUMENTARY_MICRO_POLICY_VERSION } from "./documentary-micro.ts";
import { createAiProvider } from "./provider-selection.ts";
import { AiError, type AiProvider } from "./types.ts";

const FIXTURE = "fp059-hosted-section-corrected-20261207";
const FIXTURE_HASH =
  "b99beacb7197afd05b74f1b3451dfcab22caab24795f58c1ffbf7ccd90c5c4a2";
const MODEL = "qwen3:4b";
const MODEL_DIGEST =
  "359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7";
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

function fixture(tmp: string) {
  const dir = join(tmp, FIXTURE);
  assert.equal(realpathSync(dir), dir);
  const manifest = readFileSync(join(dir, "SHA256SUMS"));
  assert.equal(hash(manifest), FIXTURE_HASH, "Fixture manifest differs.");
  const members = new Set<string>();
  for (const line of manifest.toString("utf8").trim().split("\n")) {
    const match = /^([a-f0-9]{64})  ([a-zA-Z0-9._-]+)$/.exec(line);
    assert(match, "Unexpected manifest entry.");
    const [, digest, name] = match;
    assert(name && name !== "." && name !== ".." && !members.has(name));
    const path = join(dir, name);
    assert.equal(realpathSync(path), path);
    assert.equal(hash(readFileSync(path)), digest);
    members.add(name);
  }
  assert.equal(members.size, 14);
  assert(members.has("terminal-generation.json"));
  const value = JSON.parse(
    readFileSync(join(dir, "terminal-generation.json"), "utf8"),
  );
  assert.equal(value.kind, "documentary-checkpoint");
  assert.equal(value.data.sections.length, 2);
  return value.data as unknown;
}

function durableSave(path: string, value: unknown) {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  const dir = openSync(dirname(path), "r");
  try {
    fsyncSync(dir);
  } finally {
    closeSync(dir);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const start = args.length === 1 && args[0] === "--start-local";
  const resume = args.length === 2 && args[0] === "--resume-local";
  assert(start || resume, "Use --start-local or --resume-local DIRECTORY.");
  const root = findWorkspaceRoot();
  const config = loadRuntimeConfig();
  assert(
    config.ollamaScope === "loopback" && !config.ollamaAccess.allowRemote,
    "Local benchmark requires loopback Ollama.",
  );
  assert.equal(config.ollamaModel, MODEL);
  mkdirSync(resolve(root, "tmp"), { recursive: true });
  const tmp = realpathSync(resolve(root, "tmp"));
  const source = fixture(tmp);
  const dir = start
    ? mkdtempSync(join(tmp, "fp059-micro-local-"))
    : resolve(args[1]!);
  assert(
    dirname(dir) === tmp &&
      /^fp059-micro-local-[a-zA-Z0-9_-]+$/.test(basename(dir)) &&
      realpathSync(dir) === dir,
    "Unexpected benchmark directory.",
  );
  const info = lstatSync(dir);
  assert(
    info.isDirectory() && !(info.mode & 0o077),
    "Benchmark directory is not private.",
  );
  const store = openMicroCheckpointStore(dir);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  const invocation = randomUUID();
  const started = performance.now();
  const rejections: unknown[] = [];
  let generationRequests = 0;
  let completed = false;
  try {
    const binding = {
      fixtureSha256: FIXTURE_HASH,
      policy: DOCUMENTARY_MICRO_POLICY_VERSION,
      runId: basename(dir),
      identity: {
        provider: "ollama" as const,
        model: MODEL,
        digest: MODEL_DIGEST,
      },
    };
    if (start) {
      assert(!store.load(), "Fresh benchmark already has checkpoints.");
      durableSave(join(dir, "binding.json"), binding);
    } else {
      const file = join(dir, "binding.json");
      assert.equal(realpathSync(file), file);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), binding);
      assert(
        store.load(),
        "No accepted checkpoint; inspect failure before starting again.",
      );
    }
    const underlying = createAiProvider({ provider: "ollama", config });
    const provider: AiProvider = {
      listModels: (signal) => underlying.listModels(signal),
      unload: (model, signal) => underlying.unload(model, signal),
      generate: (request) => {
        generationRequests++;
        return underlying.generate(request);
      },
    };
    console.log("Evidence directory: " + dir);
    const saved = store.load();
    const result = await benchmarkMicroDocumentarySection(
      provider,
      source,
      binding.identity,
      binding.runId,
      {
        signal: controller.signal,
        resume: saved,
        repairHeadingCollisions: true,
        guidedPlanning: true,
        onCheckpoint: async (checkpoint) => {
          await store.save(checkpoint);
          console.log(
            JSON.stringify({
              event: "checkpoint",
              narrations: checkpoint.scenes.length,
              visuals: checkpoint.scenes.filter((scene) => scene.visual).length,
              planned: checkpoint.plan.length,
              derivedHeadings: checkpoint.plan.filter(
                (item) => item.headingSource === "objective-derived",
              ).length,
              guidedObjectives: checkpoint.plan.filter(
                (item) => item.planningSource === "role-guided-v1",
              ).length,
              totalScenes: checkpoint.input.sceneCount,
            }),
          );
        },
        onRejected: (event) => {
          rejections.push(event);
          console.error(JSON.stringify({ event: "micro.rejected", ...event }));
        },
      },
    );
    durableSave(join(dir, "result-" + invocation + ".json"), result);
    completed = true;
  } catch (error) {
    // No arbitrary provider output or private narration in terminal diagnostics.
    console.error(error instanceof AiError ? error.code : "BENCHMARK_FAILED");
    process.exitCode = 1;
  } finally {
    try {
      durableSave(join(dir, "report-" + invocation + ".json"), {
        passed: completed,
        provider: "ollama",
        model: MODEL,
        modelDigest: MODEL_DIGEST,
        fixtureSha256: FIXTURE_HASH,
        elapsedMs: Math.round(performance.now() - started),
        generationRequests,
        rejections,
        policy: DOCUMENTARY_MICRO_POLICY_VERSION,
        headingRepair: "objective-derived-v1",
        planningGuidance: "role-guided-v1",
        guidedObjectives:
          store
            .load()
            ?.plan.filter((item) => item.planningSource === "role-guided-v1")
            .length ?? 0,
        derivedHeadings:
          store
            .load()
            ?.plan.filter((item) => item.headingSource === "objective-derived")
            .length ?? 0,
        retainedObjectives: store.load()?.plan.length ?? 0,
        retainedNarrations: store.load()?.scenes.length ?? 0,
        retainedVisuals:
          store.load()?.scenes.filter((scene) => scene.visual).length ?? 0,
        persistedToProduction: false,
        editorialApproval: false,
        realHostedRequests: 0,
      });
      console.log("Evidence directory: " + dir);
      console.log("Generation requests: " + generationRequests);
      console.log("Result: " + (completed ? "PASSED" : "INCOMPLETE"));
    } finally {
      process.removeListener("SIGINT", cancel);
      process.removeListener("SIGTERM", cancel);
      store.close();
    }
  }
}

main().catch(() => {
  console.error("Micro benchmark setup or persistence failed.");
  process.exitCode = 1;
});
