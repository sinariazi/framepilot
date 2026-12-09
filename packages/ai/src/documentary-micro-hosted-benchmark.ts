import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { benchmarkMicroDocumentarySection } from "./documentary.ts";
import { openMicroCheckpointStore } from "./documentary-micro-store.ts";
import { DOCUMENTARY_MICRO_POLICY_VERSION } from "./documentary-micro.ts";
import {
  GatewayProvider,
  RETIRED_QWEN4_MODEL,
  type GatewayUsageEvent,
} from "./gateway.ts";
import { loadGatewayApiKey } from "./gateway-credentials.ts";
import { AiError } from "./types.ts";

const FIXTURE = "fp059-hosted-section-corrected-20261207";
const FIXTURE_HASH =
  "b99beacb7197afd05b74f1b3451dfcab22caab24795f58c1ffbf7ccd90c5c4a2";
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

const FLAG = "--authorize-one-hosted-micro-section-usd-0.12";
const RUN = "fp059-micro-hosted-section-20261207";
const BUDGET = 120_000_000;
const RATES = {
  inputNanoUsd: 60,
  outputNanoUsd: 480,
  verifiedDate: "2026-12-07",
};
const IDENTITY = {
  provider: "vercel-ai-gateway",
  model: RETIRED_QWEN4_MODEL,
  upstream: "alibaba",
  modelRevision: "unpinned-upstream",
} as const;

async function main() {
  assert.deepEqual(
    process.argv.slice(2),
    [FLAG],
    "Explicit spend authorization required.",
  );
  const workspace = findWorkspaceRoot();
  const tmp = realpathSync(resolve(workspace, "tmp"));
  const source = fixture(tmp);
  const apiKey = loadGatewayApiKey(workspace);
  // An existing directory is an intent, including interrupted attempts.
  // Never reuse a budget or silently submit a second run.
  const dir = join(tmp, RUN);
  mkdirSync(dir, { mode: 0o700 });
  const parent = openSync(tmp, "r");
  try {
    fsyncSync(parent);
  } finally {
    closeSync(parent);
  }
  console.log("Evidence directory: " + dir);
  durableSave(join(dir, "binding.json"), {
    policy: DOCUMENTARY_MICRO_POLICY_VERSION,
    runId: basename(dir),
    fixtureSha256: FIXTURE_HASH,
    identity: IDENTITY,
    rates: RATES,
    budgetNanoUsd: BUDGET,
    authorized: true,
    purpose: "detached-third-section-only",
    planningGuidance: "role-guided-v1",
    headingRepair: "objective-derived-v1",
    maxStages: 24,
    maxAttemptsPerStage: 2,
    noProductionPersistence: true,
  });
  const journal = openSync(join(dir, "usage.jsonl"), "wx", 0o600);
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  const store = openMicroCheckpointStore(dir);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  const events: GatewayUsageEvent[] = [];
  const rejections: unknown[] = [];
  const started = performance.now();
  let passed = false;
  let provider: GatewayProvider | undefined;
  let failure: string | null = null;
  let previousCall: number | undefined;
  try {
    provider = new GatewayProvider({
      authorized: true,
      apiKey,
      model: RETIRED_QWEN4_MODEL,
      rates: RATES,
      budgetNanoUsd: BUDGET,
      timeoutMs: 120_000,
      recordUsage(event) {
        writeFileSync(journal, JSON.stringify(event) + "\n");
        fsyncSync(journal);
        events.push(event);
      },
      fetchImpl: async (url, init) => {
        if (previousCall !== undefined)
          await sleep(
            Math.max(0, 15_000 - (performance.now() - previousCall)),
            undefined,
            { signal: init?.signal ?? undefined },
          );
        controller.signal.throwIfAborted();
        init?.signal?.throwIfAborted();
        try {
          return await fetch(url, init);
        } finally {
          previousCall = performance.now();
        }
      },
    });
    const result = await benchmarkMicroDocumentarySection(
      provider,
      source,
      IDENTITY,
      basename(dir),
      {
        signal: controller.signal,
        guidedPlanning: true,
        repairHeadingCollisions: true,
        onCheckpoint: async (checkpoint) => {
          await store.save(checkpoint);
          console.log(
            JSON.stringify({
              event: "checkpoint",
              objectives: checkpoint.plan.length,
              narrations: checkpoint.scenes.length,
              visuals: checkpoint.scenes.filter((scene) => scene.visual).length,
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
    assert.equal(result.section, 3);
    assert.equal(result.checkpoint.plan.length, 8);
    assert.equal(result.checkpoint.scenes.length, 8);
    assert(result.checkpoint.scenes.every((scene) => scene.visual));
    assert.equal(result.storyboard.scenes.length, 8);
    const summary = provider.summary();
    assert.equal(summary.unknownRequests, 0);
    assert.equal(summary.blocked, false);
    assert.equal(
      events.filter((event) => event.event === "reserved").length,
      summary.requests,
    );
    assert.equal(
      events.filter((event) => event.event === "settled").length,
      summary.requests,
    );
    durableSave(join(dir, "result.json"), result);
    passed = true;
  } catch (error) {
    failure = error instanceof AiError ? error.code : "BENCHMARK_FAILED";
    console.error(failure);
    process.exitCode = 1;
  } finally {
    try {
      const checkpoint = store.load();
      const usage = provider?.summary();
      const reservedRequests = events.filter(
        (event) => event.event === "reserved",
      ).length;
      const settledRequests = events.filter(
        (event) => event.event === "settled",
      ).length;
      const unknownRequests = events.filter(
        (event) => event.event === "unknown",
      ).length;
      const report = {
        passed,
        failure,
        policy: DOCUMENTARY_MICRO_POLICY_VERSION,
        identity: IDENTITY,
        fixtureSha256: FIXTURE_HASH,
        elapsedMs: Math.round(performance.now() - started),
        retainedObjectives: checkpoint?.plan.length ?? 0,
        retainedNarrations: checkpoint?.scenes.length ?? 0,
        retainedVisuals:
          checkpoint?.scenes.filter((scene) => scene.visual).length ?? 0,
        reservedRequests,
        settledRequests,
        unknownRequests,
        unresolvedRequests:
          reservedRequests - settledRequests - unknownRequests,
        usage: usage ?? null,
        rejections,
        persistedToProduction: false,
        editorialApproval: false,
        providerInvoiceVerified: false,
      };
      durableSave(join(dir, "report.json"), report);
      console.log(JSON.stringify(report, null, 2));
      console.log("Evidence directory: " + dir);
      console.log("Result: " + (passed ? "PASSED" : "INCOMPLETE"));
    } finally {
      process.removeListener("SIGINT", cancel);
      process.removeListener("SIGTERM", cancel);
      try {
        store.close();
      } finally {
        closeSync(journal);
      }
    }
  }
}

main().catch(() => {
  console.error(
    "Hosted micro benchmark setup or persistence failed; do not resubmit.",
  );
  process.exitCode = 1;
});
