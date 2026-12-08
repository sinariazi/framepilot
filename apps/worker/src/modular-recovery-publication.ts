import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  DOCUMENTARY_PACING_MARKER,
  DOCUMENTARY_PACING_PROFILE,
  replayCompletedModularDocumentary,
  validateModularDocumentaryPlan,
  validateModularEpisodeCheckpoint,
} from "@framepilot/ai";
import {
  IdSchema,
  JobInputSchema,
  MODULAR_DOCUMENTARY_ENGINE,
  ProjectRevisionSchema,
  StoryboardSchema,
} from "@framepilot/schemas";
import {
  artifactHash,
  repositories,
  transaction,
  type QueueJob,
  type QueueCompletion,
} from "@framepilot/storage";
import {
  assessInterruptedModularGeneration,
  type AcceptedRecord,
} from "./modular-recovery-assessment.ts";

type Pool = Parameters<typeof transaction>[0];
type Client = Parameters<Parameters<typeof transaction>[1]>[0];
type Request = {
  claimId: string;
  sourceManifestSha256: string;
  ledgerSha256: string;
  authorized: true;
};
const sha = (value: Buffer | string) =>
  createHash("sha256").update(value).digest("hex");
const same = (a: unknown, b: unknown) =>
  isDeepStrictEqual(
    JSON.parse(JSON.stringify(a)),
    JSON.parse(JSON.stringify(b)),
  );

export async function recoveryLedgerDigest(path: string) {
  const root = resolve(path);
  const info = await lstat(root);
  assert(
    info.isDirectory() &&
      !(info.mode & 0o077) &&
      (await realpath(root)) === root,
  );
  const inventory: Record<string, string> = {};
  for (const name of (await readdir(root)).sort()) {
    assert(
      /^(binding\.json|attempt-\d{3}\.(start\.json|usage\.jsonl|outcome\.json|checkpoint-\d{3}\.json))$/.test(
        name,
      ),
      "Unexpected recovery ledger file.",
    );
    const file = join(root, name);
    const stat = await lstat(file);
    assert(
      stat.isFile() &&
        stat.nlink === 1 &&
        !(stat.mode & 0o077) &&
        stat.size <= 2 * 1024 * 1024,
    );
    inventory[name] = sha(await readFile(file));
  }
  assert(Object.hasOwn(inventory, "binding.json"));
  return artifactHash(inventory);
}

async function current(client: Client, claimId: string, publication: boolean) {
  const query = await client.query<{
    id: string;
    source_job_id: string;
    project_id: string;
    revision_id: string;
    edit_version: number;
    evidence_sha256: string;
    original_cap_nano_usd: string;
    prior_reserved_nano_usd: string;
    unknown_reserved_nano_usd: string;
    remaining_nano_usd: string;
    input: unknown;
    generation_result: unknown;
  }>(
    `
    SELECT c.*,j.input,w.generation_result FROM modular_recovery_claims c
    JOIN workflow_runs w ON w.project_id=c.project_id AND w.revision_id=c.revision_id
    JOIN revisions r ON r.id=c.revision_id AND r.project_id=c.project_id
    JOIN jobs j ON j.id=c.source_job_id AND j.project_id=c.project_id AND j.revision_id=c.revision_id
    WHERE c.id=$1 AND w.generation_job_id=CASE WHEN $2::boolean THEN c.id ELSE c.source_job_id END
      AND j.status='failed' AND j.queue_managed AND j.attempt=1 AND j.max_attempts=1
      AND j.cancel_requested_at IS NULL AND j.lease_token IS NULL
      AND r.status='draft' AND r.storyboard IS NULL AND r.brief=j.input->'brief'
      AND r.edit_version=c.edit_version AND w.generation_version=c.edit_version
      AND w.media_job_id IS NULL AND w.render_job_id IS NULL AND w.manifest_id IS NULL AND w.export_id IS NULL
    FOR UPDATE OF w,r
  `,
    [IdSchema.parse(claimId), publication],
  );
  assert.equal(query.rowCount, 1, "Recovery claim is no longer current.");
  return query.rows[0]!;
}

