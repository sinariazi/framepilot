import assert from "node:assert/strict";
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { AiProvider } from "@framepilot/ai";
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
import { createChannelVideoAssembly } from "./channel-video-assembly.ts";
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

async function main() {
  const mode = process.argv[2];
  assert.deepEqual(process.argv.slice(2), [mode]);
  assert(mode === "--review" || mode === "--recover-review");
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
  const out = await realpath(process.env.FP060_ASSEMBLY_TARGET ?? "");
  assert.equal(dirname(out), tmp);
  assert.match(basename(out), /^fp060-channel-assembly-[A-Za-z0-9]+$/);
  assert.equal((await lstat(out)).mode & 0o077, 0);
  const prior = await realpath(
    resolve(root, "tmp", "fp060-channel-local-narration-BNkgvtjM"),
  );
  const director = await realpath(
    resolve(root, "tmp", "fp060-channel-director-real-SLlJvJSN"),
  );
  const narrationKey = await privateKey(join(prior, "private-receipt.key"));
  const directorKey = await privateKey(join(director, "private-director.key"));
  const approvalKey = await privateKey(join(out, "private-approval.key"));
  const store = await LocalAssetStore.create(join(prior, "isolated-store"));
  let providerCalls = 0;
  async function forbidden(): Promise<never> {
    providerCalls++;
    throw new Error("New provider execution prohibited.");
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
    const boards = new ChannelNarrationBindingRepository(pool);
    const narration = createChannelNarrationWorkflow(
      boards,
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
    const assembly = createChannelVideoAssembly(
      boards,
      workflow,
      join(out, "approval-receipts"),
      approvalKey,
    );
    const references = [
      {
        ...request,
        sceneId: scope.sceneId,
        sceneSha256:
          "c9a570f12060f6fd4056b388228aa391c6780fffc3d503a580ac2999b5105c25",
        directorSha256:
          "ccf2119560cdd335521f1538fd8db281066d4dc78ca146aca41f1a1ec0534a9c",
      },
    ];
    const videoScope = {
      projectId: scope.projectId,
      revisionId: scope.revisionId,
    };
    const prepared = await assembly.prepare(
      videoScope,
      references,
      "burned-in",
    );
    const { manifest, sha256 } = prepared;
    assert.equal(manifest.durationInFrames, 768);
    assert.equal(manifest.totalAudioSamples, 614400);
    assert.equal(manifest.scenes.length, 1);
    const entry = manifest.scenes[0]!;
    assert.equal(entry.startFrame, 0);
    assert.equal(entry.audioSha256, audioSha256);
    assert.equal(entry.audioStartSample, 0);
    assert.equal(entry.audioSamples + entry.silenceSamples, 614400);
    assert.equal(Math.ceil((entry.audioSamples * 1000) / 24000), 25598);
    assert.equal(hash(manifest), sha256);
    await assert.rejects(
      assembly.prepare(videoScope, [], "burned-in"),
      /complete ordered/i,
    );
    await assert.rejects(
      assembly.approve(
        videoScope,
        references,
        "sidecar",
        sha256,
        "qualification-operator",
      ),
      /reviewed channel video fingerprint/i,
    );
    // This real-media qualification is review-only. Do not issue an actual
    // approval until an operator has inspected the rendered content.
    if (mode === "--review") {
      await writeFile(
        join(out, "review.json"),
        JSON.stringify({ ...prepared, pid: process.pid }, null, 2) + "\n",
        { flag: "wx", mode: 0o600 },
      );
    } else {
      const earlier = JSON.parse(
        await readFile(join(out, "review.json"), "utf8"),
      ) as typeof prepared & { pid: number };
      assert.notEqual(process.pid, earlier.pid);
      assert.equal(earlier.sha256, sha256);
      assert.deepEqual(earlier.manifest, manifest);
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
    assert.equal(providerCalls, 0);
    console.log(
      JSON.stringify({
        status: "verified",
        mode,
        pid: process.pid,
        manifestSha256: sha256,
        frames: manifest.durationInFrames,
        audioSamples: entry.audioSamples,
        silenceSamples: entry.silenceSamples,
        totalAudioSamples: manifest.totalAudioSamples,
        providerCalls,
        editorialApprovalIssued: false,
        ...(await counts(pool)),
        databaseScope: "isolated",
      }),
    );
  } finally {
    narrationKey.fill(0);
    directorKey.fill(0);
    approvalKey.fill(0);
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  console.error(
    "Channel video review qualification failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "Database or contract failure. Code: " +
          (/^[A-Z0-9_]{1,20}$/.test(code) ? code : "unknown"),
  );
  process.exitCode = 1;
});
