import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { DocumentaryCheckpointSchema } from "./documentary.ts";
import {
  compileCompletedMicroSection,
  MicroSectionCheckpointSchema,
  type MicroSectionCheckpoint,
} from "./documentary-micro-section.ts";
import {
  requireExtension,
  requirePrivateDirectory,
  sequence,
} from "./documentary-micro-store.ts";
import { DOCUMENTARY_MICRO_POLICY_VERSION } from "./documentary-micro.ts";
import { reconcileMicroUsage } from "./documentary-micro-usage.ts";
import { GATEWAY_MODEL } from "./gateway.ts";

const runId = "fp059-micro-hosted-section-20261207";
const fixtureSha256 =
  "b99beacb7197afd05b74f1b3451dfcab22caab24795f58c1ffbf7ccd90c5c4a2";
const originalCapNanoUsd = 120_000_000;
const rates = {
  inputNanoUsd: 60,
  outputNanoUsd: 480,
  verifiedDate: "2026-12-07",
};
const identity = {
  provider: "vercel-ai-gateway",
  model: GATEWAY_MODEL,
  upstream: "alibaba",
  modelRevision: "unpinned-upstream",
};

function hash(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function read(directory: string, name: string) {
  const path = join(directory, name);
  const info = lstatSync(path);
  assert(info.isFile() && !(info.mode & 0o077) && info.size <= 2 * 1024 * 1024);
  assert.equal(realpathSync(path), path);
  return readFileSync(path);
}

function readJson(directory: string, name: string) {
  return JSON.parse(read(directory, name).toString("utf8"));
}

function verifyFixture(tmp: string) {
  const directory = requirePrivateDirectory(
    join(tmp, "fp059-hosted-section-corrected-20261207"),
  );
  const manifest = read(directory, "SHA256SUMS");
  assert.equal(hash(manifest), fixtureSha256);
  const members = new Set<string>();
  for (const line of manifest.toString("utf8").trimEnd().split("\n")) {
    const match = /^([a-f0-9]{64})  ([a-zA-Z0-9._-]+)$/.exec(line);
    assert(match?.[1] && match[2]);
    const [, digest, name] = match;
    assert(name && name !== "." && name !== ".." && !members.has(name));
    assert.equal(hash(read(directory, name)), digest);
    members.add(name);
  }
  assert.equal(members.size, 14);
  assert(members.has("terminal-generation.json"));
  const terminal = readJson(directory, "terminal-generation.json");
  assert.equal(terminal.kind, "documentary-checkpoint");
  const checkpoint = DocumentaryCheckpointSchema.parse(terminal.data);
  assert.equal(checkpoint.sections.length, 2);
}

const attempts = [
  { prefix: "", shaField: "originalJournalSha256", requests: 11 },
  { prefix: "resume-", shaField: "previousJournalSha256", requests: 2 },
  { prefix: "edit-resume-", shaField: "editJournalSha256", requests: 3 },
  { prefix: "visual-resume-", shaField: "visualJournalSha256", requests: 16 },
  { prefix: "final-resume-", requests: 2 },
] as const;

function verifyUsage(directory: string) {
  let requests = 0;
  let reservedNanoUsd = 0;
  let estimatedNanoUsd = 0;
  const hashes = new Map<string, string>();
  for (const attempt of attempts) {
    const binding = readJson(directory, attempt.prefix + "binding.json");
    const report = readJson(directory, attempt.prefix + "report.json");
    const raw = read(directory, attempt.prefix + "usage.jsonl");
    const remaining = originalCapNanoUsd - reservedNanoUsd;
    assert.deepEqual(binding.identity, identity);
    assert.deepEqual(binding.rates, rates);
    assert.equal(binding.policy, DOCUMENTARY_MICRO_POLICY_VERSION);
    assert.equal(binding.runId, runId);
    assert.equal(binding.authorized, true);
    if (attempt.prefix) {
      assert.equal(binding.originalBudgetNanoUsd, originalCapNanoUsd);
      assert.equal(binding.remainingBudgetNanoUsd, remaining);
      assert.equal(binding.priorReservedNanoUsd, reservedNanoUsd);
      for (const [field, digest] of hashes)
        assert.equal(binding[field], digest);
    } else {
      assert.equal(binding.fixtureSha256, fixtureSha256);
      assert.equal(binding.budgetNanoUsd, originalCapNanoUsd);
    }

    const usage = reconcileMicroUsage(raw.toString("utf8"), rates, remaining);
    assert.equal(usage.requests, attempt.requests);
    assert.equal(report.passed, attempt.prefix === "final-resume-");
    assert.equal(report.failure, report.passed ? null : "SCHEMA_INVALID");
    assert.equal(report.policy, DOCUMENTARY_MICRO_POLICY_VERSION);
    assert.deepEqual(report.identity, identity);
    assert.equal(report.fixtureSha256, fixtureSha256);
    assert.equal(report.reservedRequests, usage.requests);
    assert.equal(report.settledRequests, usage.requests);
    assert.equal(report.unknownRequests, 0);
    assert.equal(report.unresolvedRequests, 0);
    assert.equal(report.usage.blocked, false);
    assert.deepEqual(report.usage.rates, rates);
    assert.equal(report.usage.budgetNanoUsd, remaining);
    assert.equal(report.usage.requests, usage.requests);
    assert.equal(report.usage.reservedNanoUsd, usage.reservedNanoUsd);
    assert.equal(
      report.usage.estimatedReportedUsageNanoUsd,
      usage.estimatedNanoUsd,
    );
    assert.equal(report.persistedToProduction, false);
    assert.equal(report.editorialApproval, false);
    assert.equal(report.providerInvoiceVerified, false);
    requests += usage.requests;
    reservedNanoUsd += usage.reservedNanoUsd;
    estimatedNanoUsd += usage.estimatedNanoUsd;
    if (attempt.prefix) {
      assert.equal(report.cumulativeReservedNanoUsd, reservedNanoUsd);
      assert.equal(report.cumulativeEstimatedNanoUsd, estimatedNanoUsd);
    }
    if ("shaField" in attempt) hashes.set(attempt.shaField, hash(raw));
  }
  return { requests, reservedNanoUsd, estimatedNanoUsd };
}

function main() {
  assert.deepEqual(process.argv.slice(2), ["--inspect"]);
  const tmp = realpathSync(resolve(findWorkspaceRoot(), "tmp"));
  verifyFixture(tmp);
  const directory = requirePrivateDirectory(join(tmp, runId));
  const names = readdirSync(directory)
    .filter((name) => name.startsWith("checkpoint-"))
    .sort();
  assert.equal(names.length, 24);
  let checkpoint: MicroSectionCheckpoint | undefined;
  for (const [index, name] of names.entries()) {
    const stage = index + 1;
    assert.equal(
      name,
      "checkpoint-" + String(stage).padStart(3, "0") + ".json",
    );
    const next = MicroSectionCheckpointSchema.parse(readJson(directory, name));
    assert.equal(sequence(next), stage);
    assert.deepEqual(next.input.identity, identity);
    assert.equal(next.input.runId, runId);
    if (checkpoint) requireExtension(checkpoint, next);
    checkpoint = next;
  }
  const { script, storyboard } = compileCompletedMicroSection(checkpoint);
  const result = readJson(directory, "final-resume-result.json");
  assert.deepEqual(
    MicroSectionCheckpointSchema.parse(result.checkpoint),
    checkpoint,
  );
  assert.deepEqual(result.script, JSON.parse(JSON.stringify(script)));
  assert.deepEqual(result.storyboard, JSON.parse(JSON.stringify(storyboard)));
  assert.equal(result.persisted, false);
  assert.equal(result.editorialApproval, false);
  const usage = verifyUsage(directory);
  assert.deepEqual(usage, {
    requests: 34,
    reservedNanoUsd: 74_096_640,
    estimatedNanoUsd: 1_767_480,
  });
  console.log(
    JSON.stringify({
      runId,
      model: identity.model,
      stages: names.length,
      ...usage,
      newHostedRequests: 0,
    }),
  );
}

main();
