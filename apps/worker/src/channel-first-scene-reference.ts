import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, open, readdir, realpath } from "node:fs/promises";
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
  failedReference,
  inspectFailedReference,
  readPrivateReferenceFile,
} from "./channel-reference-replacement.ts";
import { minimumReferenceSceneBudgetNanoUsd } from "./channel-premium-reference-batch.ts";

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

// Exact retained evidence of the second, interrupted run. No generic retry.
export const interruptedReference = {
  candidateSha256:
    "6977349b81a30bbc1ad57ba85cac7c2104a2d31ae31b4038876042148f4b9d27",
  journalSha256:
    "1c0b8af43abb530b660f19cbc87fbb3858d07d7b7ba74d7fa25276a2eba04851",
  budgetNanoUsd: 520_000_000,
  reservedNanoUsd: 516_096_000,
  estimatedNanoUsd: 113_814_750,
} as const;

export const retainedFirstSceneReservation =
  failedReference.reservedNanoUsd + interruptedReference.reservedNanoUsd;

type Expected = Parameters<typeof inspectFailedReference>[1];
type Prior = Awaited<ReturnType<typeof inspectFailedReference>>;

// The old runner did not seal a completed run after its fourth-request
// refusal. Verify the signed first candidate and exact settled full journal;
// never manufacture a second candidate or completed historical receipt.
export async function inspectInterruptedReference(
  directory: string,
  expected: Expected,
  prior: Prior,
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
  assert.deepEqual((await readdir(scene)).sort(), [
    interruptedReference.candidateSha256 + ".json",
    "premium-usage.jsonl",
    "quality-run.json",
  ]);
  assert.equal(prior.requests, 3);
  assert.equal(prior.reservedNanoUsd, failedReference.reservedNanoUsd);
  assert.equal(prior.estimatedNanoUsd, failedReference.estimatedNanoUsd);
  const bytes = await readPrivateReferenceFile(
    join(scene, "premium-usage.jsonl"),
  );
  assert.equal(sha(bytes), interruptedReference.journalSha256);
  const raw = bytes.toString("utf8");
  const usage = reconcileMicroUsage(
    raw,
    failedReference.rates,
    interruptedReference.budgetNanoUsd,
  );
  assert.deepEqual(usage, {
    requests: 3,
    reservedNanoUsd: interruptedReference.reservedNanoUsd,
    estimatedNanoUsd: interruptedReference.estimatedNanoUsd,
  });
  const events = raw
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(events.length, 6);
  const key = await readPrivateReferenceFile(directory + ".key");
  try {
    assert.equal(key.byteLength, 32);
    const journal = await openChannelSemanticJournal(scene, key);
    const receipt = (await journal.read(
      interruptedReference.candidateSha256,
    )) as {
      kind: string;
      index: number;
      identity: Record<string, unknown>;
      premiumUsage: unknown;
      candidate: { status: string; reasons: string[]; model: string };
    };
    assert.equal(receipt.kind, "channel-semantic-candidate");
    assert.equal(receipt.index, 0);
    assert.equal(receipt.candidate.model, GPT52_DIRECTOR_MODEL);
    assert.equal(receipt.candidate.status, "rejected");
    assert.deepEqual(receipt.candidate.reasons, [
      "CAUSAL_PROGRESSION",
      "COVERAGE:cue-6",
    ]);
    assert.deepEqual(receipt.premiumUsage, events.slice(0, 4));
    for (const [name, value] of Object.entries({
      ...expected.firstScope,
      narrationReceiptSha256: expected.narrationReceiptSha256,
      revisionSha256: expected.revisionSha256,
      profileSha256: expected.profileSha256,
      contract: "editorial-v1",
      mode: "premium-first",
      combinedBudgetNanoUsd: interruptedReference.budgetNanoUsd,
    }))
      assert.deepEqual(receipt.identity[name], value);
    assert.deepEqual(
      receipt.identity,
      JSON.parse(
        (
          await readPrivateReferenceFile(join(scene, "quality-run.json"))
        ).toString("utf8"),
      ),
    );
    const premium = PremiumDirectorSelectionSchema.parse(
      receipt.identity.premiumSelection,
    );
    assert.equal(premium.model, GPT52_DIRECTOR_MODEL);
    assert.equal(premium.budgetNanoUsd, interruptedReference.budgetNanoUsd);
    assert.deepEqual(premium.rates, failedReference.rates);
    const batch = await readPrivateReferenceFile(
      join(directory, "batch-authorization.json"),
    );
    const authorization = JSON.parse(batch.toString("utf8")) as {
      aggregateBudgetNanoUsd: number;
      premium: unknown;
      priorUsage: Record<string, unknown>;
      references: {
        scope: { projectId: string; revisionId: string };
        budgetNanoUsd: number;
        scenes: {
          sceneId: string;
          narrationReceiptSha256: string;
          budgetNanoUsd: number;
        }[];
      }[];
    };
    assert.equal(authorization.aggregateBudgetNanoUsd, 3_660_000_000);
    assert.deepEqual(authorization.premium, {
      ...premium,
      budgetNanoUsd: failedReference.sceneBudgetNanoUsd,
    });
    assert.deepEqual(authorization.priorUsage, {
      disposition: "reconciled",
      priorJournalSha256: failedReference.journalSha256,
      providerEvidenceSha256: prior.priorEvidenceSha256,
      operatorApproved: true,
    });
    assert.deepEqual(
      authorization.references.map((reference) => ({
        budget: reference.budgetNanoUsd,
        scenes: reference.scenes.map(({ budgetNanoUsd }) => budgetNanoUsd),
      })),
      [
        {
          budget: 1_560_000_000,
          scenes: [520_000_000, 520_000_000, 520_000_000],
        },
        {
          budget: 2_100_000_000,
          scenes: [700_000_000, 700_000_000, 700_000_000],
        },
      ],
    );
    assert.deepEqual(authorization.references[0]!.scope, {
      projectId: expected.firstScope.projectId,
      revisionId: expected.firstScope.revisionId,
    });
    assert.equal(
      authorization.references[0]!.scenes[0]!.sceneId,
      expected.firstScope.sceneId,
    );
    assert.equal(
      authorization.references[0]!.scenes[0]!.narrationReceiptSha256,
      expected.narrationReceiptSha256,
    );
    return {
      priorEvidenceSha256: sha(
        Buffer.from(
          JSON.stringify({
            originalEvidenceSha256: prior.priorEvidenceSha256,
            interruptedBatchSha256: sha(batch),
            interruptedCandidateSha256: interruptedReference.candidateSha256,
            interruptedJournalSha256: interruptedReference.journalSha256,
          }),
        ),
      ),
      requests: prior.requests + usage.requests,
      reservedNanoUsd: prior.reservedNanoUsd + usage.reservedNanoUsd,
      estimatedNanoUsd: prior.estimatedNanoUsd + usage.estimatedNanoUsd,
    };
  } finally {
    key.fill(0);
  }
}

