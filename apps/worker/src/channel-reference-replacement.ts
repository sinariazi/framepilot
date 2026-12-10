import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  CHANNEL_EDITORIAL_DIRECTOR_VERSION,
  GPT52_DIRECTOR_MODEL,
  PremiumDirectorSelectionSchema,
  reconcileMicroUsage,
  validateGatewayRates,
} from "@framepilot/ai";
import { openChannelSemanticJournal } from "./channel-narration-journal.ts";
import {
  minimumReferenceSceneBudgetNanoUsd,
  validateReferenceBudgets,
} from "./channel-premium-reference-batch.ts";

// One explicitly reviewed, fully settled blocked attempt. This detached
// qualification does not provide generic retry or reset functionality.
export const failedReference = {
  runSha256: "140c025665050e6e0e5f66625fe31b1b8ddd8e6e1316191266a26ae4e8ebf96f",
  journalSha256:
    "05f0f736b3d3d525636e8181a11e51ab5b84c4bb191a414a93fdf9b186994aed",
  candidates: [
    "bb1487555111fca12015cb75e34bc0bf30be85bbdd4457afdf58eea55bf9d1e7",
    "11f2db00442c7cb02e63d28e08845bab8071502743e839d94203f98f87692e5b",
  ],
  rates: {
    inputNanoUsd: 1750,
    outputNanoUsd: 14000,
    verifiedDate: "2026-12-10",
  },
  reservedNanoUsd: 516_096_000,
  estimatedNanoUsd: 105_962_500,
  sceneBudgetNanoUsd: 700_000_000,
  videoBudgetNanoUsd: 2_100_000_000,
  aggregateBudgetNanoUsd: 4_200_000_000,
} as const;

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

async function privateFile(path: string) {
  const stat = await lstat(path);
  assert(
    stat.isFile() &&
      stat.nlink === 1 &&
      (stat.mode & 0o077) === 0 &&
      (!process.getuid || stat.uid === process.getuid()) &&
      stat.size <= 2 * 1024 * 1024 &&
      (await realpath(path)) === path,
    "Private replacement evidence required.",
  );
  return readFile(path);
}

export { privateFile as readPrivateReferenceFile };

type Expected = {
  preparationSha256: string;
  reconciliationSha256: string;
  priorEvidenceSha256: string;
};

