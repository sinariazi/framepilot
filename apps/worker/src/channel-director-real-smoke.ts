import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  AiError,
  OllamaProvider,
  type AiProvider,
  type GenerationRequest,
} from "@framepilot/ai";
import { KOKORO_ID, LocalAssetStore, WHISPER_ID } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { ChannelDirectorReceiptV1Schema } from "@framepilot/schemas";
import {
  artifactHash,
  ChannelNarrationBindingRepository,
  ChannelSceneArtifactRepository,
  createPool,
  repositories,
  WorkflowService,
} from "@framepilot/storage";
import { createChannelDirectorWorkflow } from "./channel-director-workflow.ts";
import { openDirectorJournal } from "./channel-narration-journal.ts";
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

type Reference = Awaited<
  ReturnType<ReturnType<typeof createChannelDirectorWorkflow>["issue"]>
>;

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

async function main() {
  const mode = process.argv[2];
  assert.deepEqual(process.argv.slice(2), [mode]);
  assert(mode === "--issue" || mode === "--publish" || mode === "--verify");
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
  const out = await realpath(process.env.FP060_DIRECTOR_TARGET ?? "");
  assert.equal(dirname(out), tmp);
  assert.match(basename(out), /^fp060-channel-director-real-[A-Za-z0-9]+$/);
  assert.equal((await lstat(out)).mode & 0o077, 0);
  const prior = await realpath(
    resolve(root, "tmp", "fp060-channel-local-narration-BNkgvtjM"),
  );
  const narrationKey = await privateKey(join(prior, "private-receipt.key"));
  const directorKey = await privateKey(join(out, "private-director.key"));
  const journal = join(out, "director-receipts");
  const store = await LocalAssetStore.create(join(prior, "isolated-store"));

  let mediaCalls = 0;
  let directorCalls = 0;
  let discoveries = 0;
  async function forbidMedia(): Promise<never> {
    mediaCalls++;
    throw new Error("Repeated narration generation prohibited.");
  }
  async function forbidDirector(): Promise<never> {
    directorCalls++;
    throw new Error("Repeated director inference prohibited.");
  }
  const real = new OllamaProvider({
    baseUrl: "http://127.0.0.1:11434",
    model: "qwen3:4b",
  });
  const provider: AiProvider = {
    async listModels(signal) {
      discoveries++;
      if (mode !== "--issue") return forbidDirector();
      return real.listModels(signal);
    },
    unload: forbidDirector,
    async generate<T>(input: GenerationRequest<T>) {
      if (mode !== "--issue") return forbidDirector();
      directorCalls++;
      assert(directorCalls <= 18);
      assert.equal(input.model, "qwen3:4b");
      assert.equal(input.maxAttempts, 1);
      console.log("Local director request:", directorCalls);
      try {
        return await real.generate(input);
      } catch (error) {
        console.log(
          "Local director request rejected:",
          error instanceof AiError ? error.code : "UNKNOWN",
        );
        throw error;
      }
    },
  };
  const producer = createChannelNarrationProducer({
    store,
    speech: { id: KOKORO_ID, synthesize: forbidMedia },
    captions: { id: WHISPER_ID, align: forbidMedia },
    fingerprints: forbidMedia,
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
    assertCounts(await counts(pool), mode === "--verify" ? 1 : 0);
    const legacy = await repositories(pool).revisions.get(scope.revisionId);
    assert(legacy && !legacy.storyboard && legacy.status === "draft");
    const narration = createChannelNarrationWorkflow(
      new ChannelNarrationBindingRepository(pool),
      producer,
      join(prior, "receipts"),
      narrationKey,
    );
    const bound = await narration.get(scope, narrationReceiptSha256);
    assert(bound);
    assert.equal(bound.receipt.audioAsset.sha256, audioSha256);
    assert.equal(bound.receipt.source.audioDurationMs, 25598);
    assert.equal(bound.receipt.source.durationInFrames, 768);
    assert.equal(bound.receipt.source.captions.length, 9);
    const scenes = new ChannelSceneArtifactRepository(pool);
    const workflow = createChannelDirectorWorkflow(
      narration,
      scenes,
      provider,
      journal,
      directorKey,
    );

    let reference: Reference;
    if (mode === "--issue") {
      const expectedModelDigest = process.env.FP060_MODEL_DIGEST ?? "";
      assert.match(expectedModelDigest, /^[a-f0-9]{64}$/);
      // The marker is exclusive and is never removed, even on failure.
      // No automatic reissue is permitted for this qualification directory.
      await writeFile(
        join(out, "attempt.json"),
        JSON.stringify({ expectedModelDigest, pid: process.pid }),
        { flag: "wx", mode: 0o600 },
      );
      reference = await workflow.issue(
        scope,
        request,
        { provider: "ollama" },
        expectedModelDigest,
        AbortSignal.timeout(600000),
      );
      await writeFile(
        join(out, "issue.json"),
        JSON.stringify({
          reference,
          expectedModelDigest,
          pid: process.pid,
          directorCalls,
          discoveries,
        }),
        { flag: "wx", mode: 0o600 },
      );
      assertCounts(await counts(pool), 0);
      assert.equal(discoveries, 2);
    } else {
      const issue = JSON.parse(
        await readFile(join(out, "issue.json"), "utf8"),
      ) as { reference: Reference; pid: number; directorCalls: number };
      assert.notEqual(process.pid, issue.pid);
      assert(issue.directorCalls >= 9 && issue.directorCalls <= 18);
      reference = issue.reference;
      assert.equal(reference.id, request.id);
      assert.equal(reference.narrationReceiptSha256, narrationReceiptSha256);
      const verified =
        mode === "--publish"
          ? await workflow.publish(scope, reference)
          : await workflow.verify(scope, reference);
      assert.equal(verified.directorSha256, reference.directorSha256);
      assert.equal(verified.receiptSha256, narrationReceiptSha256);
      assert.equal(hash(verified.artifact), reference.sceneSha256);
      assert.equal(
        createHash("sha256").update(verified.audio.bytes).digest("hex"),
        audioSha256,
      );
      if (mode === "--publish") {
        const repeated = await workflow.publish(scope, reference);
        assert.equal(hash(repeated.artifact), reference.sceneSha256);
      } else {
        await assert.rejects(
          workflow.verify(scope, { ...reference, sceneSha256: "0".repeat(64) }),
          /exact channel scene/,
        );
        await assert.rejects(
          createChannelDirectorWorkflow(
            narration,
            scenes,
            provider,
            journal,
            Buffer.alloc(32),
          ).verify(scope, reference),
          /authentication failed/,
        );
        await assert.rejects(
          pool.query("UPDATE channel_scene_artifacts SET artifact=artifact"),
          { code: "23514" },
        );
      }
      assert.equal(directorCalls, 0);
      assert.equal(discoveries, 0);
      assertCounts(await counts(pool), 1);
    }
    const evidence = ChannelDirectorReceiptV1Schema.parse(
      await (await openDirectorJournal(journal, directorKey)).read(
        reference.directorSha256,
      ),
    );
    assert.equal(evidence.narrationReceiptSha256, narrationReceiptSha256);
    assert.equal(evidence.artifact.source.audioSha256, audioSha256);
    assert.equal(evidence.artifact.director.decisions.length, 9);
    assert.equal(hash(evidence.artifact), reference.sceneSha256);
    assert.equal(hash(evidence), reference.directorSha256);
    if (mode === "--issue") {
      assert.equal(evidence.artifact.director.attempts, directorCalls);
      assert.equal(evidence.modelDigest, process.env.FP060_MODEL_DIGEST);
    }
    await assert.rejects(
      new WorkflowService(pool).submit(scope.revisionId, "generate-storyboard"),
      /profile-aware generation workflow/,
    );
    assert.deepEqual(
      await repositories(pool).revisions.get(scope.revisionId),
      legacy,
    );
    assert.equal(mediaCalls, 0);
    console.log(
      JSON.stringify({
        status: "verified",
        mode,
        pid: process.pid,
        ...reference,
        model: evidence.artifact.director.model,
        modelDigest: evidence.modelDigest,
        promptVersion: evidence.artifact.director.promptVersion,
        decisions: evidence.artifact.director.decisions.length,
        attempts: evidence.artifact.director.attempts,
        directorCalls,
        discoveries,
        mediaCalls,
        audioSha256,
        durationMs: evidence.artifact.source.audioDurationMs,
        frames: evidence.artifact.source.durationInFrames,
        ...(await counts(pool)),
        databaseScope: "isolated",
      }),
    );
  } finally {
    narrationKey.fill(0);
    directorKey.fill(0);
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  console.error(
    "Real director qualification failed:",
    error instanceof AiError
      ? error.code
      : error instanceof assert.AssertionError
        ? error.message
        : "Database or contract failure. Code: " +
          (/^[A-Z0-9_]{1,20}$/.test(code) ? code : "unknown"),
  );
  process.exitCode = 1;
});