async function replay(
  client: Client,
  row: Awaited<ReturnType<typeof current>>,
  sourceDirectory: string,
  ledgerDirectory: string,
  request: Request,
) {
  const input = JobInputSchema.parse(row.input);
  assert(input.kind === "generate-storyboard");
  const selection = input.generationSelection;
  assert(
    selection?.provider === "vercel-ai-gateway" &&
      selection.documentaryEngine === MODULAR_DOCUMENTARY_ENGINE,
  );
  const records = await client.query<AcceptedRecord>(
    `
    SELECT episode_index,stage,sha256,payload FROM modular_generation_records
    WHERE job_id=$1 AND project_id=$2 AND revision_id=$3 AND edit_version=$4 ORDER BY episode_index,stage
  `,
    [row.source_job_id, row.project_id, row.revision_id, row.edit_version],
  );
  const count = await client.query(
    "SELECT count(*)::int AS n FROM modular_generation_records WHERE job_id=$1",
    [row.source_job_id],
  );
  assert.equal(count.rows[0]?.n, records.rows.length);
  const assessment = await assessInterruptedModularGeneration(
    sourceDirectory,
    row.source_job_id,
    input,
    records.rows,
  );
  assert.equal(assessment.evidenceSha256, row.evidence_sha256);
  assert.equal(
    assessment.originalCapNanoUsd,
    Number(row.original_cap_nano_usd),
  );
  assert.equal(
    assessment.totals.reservedNanoUsd,
    Number(row.prior_reserved_nano_usd),
  );
  assert.equal(
    assessment.totals.unknownReservedNanoUsd,
    Number(row.unknown_reserved_nano_usd),
  );
  assert.equal(assessment.unreservedNanoUsd, Number(row.remaining_nano_usd));
  const plan = validateModularDocumentaryPlan(
    records.rows.find((r) => r.episode_index === -1)?.payload,
  );
  assert.equal(plan.pacingProfileId, DOCUMENTARY_PACING_PROFILE.id);
  const initial = assessment.episodes
    .filter((e) => e.stages > 0)
    .map((e) => ({
      index: e.index,
      attempts: e.attempts,
      checkpoint: validateModularEpisodeCheckpoint(
        plan,
        e.index,
        records.rows.find(
          (r) => r.episode_index === e.index && r.stage === e.stages,
        )?.payload,
      ),
    }));
  const journal = await readFile(
    join(sourceDirectory, "session-001.usage.jsonl"),
    "utf8",
  );
  assert.equal(
    await recoveryLedgerDigest(ledgerDirectory),
    request.ledgerSha256,
  );
  const recovered = await replayCompletedModularDocumentary(ledgerDirectory, {
    sourceManifestSha256: request.sourceManifestSha256,
    plan,
    originalJournal: journal,
    originalCapNanoUsd: selection.budgetNanoUsd,
    rates: selection.rates,
    initial,
  });
  assert.equal(
    await recoveryLedgerDigest(ledgerDirectory),
    request.ledgerSha256,
  );
  assert(recovered.status === "complete" && recovered.result);
  assert(
    recovered.totals.reservedNanoUsd >= assessment.totals.reservedNanoUsd &&
      recovered.totals.reservedNanoUsd <= selection.budgetNanoUsd,
  );
  assert(
    recovered.totals.unknownReservedNanoUsd >=
      assessment.totals.unknownReservedNanoUsd,
  );
  return { input, plan, recovered, assembly: recovered.result };
}
const marker = (request: Request) => ({
  policy: "offline-modular-recovery-publication-v1",
  claimId: request.claimId,
  sourceManifestSha256: request.sourceManifestSha256,
  ledgerSha256: request.ledgerSha256,
  networkAuthorized: false,
});