export async function inspectFailedReference(
  directory: string,
  expected: Omit<Expected, "priorEvidenceSha256"> & {
    firstScope: { projectId: string; revisionId: string; sceneId: string };
    narrationReceiptSha256: string;
    revisionSha256: string;
    profileSha256: string;
  },
) {
  const stat = await lstat(directory);
  assert(
    stat.isDirectory() &&
      (stat.mode & 0o077) === 0 &&
      (!process.getuid || stat.uid === process.getuid()) &&
      (await realpath(directory)) === directory,
  );
  assert.deepEqual((await readdir(directory)).sort(), [
    "batch-authorization.json",
    "video-1-scene-1",
  ]);
  const scene = join(directory, "video-1-scene-1");
  assert.deepEqual(
    (await readdir(scene)).sort(),
    [
      ...failedReference.candidates.map((id) => id + ".json"),
      failedReference.runSha256 + ".json",
      "batch-scene.json",
      "premium-usage.jsonl",
      "quality-run.json",
    ].sort(),
  );
  const raw = await privateFile(join(scene, "premium-usage.jsonl"));
  assert.equal(sha(raw), failedReference.journalSha256);
  const usage = reconcileMicroUsage(
    raw.toString("utf8"),
    failedReference.rates,
    failedReference.sceneBudgetNanoUsd,
  );
  assert.deepEqual(usage, {
    requests: 3,
    reservedNanoUsd: failedReference.reservedNanoUsd,
    estimatedNanoUsd: failedReference.estimatedNanoUsd,
  });
  const key = await privateFile(directory + ".key");
  try {
    assert.equal(key.byteLength, 32);
    const journal = await openChannelSemanticJournal(scene, key);
    const run = (await journal.read(failedReference.runSha256)) as {
      kind: string;
      identity: Record<string, unknown>;
      candidateSha256s: string[];
      result: {
        version: string;
        status: string;
        selected: unknown;
        candidates: unknown[];
      };
      premiumUsage: unknown;
      premiumSummary: Record<string, unknown>;
    };
    assert.equal(run.kind, "channel-semantic-run");
    assert.equal(run.result.version, "channel-editorial-director-1.6.0");
    assert.equal(run.result.status, "blocked");
    assert.equal(run.result.selected, null);
    assert.deepEqual(run.candidateSha256s, [...failedReference.candidates]);
    assert.equal(run.result.candidates.length, 2);
    for (const [name, value] of Object.entries({
      ...expected.firstScope,
      narrationReceiptSha256: expected.narrationReceiptSha256,
      revisionSha256: expected.revisionSha256,
      profileSha256: expected.profileSha256,
      contract: "editorial-v1",
      mode: "premium-first",
      combinedBudgetNanoUsd: failedReference.sceneBudgetNanoUsd,
    }))
      assert.deepEqual(run.identity[name], value);
    assert.deepEqual(
      run.identity,
      JSON.parse(
        (await privateFile(join(scene, "quality-run.json"))).toString("utf8"),
      ),
    );
    const premium = PremiumDirectorSelectionSchema.parse(
      run.identity.premiumSelection,
    );
    assert.equal(premium.model, GPT52_DIRECTOR_MODEL);
    assert.equal(premium.budgetNanoUsd, failedReference.sceneBudgetNanoUsd);
    assert.deepEqual(premium.rates, failedReference.rates);
    const events = raw
      .toString("utf8")
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line) as unknown);
    assert.deepEqual(run.premiumUsage, events);
    for (const [index, id] of failedReference.candidates.entries()) {
      const candidate = (await journal.read(id)) as {
        kind: string;
        index: number;
        identity: unknown;
        candidate: unknown;
      };
      assert.equal(candidate.kind, "channel-semantic-candidate");
      assert.equal(candidate.index, index);
      assert.deepEqual(candidate.identity, run.identity);
      assert.deepEqual(candidate.candidate, run.result.candidates[index]);
    }
    const summary = JSON.parse(
      (await privateFile(join(scene, "batch-scene.json"))).toString("utf8"),
    ) as { status: string; runSha256: string; usage: unknown };
    assert.equal(summary.status, "blocked");
    assert.equal(summary.runSha256, failedReference.runSha256);
    assert.deepEqual(summary.usage, run.premiumSummary);
    for (const [name, value] of Object.entries({
      model: GPT52_DIRECTOR_MODEL,
      budgetNanoUsd: failedReference.sceneBudgetNanoUsd,
      reservedNanoUsd: usage.reservedNanoUsd,
      estimatedReportedUsageNanoUsd: usage.estimatedNanoUsd,
      requests: usage.requests,
      unknownRequests: 0,
      blocked: false,
    }))
      assert.deepEqual(run.premiumSummary[name], value);
    const batch = await privateFile(
      join(directory, "batch-authorization.json"),
    );
    const original = JSON.parse(batch.toString("utf8")) as {
      aggregateBudgetNanoUsd: number;
      premium: unknown;
      priorUsage: { providerEvidenceSha256: string };
      references: {
        budgetNanoUsd: number;
        scenes: { budgetNanoUsd: number }[];
      }[];
    };
    assert.equal(
      original.aggregateBudgetNanoUsd,
      failedReference.aggregateBudgetNanoUsd,
    );
    assert.deepEqual(original.premium, premium);
    assert.equal(
      original.priorUsage.providerEvidenceSha256,
      expected.reconciliationSha256,
    );
    assert.equal(original.references.length, 2);
    for (const reference of original.references) {
      assert.equal(reference.budgetNanoUsd, failedReference.videoBudgetNanoUsd);
      assert.equal(reference.scenes.length, 3);
      for (const item of reference.scenes)
        assert.equal(item.budgetNanoUsd, failedReference.sceneBudgetNanoUsd);
    }
    return {
      priorEvidenceSha256: sha(
        Buffer.from(
          JSON.stringify({
            preparationSha256: expected.preparationSha256,
            reconciliationSha256: expected.reconciliationSha256,
            batchSha256: sha(batch),
            runSha256: failedReference.runSha256,
            journalSha256: failedReference.journalSha256,
          }),
        ),
      ),
      ...usage,
    };
  } finally {
    key.fill(0);
  }
}

