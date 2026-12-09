import assert from "node:assert/strict";
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  loadGatewayApiKey,
  reconcileMicroUsage,
  type AiProvider,
} from "@framepilot/ai";
import { KOKORO_ID, LocalAssetStore, WHISPER_ID } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  artifactHash,
  ChannelNarrationBindingRepository,
  ChannelSceneArtifactRepository,
  createPool,
  repositories,
  WorkflowService,
} from "@framepilot/storage";
import { createChannelDirectorWorkflow } from "./channel-director-workflow.ts";
import { openChannelQualityJournal } from "./channel-narration-journal.ts";
import { runChannelQualityDirector } from "./channel-quality-director.ts";
import { createChannelNarrationProducer } from "./channel-narration-producer.ts";
import { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";
import { revision } from "./channel-narration-fixture.ts";

const narrationReceiptSha256 =
  "5c17aaacb133daddb8e116ce904f6a5f85cf4a9eb146c2994094a7c82f0d6f35";
const audioSha256 =
  "da63ea0d148c64f919a1e9bb2bc5167aaa19bcdbd83fd903c02974562dfa543d";
const scope = {
  projectId: revision.projectId,
  revisionId: revision.id,
  sceneId: "retry-explanation",
};
const request = {
  id: "real-local-channel-director",
  narrationReceiptSha256,
};

async function privateKey(path: string) {
  const stat = await lstat(path);
  assert(stat.isFile() && stat.nlink === 1 && stat.size === 32);
  assert.equal(stat.mode & 0o077, 0);
  return readFile(path);
}

function hash(value: unknown) {
  return artifactHash(JSON.parse(JSON.stringify(value)));
}

async function counts(pool: ReturnType<typeof createPool>) {
  return (
    await pool.query(
      `SELECT (SELECT count(*)::int FROM channel_storyboards) AS storyboards,
       (SELECT count(*)::int FROM channel_narration_bindings) AS bindings,
       (SELECT count(*)::int FROM channel_scene_artifacts) AS scenes,
       (SELECT count(*)::int FROM assets) AS assets,
       (SELECT count(*)::int FROM jobs) AS jobs,
       (SELECT count(*)::int FROM exports) AS exports`,
    )
  ).rows[0];
}

function assertCounts(value: unknown, scenes: number) {
  assert.deepEqual(value, {
    storyboards: 1,
    bindings: 1,
    scenes,
    assets: 1,
    jobs: 0,
    exports: 0,
  });
}

const rates = {
  inputNanoUsd: 60,
  outputNanoUsd: 480,
  verifiedDate: "2026-12-09",
};
const budgetNanoUsd = 20_000_000;
const localModelDigest =
  "359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7";
const selection = {
  provider: "vercel-ai-gateway",
  model: "alibaba/qwen4-35b-a3b",
  upstream: "alibaba",
  authorized: true,
  budgetNanoUsd,
  rates,
};
type Run = Awaited<ReturnType<typeof runChannelQualityDirector>>;
type Saved = {
  sha256: string;
  evidence: Run["evidence"];
  pid: number;
};

async function main() {
  const mode = process.argv[2];
  assert.deepEqual(process.argv.slice(2), [mode]);
  assert(mode === "--local" || mode === "--hosted" || mode === "--verify");
  const role = process.env.FP060_TEST_ROLE ?? "";
  const url = new URL(process.env.FP060_TEST_DATABASE_URL ?? "");
  assert.match(role, /^fp060_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");

  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(process.env.FP060_QUALITY_TARGET ?? "");
  assert.equal(dirname(out), tmp);
  assert.equal(basename(out), "fp060-channel-quality-benchmark-v2");
  assert.equal((await lstat(out)).mode & 0o077, 0);
  const prior = await realpath(
    resolve(root, "tmp", "fp060-channel-local-narration-BNkgvtjM"),
  );
  const director = await realpath(
    resolve(root, "tmp", "fp060-channel-director-real-SLlJvJSN"),
  );
  const narrationKey = await privateKey(join(prior, "private-receipt.key"));
  const directorKey = await privateKey(join(director, "private-director.key"));
  const key = await privateKey(join(out, "private-quality.key"));
  const store = await LocalAssetStore.create(join(prior, "isolated-store"));
  let forbiddenCalls = 0;
  async function forbidden(): Promise<never> {
    forbiddenCalls++;
    throw new Error("Repeated media or legacy inference prohibited.");
  }
  const provider: AiProvider = {
    listModels: forbidden,
    unload: forbidden,
    generate: forbidden,
  };
  const producer = createChannelNarrationProducer({
    store,
    speech: { id: KOKORO_ID, synthesize: forbidden },
    captions: { id: WHISPER_ID, align: forbidden },
    fingerprints: forbidden,
  });
  const pool = createPool(url.toString());
  try {
    assert.deepEqual(
      (
        await pool.query(
          "SELECT current_database() AS name,current_user AS role",
        )
      ).rows,
      [{ name: role, role }],
    );
    const ledger = await pool.query<{ version: number }>(
      "SELECT version FROM framepilot_migrations ORDER BY version",
    );
    assert.deepEqual(
      ledger.rows.map((row) => row.version),
      Array.from({ length: 22 }, (_, i) => i + 1),
    );
    assertCounts(await counts(pool), 1);
    const legacy = await repositories(pool).revisions.get(scope.revisionId);
    assert(legacy && !legacy.storyboard && legacy.status === "draft");
    const narration = createChannelNarrationWorkflow(
      new ChannelNarrationBindingRepository(pool),
      producer,
      join(prior, "receipts"),
      narrationKey,
    );
    const workflow = createChannelDirectorWorkflow(
      narration,
      new ChannelSceneArtifactRepository(pool),
      provider,
      join(director, "director-receipts"),
      directorKey,
    );
    const baseline = await workflow.verify(scope, {
      ...request,
      sceneSha256:
        "c9a570f12060f6fd4056b388228aa391c6780fffc3d503a580ac2999b5105c25",
      directorSha256:
        "ccf2119560cdd335521f1538fd8db281066d4dc78ca146aca41f1a1ec0534a9c",
    });
    const bound = await narration.get(scope, narrationReceiptSha256);
    assert(bound);
    assert.equal(bound.receipt.source.audioSha256, audioSha256);
    assert.equal(bound.receipt.source.audioDurationMs, 25598);
    assert.equal(bound.receipt.source.captions.length, 9);
    assert.deepEqual(baseline.artifact.source, bound.receipt.source);

    async function readRun(name: "local" | "hosted") {
      const dir = join(out, name);
      const saved = JSON.parse(
        await readFile(join(dir, "result.json"), "utf8"),
      ) as Saved;
      const journal = await openChannelQualityJournal(dir, key);
      const evidence = await journal.read(saved.sha256);
      assert.deepEqual(evidence, saved.evidence);
      assert.equal(hash(evidence), saved.sha256);
      const run = saved.evidence;
      assert.equal(run.kind, "channel-quality-run");
      assert.equal(run.result.version, "channel-quality-director-1.1.0");
      assert.equal(run.identity.narrationReceiptSha256, narrationReceiptSha256);
      assert.equal(run.identity.revisionSha256, bound!.receipt.revisionSha256);
      assert.equal(run.identity.profileSha256, bound!.receipt.profileSha256);
      assert.equal(run.identity.projectId, scope.projectId);
      assert.equal(run.identity.revisionId, scope.revisionId);
      assert.equal(run.identity.sceneId, scope.sceneId);
      assert.equal(
        run.identity.mode,
        name === "local" ? "local-only" : "hosted-first",
      );
      assert.equal(run.result.candidates.length, run.candidateSha256s.length);
      assert(run.result.candidates.length >= 1);
      assert(run.result.candidates.length <= (name === "local" ? 1 : 2));
      for (const [index, digest] of run.candidateSha256s.entries()) {
        const candidate = (await journal.read(digest)) as {
          kind: string;
          identity: unknown;
          index: number;
          candidate: unknown;
          usage: unknown[];
        };
        assert.equal(candidate.kind, "channel-quality-candidate");
        assert.deepEqual(candidate.identity, run.identity);
        assert.equal(candidate.index, index);
        assert.deepEqual(candidate.candidate, run.result.candidates[index]);
        assert.deepEqual(
          candidate.usage,
          run.usage.slice(0, candidate.usage.length),
        );
      }
      if (name === "hosted") {
        assert.deepEqual(run.identity.selection, selection);
        const usage = await readFile(join(dir, "quality-usage.jsonl"), "utf8");
        const accounted = reconcileMicroUsage(usage, rates, budgetNanoUsd);
        assert.deepEqual(
          usage
            .trimEnd()
            .split("\n")
            .map((line) => JSON.parse(line)),
          run.usage,
        );
        assert(accounted.requests >= 1 && accounted.requests <= 4);
        assert.equal(accounted.requests, run.summary.requests);
        assert.equal(accounted.reservedNanoUsd, run.summary.reservedNanoUsd);
        assert.equal(
          accounted.estimatedNanoUsd,
          run.summary.estimatedReportedUsageNanoUsd,
        );
        assert.equal(run.summary.unknownRequests, 0);
        assert.equal(run.summary.blocked, false);
      } else {
        assert.equal(run.identity.localModelDigest, localModelDigest);
        assert.equal(run.summary, null);
        assert.deepEqual(run.usage, []);
      }
      return saved;
    }

    if (mode === "--verify") {
      const local = await readRun("local");
      const hosted = await readRun("hosted");
      assert.equal(new Set([local.pid, hosted.pid, process.pid]).size, 3);
      await writeFile(
        join(out, "comparison.json"),
        JSON.stringify(
          {
            version: 1,
            baseline: baseline.artifact,
            local: local.evidence,
            hosted: hosted.evidence,
            localSha256: local.sha256,
            hostedSha256: hosted.sha256,
            editorialApproval: false,
          },
          null,
          2,
        ) + "\n",
        { flag: "wx", mode: 0o600 },
      );
      console.log("Both authenticated runs: VERIFIED");
      console.log("Local status:", local.evidence.result.status);
      console.log("Hosted status:", hosted.evidence.result.status);
      console.log("Hosted usage:", JSON.stringify(hosted.evidence.summary));
    } else {
      const name = mode === "--local" ? "local" : "hosted";
      if (name === "hosted") {
        assert.equal(process.env.FP060_ALLOW_PAID_COMPARISON, "v2-0.02-usd");
        await readRun("local");
      }
      const result = await runChannelQualityDirector({
        narration,
        scope,
        narrationReceiptSha256,
        mode: name === "local" ? "local-only" : "hosted-first",
        ...(name === "local"
          ? { localModelDigest }
          : { selection, apiKey: loadGatewayApiKey(root) }),
        directory: join(out, name),
        key,
      });
      await writeFile(
        join(out, name, "result.json"),
        JSON.stringify({
          sha256: result.sha256,
          evidence: result.evidence,
          pid: process.pid,
        }),
        { flag: "wx", mode: 0o600 },
      );
      await readRun(name);
      console.log("Run:", name, result.result.status, result.sha256);
      console.log(
        "Candidate diagnostics:",
        JSON.stringify(
          result.result.candidates.map((candidate) => ({
            status: candidate.status,
            reasons: candidate.reasons,
            failure: candidate.failure ?? null,
          })),
        ),
      );
    }
    await assert.rejects(
      new WorkflowService(pool).submit(scope.revisionId, "generate-storyboard"),
      /profile-aware generation workflow/,
    );
    assert.deepEqual(
      await repositories(pool).revisions.get(scope.revisionId),
      legacy,
    );
    assertCounts(await counts(pool), 1);
    assert.equal(forbiddenCalls, 0);
    console.log("Original scene and narration: PRESERVED");
    console.log("New media calls, jobs and exports: NONE");
  } finally {
    narrationKey.fill(0);
    directorKey.fill(0);
    key.fill(0);
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  console.error(
    "Quality comparison stopped:",
    /^[A-Z0-9_]{1,30}$/.test(code) ? code : "Contract or verification failure",
  );
  process.exitCode = 1;
});