function authorize(request: Request) {
  assert.equal(
    process.env.FRAMEPILOT_ENABLE_OFFLINE_RECOVERY_PUBLICATION,
    "1",
    "Offline recovery publication is disabled.",
  );
  assert.equal(request.authorized, true);
  IdSchema.parse(request.claimId);
  assert.match(request.sourceManifestSha256, /^[a-f0-9]{64}$/);
  assert.match(request.ledgerSha256, /^[a-f0-9]{64}$/);
}
// Trusted offline operator: claim ID doubles as the unique new queue job ID.
// Both paths are server-owned private evidence locations, never HTTP inputs.
export async function enqueueRecoveredDraft(
  pool: Pool,
  sourceDirectory: string,
  ledgerDirectory: string,
  request: Request,
) {
  authorize(request);
  return transaction(pool, async (client) => {
    const row = await current(client, request.claimId, false);
    const { input } = await replay(
      client,
      row,
      sourceDirectory,
      ledgerDirectory,
      request,
    );
    await client.query(
      "INSERT INTO jobs(id,project_id,revision_id,kind,input,queue_managed,max_attempts) VALUES($1,$2,$3,'generate-storyboard',$4,true,1)",
      [row.id, row.project_id, row.revision_id, JSON.stringify(input)],
    );
    await client.query(
      "INSERT INTO workflow_jobs(job_id,revision_id) VALUES($1,$2)",
      [row.id, row.revision_id],
    );
    await client.query(
      "UPDATE workflow_runs SET generation_job_id=$2,generation_result=$3,updated_at=now() WHERE revision_id=$1",
      [row.revision_id, row.id, JSON.stringify(marker(request))],
    );
    return {
      jobId: row.id,
      projectId: row.project_id,
      revisionId: row.revision_id,
    };
  });
}
export function recoveredDraftCompletion(
  job: QueueJob,
  sourceDirectory: string,
  ledgerDirectory: string,
  request: Request,
): QueueCompletion {
  authorize(request);
  assert(
    job.id === request.claimId &&
      job.attempt === 1 &&
      job.maxAttempts === 1 &&
      job.status === "running",
  );
  return async (client, completed) => {
    authorize(request);
    assert(
      completed.id === job.id &&
        completed.status === "completed" &&
        completed.attempt === 1 &&
        completed.maxAttempts === 1 &&
        same(completed.input, job.input),
    );
    const row = await current(client, request.claimId, true);
    assert(
      same(row.generation_result, marker(request)),
      "Recovery publication binding changed.",
    );
    const { input, plan, recovered, assembly } = await replay(
      client,
      row,
      sourceDirectory,
      ledgerDirectory,
      request,
    );
    assert(same(input, completed.input));
    const board = StoryboardSchema.parse(assembly.storyboard);
    const rev = await repositories(client).revisions.get(row.revision_id);
    assert(rev);
    ProjectRevisionSchema.parse({ ...rev, storyboard: board });
    const promptVersion =
      MODULAR_DOCUMENTARY_ENGINE + "/" + DOCUMENTARY_PACING_MARKER;
    const result = {
      ...assembly,
      status: "review",
      persistedToProduction: true,
      promptVersion,
      brief: plan.brief,
      generationSelection: input.generationSelection,
      documentary: {
        pacingProfile: DOCUMENTARY_PACING_PROFILE,
        metricsScope: "accepted-modular-stage-responses",
        outline: plan.outline,
        outlineGeneration: plan.outlineGeneration,
        identity: plan.identity,
      },
      recovery: {
        ...marker(request),
        originalJobId: row.source_job_id,
        originalEvidenceSha256: row.evidence_sha256,
        totals: recovered.totals,
        originalCapNanoUsd: recovered.originalCapNanoUsd,
        unreservedNanoUsd: recovered.unreservedNanoUsd,
        billingReconciled: false,
        newHostedRequests: 0,
      },
    };
    const serialized = JSON.stringify(result);
    assert(Buffer.byteLength(serialized) <= 2 * 1024 * 1024);
    const updated = await client.query(
      "UPDATE revisions SET storyboard=$4,model=$5,prompt_version=$6 WHERE id=$1 AND project_id=$2 AND edit_version=$3 AND status='draft' AND storyboard IS NULL RETURNING id",
      [
        row.revision_id,
        row.project_id,
        row.edit_version,
        JSON.stringify(board),
        plan.identity.model,
        promptVersion,
      ],
    );
    assert.equal(updated.rowCount, 1);
    await client.query("UPDATE projects SET updated_at=now() WHERE id=$1", [
      row.project_id,
    ]);
    await client.query(
      "UPDATE workflow_runs SET generation_result=$2,updated_at=now() WHERE revision_id=$1",
      [row.revision_id, serialized],
    );
  };
}
