import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  compileCompletedMicroSection,
  RETIRED_QWEN4_MODEL,
  modularEpisodeInput,
  modularPlanDigest,
  reconcileTimeoutUsage,
  validateModularDocumentaryPlan,
  validateModularEpisodeTransition,
} from "@framepilot/ai";
import {
  IdSchema,
  JobInputSchema,
  MODULAR_DOCUMENTARY_ENGINE,
} from "@framepilot/schemas";
import { artifactHash } from "@framepilot/storage";

export interface AcceptedRecord {
  episode_index: number;
  stage: number;
  sha256: string;
  payload: unknown;
}
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const same = (left: unknown, right: unknown) =>
  assert.deepEqual(
    JSON.parse(JSON.stringify(left)),
    JSON.parse(JSON.stringify(right)),
  );

async function privateDirectory(path: string) {
  assert.equal(await realpath(path), path);
  const info = await lstat(path);
  assert(
    info.isDirectory() && !(info.mode & 0o077),
    "Expected private recovery directory.",
  );
}
function exactNames(actual: string[], expected: string[]) {
  assert.deepEqual(
    [...actual].sort(),
    [...expected].sort(),
    "Unexpected recovery artifacts or missing evidence.",
  );
}

// Read-only assessment of the narrow failure class proved by the real run:
// one fresh unsealed session ending in a recorded TIMEOUT, with every accepted
// checkpoint also present in the terminal job's immutable DB records.
// This is neither a recovery authorization nor a database publication path.
export async function assessInterruptedModularGeneration(
  directory: string,
  jobIdInput: string,
  jobInput: unknown,
  records: readonly AcceptedRecord[],
) {
  const jobId = IdSchema.parse(jobIdInput);
  const input = JobInputSchema.parse(jobInput);
  assert(input.kind === "generate-storyboard");
  const selection = input.generationSelection;
  assert(
    selection?.provider === "vercel-ai-gateway" &&
      selection.documentaryEngine === MODULAR_DOCUMENTARY_ENGINE &&
      selection.authorized === true &&
      !selection.recoverSettledAttempts,
  );
  assert.equal(selection.model, RETIRED_QWEN4_MODEL);
  const root = resolve(directory);
  await privateDirectory(root);
  const inventory: Record<string, string> = {};
  async function bytes(name: string) {
    const path = join(root, name);
    assert.equal(await realpath(path), path);
    const info = await lstat(path);
    assert(
      info.isFile() &&
        info.nlink === 1 &&
        !(info.mode & 0o077) &&
        info.size > 0 &&
        info.size <= 2 * 1024 * 1024,
      "Unsafe recovery file.",
    );
    const value = await readFile(path);
    inventory[name] = digest(value);
    return value;
  }
  const json = async (name: string) =>
    JSON.parse((await bytes(name)).toString("utf8"));
  const planRecord = await json("plan.json");
  const plan = validateModularDocumentaryPlan(planRecord.plan);
  same(planRecord, { planDigest: modularPlanDigest(plan), plan });
  assert.equal(plan.runId, jobId);
  assert.equal(plan.outlineSourceRunId, jobId);
  same(plan.brief, input.brief);
  assert.equal(plan.pacingProfileId, input.pacingProfileId);
  same(plan.identity, {
    provider: selection.provider,
    model: selection.model,
    upstream: selection.upstream,
    modelRevision: "unpinned-upstream",
  });
  const binding = {
    policy: "modular-hosted-fresh-ledger-v1",
    request: { brief: input.brief, runId: jobId },
    identity: plan.identity,
    model: selection.model,
    rates: selection.rates,
    budgetNanoUsd: selection.budgetNanoUsd,
    authorized: true,
  };
  same(await json("hosted-authorization.json"), binding);
  same(await json("session-001.start.json"), {
    session: 1,
    binding,
    previousSeal: null,
    inventory: {},
  });
  const journal = (await bytes("session-001.usage.jsonl")).toString("utf8");
  const totals = reconcileTimeoutUsage(
    journal,
    selection.rates,
    selection.budgetNanoUsd,
  );
  assert.equal(totals.unknownRequests, 1);
  same(JSON.parse(journal.trimEnd().split("\n").at(-1)!), {
    event: "unknown",
    request: totals.requests,
    code: "TIMEOUT",
  });
  const keys = new Map<string, AcceptedRecord>();
  for (const record of records) {
    const key = record.episode_index + ":" + record.stage;
    assert(!keys.has(key), "Duplicate database stage.");
    assert.equal(
      record.sha256,
      artifactHash(record.payload),
      "Database payload fingerprint mismatch.",
    );
    keys.set(key, record);
  }
  function consume(index: number, stage: number, value: unknown) {
    const key = index + ":" + stage;
    const record = keys.get(key);
    assert(record, "Accepted file stage has no database record.");
    same(record.payload, value);
    keys.delete(key);
  }
  consume(-1, 0, plan);
  const names = await readdir(root);
  const expected = [
    "plan.json",
    "hosted-authorization.json",
    "session-001.start.json",
    "session-001.usage.jsonl",
  ];
  const episodes: {
    index: number;
    stages: number;
    attempts: number;
    status: "complete" | "retryable" | "blocked" | "not-started";
  }[] = [];
  let blocked = false;
  let accepted = 0;
  for (let index = 0; index < plan.outline.sections.length; index++) {
    const name = "episode-" + String(index + 1).padStart(2, "0");
    if (!names.includes(name)) {
      episodes.push({ index, stages: 0, attempts: 0, status: "not-started" });
      continue;
    }
    assert(!blocked, "Episode activity after terminal blocked attempt.");
    expected.push(name);
    const dir = join(root, name);
    await privateDirectory(dir);
    const files = await readdir(dir);
    const expectedFiles: string[] = [];
    const checkpoints = files
      .filter((file) => /^checkpoint-\d{3}\.json$/.test(file))
      .sort();
    assert(checkpoints.length <= 24);
    let previous:
      ReturnType<typeof validateModularEpisodeTransition> | undefined;
    for (let stage = 1; stage <= checkpoints.length; stage++) {
      const file = "checkpoint-" + String(stage).padStart(3, "0") + ".json";
      expectedFiles.push(file);
      previous = validateModularEpisodeTransition(
        plan,
        index,
        previous,
        await json(name + "/" + file),
      );
      consume(index, stage, previous);
      accepted++;
    }
    const attemptFiles = files.filter((file) => file.startsWith("attempt-"));
    assert(
      attemptFiles.length >= 2 &&
        attemptFiles.length <= 6 &&
        attemptFiles.length % 2 === 0,
    );
    const attempts = attemptFiles.length / 2;
    let stages = 0;
    let status: "complete" | "retryable" | "blocked" | "not-started" =
      "not-started";
    const inputRunId = modularEpisodeInput(plan, index).runId;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      assert(status === "not-started" || status === "retryable");
      const prefix = "attempt-" + String(attempt).padStart(3, "0");
      const start = prefix + ".start.json";
      const outcome = prefix + ".outcome.json";
      expectedFiles.push(start, outcome);
      same(await json(name + "/" + start), { attempt, inputRunId, stages });
      const end = await json(name + "/" + outcome);
      assert(
        end.status === "complete" ||
          end.status === "retryable" ||
          end.status === "blocked",
      );
      assert(
        Number.isInteger(end.stages) &&
          end.stages >= stages &&
          end.stages <= checkpoints.length,
      );
      status = end.status;
      stages = end.stages;
      if (status === "retryable") {
        assert(
          ["INVALID_JSON", "SCHEMA_INVALID", "GENERATION_FAILED"].includes(
            end.code,
          ),
        );
        same(end, { status, attempt, inputRunId, stages, code: end.code });
      } else {
        same(end, { status, attempt, inputRunId, stages });
      }
      assert(status === "complete" ? stages === 24 : stages < 24);
    }
    exactNames(files, expectedFiles);
    assert.equal(stages, checkpoints.length);
    // Detached continuation cannot yet bind a zero-stage attempted episode.
    assert(
      previous && stages > 0,
      "Attempt without accepted stages requires separate review.",
    );
    if (status === "complete") compileCompletedMicroSection(previous);
    if (status === "blocked") blocked = true;
    episodes.push({ index, stages, attempts, status });
  }
  exactNames(names, expected);
  assert(blocked, "No blocked episode matching the final timeout.");
  assert.equal(keys.size, 0, "Database stages missing from filesystem.");
  assert(
    accepted + 1 <= totals.requests - totals.unknownRequests,
    "More accepted stages than settled requests.",
  );
  const remaining = selection.budgetNanoUsd - totals.reservedNanoUsd;
  return {
    policy: "modular-terminal-recovery-assessment-v1",
    jobId,
    projectId: input.projectId,
    revisionId: input.revisionId,
    planDigest: modularPlanDigest(plan),
    evidenceSha256: artifactHash({
      inventory,
      records: [...records].sort(
        (a, b) => a.episode_index - b.episode_index || a.stage - b.stage,
      ),
      input,
    }),
    acceptedRecords: accepted + 1,
    episodes,
    completedEpisodes: episodes.filter(
      (episode) => episode.status === "complete",
    ).length,
    originalCapNanoUsd: selection.budgetNanoUsd,
    totals,
    unreservedNanoUsd: remaining,
    allIncompleteEpisodesHaveAttempts: episodes
      .filter((episode) => episode.status !== "complete")
      .every((episode) => episode.attempts < 3),
    billingReconciled: false,
    continuationAuthorized: false,
    databasePublication: false,
    newHostedRequests: 0,
  };
}
