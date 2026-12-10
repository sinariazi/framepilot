import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { lstat, readdir, realpath } from "node:fs/promises";
import {
  GPT52_DIRECTOR_MODEL,
  PremiumDirectorSelectionSchema,
  reconcileMicroUsage,
} from "@framepilot/ai";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  compileChannelEditorialLayoutV1,
  compileChannelSemanticChoreographyV1,
  compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import { validateChannelNarrationBinding } from "@framepilot/storage";
import { openChannelSemanticJournal } from "./channel-narration-journal.ts";
import type { recoverChannelEditorialScene } from "./channel-quality-director.ts";
import {
  failedReference,
  readPrivateReferenceFile,
} from "./channel-reference-replacement.ts";

// Fixed historical experiment, not a generic rejected-plan recovery API.
export const diagnosticAttempt = {
  slug: "reuse-e3c13fdf423bec0f63d9b181-first-scene-1",
  runSha256: "c7fad9301f73a70b105932be0c9cc8d2bdaa453f736db9a87c923d5371c7f7c7",
  candidates: [
    "b54b8e4574d9d7ead9d0446d51934b655ab23738af3ca0bfed29b890bdd1d917",
    "14171685c7d8d5dbf883c3be8682c7cbb23db40e92955950c8309a2a2f1a985e",
  ],
  journalSha256:
    "31a500952f30ae4c188ad5e8fc65b96a061e33470b8642cf6df55d43a81b5761",
  narrationReceiptSha256:
    "e2cbe30105b47dc9c1b4ca8ead8ab676abcbac829bbfdf4bea546919ab985860",
  priorEvidenceSha256:
    "3c22f1996388821da0da97fffc04b00996b2a0c83207cf4d39d71513d6c3f679",
  reservedNanoUsd: 688_128_000,
  estimatedNanoUsd: 150_466_750,
} as const;

type Candidate = {
  model: string;
  status: string;
  reasons: string[];
  plan: unknown;
  presentation: { choreography: unknown; layoutTrack: unknown };
};

export function assertRejectedDiagnosticSelection(run: unknown, index: number) {
  assert(index === 0 || index === 1);
  assert(run && typeof run === "object");
  const evidence = run as {
    kind: string;
    identity: Record<string, unknown>;
    candidateSha256s: string[];
    result: {
      version: string;
      status: string;
      selected: unknown;
      candidates: Candidate[];
    };
    premiumUsage: unknown;
    premiumSummary: Record<string, unknown>;
  };
  assert.equal(evidence.kind, "channel-semantic-run");
  assert.equal(evidence.result.version, "channel-editorial-director-1.6.2");
  assert.equal(evidence.result.status, "blocked");
  assert.equal(evidence.result.selected, null);
  assert.deepEqual(evidence.candidateSha256s, [
    ...diagnosticAttempt.candidates,
  ]);
  assert.equal(evidence.result.candidates.length, 2);
  for (const [i, candidate] of evidence.result.candidates.entries()) {
    assert.equal(candidate.status, "rejected");
    assert.equal(candidate.model, GPT52_DIRECTOR_MODEL);
    assert.deepEqual(
      candidate.reasons,
      i === 0
        ? [
            "CAUSAL_PROGRESSION",
            "COVERAGE:cue-2",
            "COVERAGE:cue-3",
            "COVERAGE:cue-4",
          ]
        : [
            "CAUSAL_PROGRESSION",
            "COVERAGE:cue-5",
            "COVERAGE:cue-6",
            "COVERAGE:cue-7",
          ],
    );
    assert(candidate.plan && candidate.presentation);
  }
  return evidence;
}