type GrantBinding = {
  preparationSha256: string;
  reconciliationSha256: string;
  priorEvidenceSha256: string;
  narrationReceiptSha256: string;
};

export function readFirstSceneAuthorization(
  input: unknown,
  expected: GrantBinding,
) {
  assert(input && typeof input === "object", "New first-scene grant required.");
  const grant = input as Record<string, unknown>;
  assert.equal(
    Object.keys(grant).sort().join(","),
    "directorVersion,firstSceneCumulativeBudgetNanoUsd,narrationReceiptSha256,operatorApproved,preparationSha256,priorEvidenceSha256,purpose,reconciliationSha256,selection",
  );
  assert.equal(grant.purpose, "fp060-first-scene-reference-v1");
  assert.equal(grant.operatorApproved, true);
  assert.equal(grant.directorVersion, CHANNEL_EDITORIAL_DIRECTOR_VERSION);
  for (const [name, value] of Object.entries(expected))
    assert.equal(grant[name], value);
  const selection = PremiumDirectorSelectionSchema.parse(grant.selection);
  validateGatewayRates(selection.rates);
  assert.equal(selection.model, GPT52_DIRECTOR_MODEL);
  // One new scene, with enough floor reservation for a full repair pair.
  // This is a minimum check, not a guarantee of actual wire-body size.
  assert(
    selection.budgetNanoUsd >=
      2 * minimumReferenceSceneBudgetNanoUsd(selection),
  );
  assert(selection.budgetNanoUsd <= failedReference.sceneBudgetNanoUsd);
  const cumulative = retainedFirstSceneReservation + selection.budgetNanoUsd;
  assert.equal(grant.firstSceneCumulativeBudgetNanoUsd, cumulative);
  assert(cumulative <= failedReference.videoBudgetNanoUsd);
  assert(cumulative <= failedReference.aggregateBudgetNanoUsd);
  return selection;
}

// Durable exclusive local records, no mutation or reuse of prior evidence.
export async function recordFirstScene(
  directory: string,
  name: "authorization.json" | "scene-result.json" | "preview-review.json",
  value: unknown,
) {
  const file = await open(join(directory, name), "wx", 0o600);
  try {
    await file.writeFile(JSON.stringify(value, null, 2));
    await file.sync();
  } finally {
    await file.close();
  }
  const parent = await open(directory, "r");
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
}
