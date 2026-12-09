import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  lstatSync,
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
import { reconcileMicroUsage } from "./documentary-micro-usage.ts";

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

const FLAG = "--authorize-final-scene-within-original-usd-0.12";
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
  const dir = join(tmp, RUN);
  const info = lstatSync(dir);
  assert(
    info.isDirectory() && !(info.mode & 0o077) && realpathSync(dir) === dir,
  );
  const read = (name: string) => {
    const file = join(dir, name);
    const stat = lstatSync(file);
    assert(
      stat.isFile() && !(stat.mode & 0o077) && stat.size <= 2 * 1024 * 1024,
    );
    return readFileSync(file, "utf8");
  };
  const binding = JSON.parse(read("binding.json"));
  const priorReport = JSON.parse(read("report.json"));
  const priorJournal = read("usage.jsonl");
  assert.deepEqual(binding.identity, IDENTITY);
  assert.deepEqual(binding.rates, RATES);
  assert.equal(binding.policy, DOCUMENTARY_MICRO_POLICY_VERSION);
  assert.equal(binding.fixtureSha256, FIXTURE_HASH);
  assert.equal(binding.runId, basename(dir));
  assert.equal(binding.budgetNanoUsd, BUDGET);
  assert.equal(binding.authorized, true);
  assert.equal(priorReport.passed, false);
  assert.equal(priorReport.failure, "SCHEMA_INVALID");
  assert.deepEqual(priorReport.identity, IDENTITY);
  assert.equal(priorReport.retainedObjectives, 8);
  assert.equal(priorReport.retainedNarrations, 0);
  assert.equal(priorReport.retainedVisuals, 0);
  assert.equal(priorReport.unknownRequests, 0);
  assert.equal(priorReport.unresolvedRequests, 0);
  assert.equal(priorReport.usage.blocked, false);
  assert.deepEqual(priorReport.usage.rates, RATES);
  assert.equal(priorReport.usage.budgetNanoUsd, BUDGET);
  const prior = reconcileMicroUsage(priorJournal, RATES, BUDGET);
  assert.equal(prior.requests, 11);
  assert.equal(prior.reservedNanoUsd, 23_224_320);
  assert.equal(prior.estimatedNanoUsd, 602_820);
  assert.equal(priorReport.reservedRequests, prior.requests);
  assert.equal(priorReport.settledRequests, prior.requests);
  assert.equal(priorReport.usage.requests, prior.requests);
  assert.equal(priorReport.usage.reservedNanoUsd, prior.reservedNanoUsd);
  assert.equal(
    priorReport.usage.estimatedReportedUsageNanoUsd,
    prior.estimatedNanoUsd,
  );
  const previousBinding = JSON.parse(read("resume-binding.json"));
  const previousReport = JSON.parse(read("resume-report.json"));
  const previousJournal = read("resume-usage.jsonl");
  assert.deepEqual(previousBinding.identity, IDENTITY);
  assert.deepEqual(previousBinding.rates, RATES);
  assert.equal(previousBinding.policy, DOCUMENTARY_MICRO_POLICY_VERSION);
  assert.equal(previousBinding.pacingPolicy, "adaptive-section-v1");
  assert.equal(previousBinding.runId, basename(dir));
  assert.equal(previousBinding.originalBudgetNanoUsd, BUDGET);
  assert.equal(previousBinding.priorReservedNanoUsd, prior.reservedNanoUsd);
  assert.equal(
    previousBinding.remainingBudgetNanoUsd,
    BUDGET - prior.reservedNanoUsd,
  );
  assert.equal(
    previousBinding.originalJournalSha256,
    hash(Buffer.from(priorJournal)),
  );
  assert.equal(previousBinding.authorized, true);
  assert.equal(previousReport.passed, false);
  assert.equal(previousReport.failure, "SCHEMA_INVALID");
  assert.deepEqual(previousReport.identity, IDENTITY);
  assert.equal(previousReport.retainedObjectives, 8);
  assert.equal(previousReport.retainedNarrations, 0);
  assert.equal(previousReport.retainedVisuals, 0);
  assert.equal(previousReport.unknownRequests, 0);
  assert.equal(previousReport.unresolvedRequests, 0);
  assert.equal(previousReport.usage.blocked, false);
  assert.deepEqual(previousReport.usage.rates, RATES);
  assert.equal(
    previousReport.usage.budgetNanoUsd,
    BUDGET - prior.reservedNanoUsd,
  );
  const second = reconcileMicroUsage(
    previousJournal,
    RATES,
    BUDGET - prior.reservedNanoUsd,
  );
  assert.equal(second.requests, 2);
  assert.equal(second.reservedNanoUsd, 4_423_680);
  assert.equal(second.estimatedNanoUsd, 131_520);
  assert.equal(previousReport.reservedRequests, second.requests);
  assert.equal(previousReport.settledRequests, second.requests);
  assert.equal(previousReport.usage.requests, second.requests);
  assert.equal(previousReport.usage.reservedNanoUsd, second.reservedNanoUsd);
  assert.equal(
    previousReport.usage.estimatedReportedUsageNanoUsd,
    second.estimatedNanoUsd,
  );
  const firstTwoReserved = prior.reservedNanoUsd + second.reservedNanoUsd;
  const firstTwoEstimated = prior.estimatedNanoUsd + second.estimatedNanoUsd;
  assert.equal(previousReport.cumulativeReservedNanoUsd, firstTwoReserved);
  assert.equal(previousReport.cumulativeEstimatedNanoUsd, firstTwoEstimated);
  assert.equal(firstTwoReserved, 27_648_000);
  assert.equal(firstTwoEstimated, 734_340);
  const editBinding = JSON.parse(read("edit-resume-binding.json"));
  const editReport = JSON.parse(read("edit-resume-report.json"));
  const editJournal = read("edit-resume-usage.jsonl");
  assert.deepEqual(editBinding.identity, IDENTITY);
  assert.deepEqual(editBinding.rates, RATES);
  assert.equal(editBinding.policy, DOCUMENTARY_MICRO_POLICY_VERSION);
  assert.equal(editBinding.pacingPolicy, "adaptive-section-v1");
  assert.equal(editBinding.narrationRepair, "draft-aware-v1");
  assert.equal(editBinding.runId, basename(dir));
  assert.equal(editBinding.originalBudgetNanoUsd, BUDGET);
  assert.equal(editBinding.priorReservedNanoUsd, firstTwoReserved);
  assert.equal(editBinding.priorEstimatedNanoUsd, firstTwoEstimated);
  assert.equal(editBinding.priorSettledRequests, 13);
  assert.equal(editBinding.remainingBudgetNanoUsd, BUDGET - firstTwoReserved);
  assert.equal(
    editBinding.originalJournalSha256,
    hash(Buffer.from(priorJournal)),
  );
  assert.equal(
    editBinding.previousJournalSha256,
    hash(Buffer.from(previousJournal)),
  );
  assert.equal(editBinding.authorized, true);
  assert.equal(editReport.passed, false);
  assert.equal(editReport.failure, "SCHEMA_INVALID");
  assert.deepEqual(editReport.identity, IDENTITY);
  assert.equal(editReport.retainedObjectives, 8);
  assert.equal(editReport.retainedNarrations, 1);
  assert.equal(editReport.retainedVisuals, 0);
  assert.equal(editReport.unknownRequests, 0);
  assert.equal(editReport.unresolvedRequests, 0);
  assert.equal(editReport.usage.blocked, false);
  assert.deepEqual(editReport.usage.rates, RATES);
  assert.equal(editReport.usage.budgetNanoUsd, BUDGET - firstTwoReserved);
  const third = reconcileMicroUsage(
    editJournal,
    RATES,
    BUDGET - firstTwoReserved,
  );
  assert.equal(third.requests, 3);
  assert.equal(third.reservedNanoUsd, 6_635_520);
  assert.equal(third.estimatedNanoUsd, 166_980);
  assert.equal(editReport.reservedRequests, third.requests);
  assert.equal(editReport.settledRequests, third.requests);
  assert.equal(editReport.usage.requests, third.requests);
  assert.equal(editReport.usage.reservedNanoUsd, third.reservedNanoUsd);
  assert.equal(
    editReport.usage.estimatedReportedUsageNanoUsd,
    third.estimatedNanoUsd,
  );
  const firstThreeReserved = firstTwoReserved + third.reservedNanoUsd;
  const firstThreeEstimated = firstTwoEstimated + third.estimatedNanoUsd;
  const firstThreeRequests = prior.requests + second.requests + third.requests;
  assert.equal(editReport.cumulativeReservedNanoUsd, firstThreeReserved);
  assert.equal(editReport.cumulativeEstimatedNanoUsd, firstThreeEstimated);
  assert.equal(firstThreeReserved, 34_283_520);
  assert.equal(firstThreeEstimated, 901_320);
  assert.equal(firstThreeRequests, 16);
  const visualBinding = JSON.parse(read("visual-resume-binding.json"));
  const visualReport = JSON.parse(read("visual-resume-report.json"));
  const visualJournal = read("visual-resume-usage.jsonl");
  assert.deepEqual(visualBinding.identity, IDENTITY);
  assert.deepEqual(visualBinding.rates, RATES);
  assert.equal(visualBinding.policy, DOCUMENTARY_MICRO_POLICY_VERSION);
  assert.equal(visualBinding.pacingPolicy, "adaptive-section-v1");
  assert.equal(visualBinding.visualContract, "explicit-shape-v1");
  assert.equal(visualBinding.narrationRepair, "draft-aware-v1");
  assert.equal(visualBinding.runId, basename(dir));
  assert.equal(visualBinding.originalBudgetNanoUsd, BUDGET);
  assert.equal(visualBinding.priorReservedNanoUsd, firstThreeReserved);
  assert.equal(visualBinding.priorEstimatedNanoUsd, firstThreeEstimated);
  assert.equal(visualBinding.priorSettledRequests, firstThreeRequests);
  assert.equal(
    visualBinding.remainingBudgetNanoUsd,
    BUDGET - firstThreeReserved,
  );
  assert.equal(
    visualBinding.originalJournalSha256,
    hash(Buffer.from(priorJournal)),
  );
  assert.equal(
    visualBinding.previousJournalSha256,
    hash(Buffer.from(previousJournal)),
  );
  assert.equal(visualBinding.editJournalSha256, hash(Buffer.from(editJournal)));
  assert.equal(visualBinding.authorized, true);
  assert.equal(visualReport.passed, false);
  assert.equal(visualReport.failure, "SCHEMA_INVALID");
  assert.deepEqual(visualReport.identity, IDENTITY);
  assert.equal(visualReport.retainedObjectives, 8);
  assert.equal(visualReport.retainedNarrations, 7);
  assert.equal(visualReport.retainedVisuals, 7);
  assert.equal(visualReport.unknownRequests, 0);
  assert.equal(visualReport.unresolvedRequests, 0);
  assert.equal(visualReport.usage.blocked, false);
  assert.deepEqual(visualReport.usage.rates, RATES);
  assert.equal(visualReport.usage.budgetNanoUsd, BUDGET - firstThreeReserved);
  const fourth = reconcileMicroUsage(
    visualJournal,
    RATES,
    BUDGET - firstThreeReserved,
  );
  assert.equal(fourth.requests, 16);
  assert.equal(fourth.reservedNanoUsd, 35_389_440);
  assert.equal(fourth.estimatedNanoUsd, 792_240);
  assert.equal(visualReport.reservedRequests, fourth.requests);
  assert.equal(visualReport.settledRequests, fourth.requests);
  assert.equal(visualReport.usage.requests, fourth.requests);
  assert.equal(visualReport.usage.reservedNanoUsd, fourth.reservedNanoUsd);
  assert.equal(
    visualReport.usage.estimatedReportedUsageNanoUsd,
    fourth.estimatedNanoUsd,
  );
  const priorReserved = firstThreeReserved + fourth.reservedNanoUsd;
  const priorEstimated = firstThreeEstimated + fourth.estimatedNanoUsd;
  const priorRequests = firstThreeRequests + fourth.requests;
  assert.equal(visualReport.cumulativeReservedNanoUsd, priorReserved);
  assert.equal(visualReport.cumulativeEstimatedNanoUsd, priorEstimated);
  assert.equal(priorReserved, 69_672_960);
  assert.equal(priorEstimated, 1_693_560);
  assert.equal(priorRequests, 32);
  const remaining = BUDGET - priorReserved;
  // Exclusive continuation intent; no original files overwritten, no second
  // continuation after interruption, even if no requests were sent.
  durableSave(join(dir, "final-resume-binding.json"), {
    policy: DOCUMENTARY_MICRO_POLICY_VERSION,
    pacingPolicy: "adaptive-section-v1",
    runId: basename(dir),
    identity: IDENTITY,
    rates: RATES,
    originalBudgetNanoUsd: BUDGET,
    priorReservedNanoUsd: priorReserved,
    priorEstimatedNanoUsd: priorEstimated,
    priorSettledRequests: priorRequests,
    remainingBudgetNanoUsd: remaining,
    narrationRepair: "draft-aware-v1",
    visualContract: "explicit-shape-v1",
    narrationTarget: "interior-v1",
    visualJournalSha256: hash(Buffer.from(visualJournal)),
    editJournalSha256: hash(Buffer.from(editJournal)),
    previousJournalSha256: hash(Buffer.from(previousJournal)),
    originalJournalSha256: hash(Buffer.from(priorJournal)),
    authorized: true,
  });
  const journal = openSync(join(dir, "final-resume-usage.jsonl"), "wx", 0o600);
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
    const retained = store.load();
    assert(
      retained &&
        retained.plan.length === 8 &&
        retained.scenes.length === 7 &&
        retained.scenes.every(
          (scene) =>
            scene.narration.pacingPolicy === "adaptive-section-v1" &&
            scene.visual,
        ),
    );
    assert.deepEqual(retained.input.identity, IDENTITY);
    assert.equal(retained.input.runId, basename(dir));
    console.log("Evidence directory: " + dir);
    console.log("Remaining reservation budget: " + remaining / 1e9);
    provider = new GatewayProvider({
      authorized: true,
      apiKey,
      model: RETIRED_QWEN4_MODEL,
      rates: RATES,
      budgetNanoUsd: remaining,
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
        resume: retained,
        adaptiveNarration: true,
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
    const reconciled = reconcileMicroUsage(
      read("final-resume-usage.jsonl"),
      RATES,
      remaining,
    );
    assert.equal(reconciled.requests, summary.requests);
    assert.equal(reconciled.reservedNanoUsd, summary.reservedNanoUsd);
    assert.equal(
      reconciled.estimatedNanoUsd,
      summary.estimatedReportedUsageNanoUsd,
    );
    assert(priorReserved + reconciled.reservedNanoUsd <= BUDGET);
    assert(summary.requests >= 2 && summary.requests <= 4);
    durableSave(join(dir, "final-resume-result.json"), result);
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
        pacingPolicy: "adaptive-section-v1",
        originalBudgetNanoUsd: BUDGET,
        narrationRepair: "draft-aware-v1",
        priorReservedNanoUsd: priorReserved,
        priorEstimatedNanoUsd: priorEstimated,
        priorSettledRequests: priorRequests,
        visualContract: "explicit-shape-v1",
        narrationTarget: "interior-v1",
        cumulativeReservedNanoUsd:
          priorReserved + (usage?.reservedNanoUsd ?? 0),
        cumulativeEstimatedNanoUsd:
          priorEstimated + (usage?.estimatedReportedUsageNanoUsd ?? 0),
        rejections,
        persistedToProduction: false,
        editorialApproval: false,
        providerInvoiceVerified: false,
      };
      durableSave(join(dir, "final-resume-report.json"), report);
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