// Private diagnostic only. This function never seals, approves, retries or
// constructs a replacement run. The normal accepted recovery API is unchanged.
export async function recoverRejectedSceneDiagnostic(
  input: Parameters<typeof recoverChannelEditorialScene>[0],
  index: 0 | 1,
) {
  assert.equal(input.runSha256, diagnosticAttempt.runSha256);
  assert.equal(
    input.narrationReceiptSha256,
    diagnosticAttempt.narrationReceiptSha256,
  );
  const tmp = await realpath(resolve(findWorkspaceRoot(), "tmp"));
  const batch = join(tmp, "fp060-premium-batch-" + diagnosticAttempt.slug);
  assert.equal(input.directory, join(batch, "video-1-scene-1"));
  assert.equal(dirname(batch), tmp);
  assert.equal(basename(input.directory), "video-1-scene-1");
  const stat = await lstat(batch);
  assert(
    stat.isDirectory() &&
      (stat.mode & 0o077) === 0 &&
      (!process.getuid || stat.uid === process.getuid()) &&
      (await realpath(batch)) === batch,
  );
  assert.deepEqual((await readdir(batch)).sort(), [
    "authorization.json",
    "scene-result.json",
    "video-1-scene-1",
  ]);
  assert.deepEqual(
    (await readdir(input.directory)).sort(),
    [
      ...diagnosticAttempt.candidates.map((id) => id + ".json"),
      diagnosticAttempt.runSha256 + ".json",
      "premium-usage.jsonl",
      "quality-run.json",
    ].sort(),
  );
  const read = async (directory: string, name: string) =>
    JSON.parse(
      (await readPrivateReferenceFile(join(directory, name))).toString("utf8"),
    );
  const raw = await readPrivateReferenceFile(
    join(input.directory, "premium-usage.jsonl"),
  );
  assert.equal(
    createHash("sha256").update(raw).digest("hex"),
    diagnosticAttempt.journalSha256,
  );
  const usage = reconcileMicroUsage(
    raw.toString("utf8"),
    failedReference.rates,
    700_000_000,
  );
  assert.deepEqual(usage, {
    requests: 4,
    reservedNanoUsd: diagnosticAttempt.reservedNanoUsd,
    estimatedNanoUsd: diagnosticAttempt.estimatedNanoUsd,
  });
  const events = raw
    .toString("utf8")
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  const journal = await openChannelSemanticJournal(input.directory, input.key);
  const run = assertRejectedDiagnosticSelection(
    await journal.read(diagnosticAttempt.runSha256),
    index,
  );
  assert.deepEqual(run.premiumUsage, events);
  assert.deepEqual(
    run.identity,
    await read(input.directory, "quality-run.json"),
  );
  for (const [name, value] of Object.entries({
    ...input.scope,
    narrationReceiptSha256: input.narrationReceiptSha256,
    contract: "editorial-v1",
    mode: "premium-first",
    combinedBudgetNanoUsd: 700_000_000,
  }))
    assert.deepEqual(run.identity[name], value);
  const selection = PremiumDirectorSelectionSchema.parse(
    run.identity.premiumSelection,
  );
  assert.equal(selection.model, GPT52_DIRECTOR_MODEL);
  assert.equal(selection.budgetNanoUsd, 700_000_000);
  assert.deepEqual(selection.rates, failedReference.rates);
  const authorization = await read(batch, "authorization.json");
  assert.equal(
    authorization.prior.priorEvidenceSha256,
    diagnosticAttempt.priorEvidenceSha256,
  );
  assert.equal(authorization.prior.requests, 6);
  assert.equal(authorization.prior.reservedNanoUsd, 1_032_192_000);
  assert.equal(authorization.prior.estimatedNanoUsd, 219_777_250);
  assert.equal(authorization.firstSceneCumulativeBudgetNanoUsd, 1_732_192_000);
  assert.deepEqual(authorization.selection, selection);
  assert.deepEqual(authorization.binding.firstScope, input.scope);
  assert.equal(
    authorization.binding.narrationReceiptSha256,
    input.narrationReceiptSha256,
  );
  for (const [name, value] of Object.entries({
    model: GPT52_DIRECTOR_MODEL,
    budgetNanoUsd: 700_000_000,
    reservedNanoUsd: usage.reservedNanoUsd,
    estimatedReportedUsageNanoUsd: usage.estimatedNanoUsd,
    requests: 4,
    unknownRequests: 0,
    blocked: false,
  }))
    assert.deepEqual(run.premiumSummary[name], value);
  assert.deepEqual(await read(batch, "scene-result.json"), {
    runSha256: diagnosticAttempt.runSha256,
    status: "blocked",
    usage: run.premiumSummary,
  });
  for (const [i, digest] of diagnosticAttempt.candidates.entries()) {
    const saved = (await journal.read(digest)) as {
      kind: string;
      index: number;
      identity: unknown;
      candidate: Candidate;
      premiumUsage: unknown;
    };
    assert.equal(saved.kind, "channel-semantic-candidate");
    assert.equal(saved.index, i);
    assert.deepEqual(saved.identity, run.identity);
    assert.deepEqual(saved.candidate, run.result.candidates[i]);
    assert.deepEqual(saved.premiumUsage, events.slice(0, (i + 1) * 4));
  }
  const candidate = run.result.candidates[index]!;
  const bound = await input.narration.get(
    input.scope,
    input.narrationReceiptSha256,
    input.signal,
  );
  assert(bound && bound.sha256 === input.narrationReceiptSha256);
  const receipt = validateChannelNarrationBinding(
    bound.receipt,
    bound.sha256,
    bound.snapshot,
    input.scope.sceneId,
  );
  assert.equal(receipt.projectId, input.scope.projectId);
  assert.equal(receipt.source.revisionId, input.scope.revisionId);
  assert.equal(receipt.revisionSha256, run.identity.revisionSha256);
  assert.equal(receipt.profileSha256, run.identity.profileSha256);
  assert.equal(receipt.source.durationInFrames, 708);
  const composition = compileChannelSemanticPlanV1(
    bound.snapshot.profile,
    receipt.reference,
    receipt.source,
    candidate.plan,
  );
  const choreography = compileChannelSemanticChoreographyV1(
    composition,
    candidate.presentation.choreography,
  );
  const layout = compileChannelEditorialLayoutV1(
    composition,
    choreography,
    candidate.presentation.layoutTrack,
  );
  assert(layout.visualBeats);
  input.signal?.throwIfAborted();
  return {
    runSha256: diagnosticAttempt.runSha256,
    candidateSha256: diagnosticAttempt.candidates[index],
    receipt,
    props: {
      profile: composition.profile,
      reference: receipt.reference,
      source: composition.source,
      format: receipt.format,
      plan: composition.plan,
      presentation: "editorial-v1" as const,
      choreography: choreography.track,
      layoutTrack: layout.track,
    },
  };
}