// The old reservation counts in full, even though its settled estimate is
// lower. Only the first scene may exceed its old cumulative ceiling, and
// only by the explicit revised amount in a new operator grant.
export function readReplacementReferenceAuthorization(
  input: unknown,
  expected: Expected,
) {
  assert(input && typeof input === "object", "New operator grant required.");
  const grant = input as Record<string, unknown>;
  assert.equal(
    Object.keys(grant).sort().join(","),
    "aggregateBudgetNanoUsd,directorVersion,firstSceneCumulativeBudgetNanoUsd,operatorApproved,preparationSha256,priorEvidenceSha256,purpose,reconciliationSha256,sceneBudgetsNanoUsd,selection",
  );
  assert.equal(grant.purpose, "fp060-replacement-reference-v1");
  assert.equal(grant.operatorApproved, true);
  assert.equal(grant.directorVersion, CHANNEL_EDITORIAL_DIRECTOR_VERSION);
  for (const [name, value] of Object.entries(expected))
    assert.equal(grant[name], value);
  const selection = PremiumDirectorSelectionSchema.parse(grant.selection);
  validateGatewayRates(selection.rates);
  assert.equal(selection.model, GPT52_DIRECTOR_MODEL);
  assert(selection.budgetNanoUsd <= failedReference.sceneBudgetNanoUsd);
  const allocations = grant.sceneBudgetsNanoUsd;
  assert(Array.isArray(allocations) && allocations.length === 2);
  assert(
    allocations.every(
      (row: unknown) =>
        Array.isArray(row) &&
        row.length === 3 &&
        row.every(
          (value: unknown) =>
            typeof value === "number" &&
            Number.isSafeInteger(value) &&
            value > 0 &&
            value <= selection.budgetNanoUsd,
        ),
    ),
    "Explicit six scene allocations required.",
  );
  const scenes = allocations as number[][];
  const videos = scenes.map((row) => row.reduce((sum, n) => sum + n, 0));
  const aggregate = videos.reduce((sum, n) => sum + n, 0);
  assert.equal(grant.aggregateBudgetNanoUsd, aggregate);
  assert.equal(
    grant.firstSceneCumulativeBudgetNanoUsd,
    failedReference.reservedNanoUsd + scenes[0]![0]!,
  );
  assert(
    videos.every(
      (value, i) =>
        value + (i === 0 ? failedReference.reservedNanoUsd : 0) <=
        failedReference.videoBudgetNanoUsd,
    ) &&
      aggregate + failedReference.reservedNanoUsd <=
        failedReference.aggregateBudgetNanoUsd,
    "Cumulative reference budget exceeded.",
  );
  validateReferenceBudgets(
    scenes.map((row, i) => ({
      budgetNanoUsd: videos[i]!,
      scenes: row.map((budgetNanoUsd, j) => ({
        sceneId: String(j),
        narrationReceiptSha256: expected.preparationSha256,
        budgetNanoUsd,
      })),
    })),
    aggregate,
    minimumReferenceSceneBudgetNanoUsd(selection),
  );
  return {
    selection,
    sceneBudgetsNanoUsd: scenes,
    videoBudgetsNanoUsd: videos,
    aggregateBudgetNanoUsd: aggregate,
  };
}
