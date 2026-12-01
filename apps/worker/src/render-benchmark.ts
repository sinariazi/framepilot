import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  IdSchema,
  VideoManifestSchema,
  narratedRenderDeadlines,
} from "@framepilot/schemas";
import {
  createPool,
  manifestHash,
  repositories,
  testDatabaseUrl,
  WorkflowService,
} from "@framepilot/storage";
import {
  attemptPaths,
  fingerprintExport,
  prepareAttempt,
  verifyExport,
} from "./export-artifacts.ts";
import { runSupervised } from "./process-supervisor.ts";
import { startBenchmark } from "../../studio/scripts/benchmark-metrics.ts";

const controller = new AbortController();
const abort = () => controller.abort();
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
function log(event: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ event, ...fields }));
}

async function main() {
  const [exportArg, expectedHash, ...extra] = process.argv.slice(2);
  if (!expectedHash || !/^[a-f0-9]{64}$/.test(expectedHash) || extra.length)
    throw new Error("Expected export ID and canonical manifest SHA-256.");
  const exportId = IdSchema.parse(exportArg);
  const root = findWorkspaceRoot();
  const config = loadRuntimeConfig();
  if (!config.databaseUrl) throw new Error("Missing database configuration.");
  const pool = createPool(
    testDatabaseUrl(config.databaseUrl, {
      allowCompose: process.env.FRAMEPILOT_ALLOW_COMPOSE_TEST_DB === "1",
    }),
  );
  const source = attemptPaths(root, config.dataDir, exportId).target;
  const { record, original, content, rawHash } = await (async () => {
    try {
      assert.equal(
        (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
        "framepilot_test",
      );
      const repo = repositories(pool);
      const record = await repo.exports.get(exportId);
      assert.ok(record, "Test export not found.");
      const project = await repo.projects.get(record.manifest.projectId);
      assert.ok(
        project?.title.startsWith("Real HTTP acceptance "),
        "Expected a dedicated acceptance project.",
      );
      assert.equal(record.manifestSha256, expectedHash);
      assert.equal(manifestHash(record.manifest), expectedHash);
      assert.equal(record.relativePath, "exports/" + exportId + "/video.mp4");
      const metadata = await new WorkflowService(pool).renderAttempts.metadata(
        exportId,
      );
      assert.ok(metadata, "Verified source metadata missing.");
      assert.equal(metadata.manifestSha256, expectedHash);
      const original = await fingerprintExport(source, controller.signal);
      assert.deepEqual(original, metadata.files);
      const expected = original["manifest.json"];
      assert.ok(expected);
      const manifestPath = resolve(source, "manifest.json");
      const stat = await lstat(manifestPath);
      assert.ok(
        stat.isFile() &&
          !stat.isSymbolicLink() &&
          stat.size === expected.sizeBytes &&
          stat.size <= 2 * 1024 * 1024,
      );
      // The source is a trusted, already fingerprinted local export. Recheck
      // the exact bytes that will be passed to the existing renderer.
      const content = await readFile(manifestPath);
      const rawHash = hash(content);
      assert.equal(content.length, expected.sizeBytes);
      assert.equal(rawHash, expected.sha256);
      const manifest = VideoManifestSchema.parse(
        JSON.parse(content.toString("utf8")) as unknown,
      );
      assert.equal(manifestHash(manifest), expectedHash);
      return { record, original, content, rawHash };
    } finally {
      await pool.end();
    }
  })();

  const trialId = randomUUID();
  const paths = attemptPaths(root, config.dataDir, trialId);
  // Only allocate a unique CLI staging directory. Never register or publish a
  // production/test job, and never write to the source export directory.
  await prepareAttempt(paths);
  const inputDir = resolve(paths.directory, "audio-manifests");
  await mkdir(inputDir, { mode: 0o700 });
  await writeFile(resolve(inputDir, rawHash + ".json"), content, {
    flag: "wx",
    mode: 0o600,
  });
  const output = resolve(
    paths.directory,
    "narrated-exports",
    rawHash + "-burned-in",
  );
  log("benchmark.render.start", {
    trialId,
    sourceExportId: exportId,
    manifestSha256: expectedHash,
    manifestFileSha256: rawHash,
    renderConcurrency: config.renderConcurrency,
    frames: record.manifest.durationInFrames,
  });
  let stage = "real render";
  let verified = false;
  const benchmark = await startBenchmark(
    config.dataDir,
    () => stage,
    "render-only",
  );
  try {
    await runSupervised(
      process.execPath,
      [
        "--import",
        "tsx",
        resolve(root, "apps", "cli", "src", "render-worker.ts"),
        trialId,
        rawHash,
        record.manifest.id,
        record.manifest.projectId,
        record.manifest.revisionId,
      ],
      {
        cwd: resolve(root, "apps", "worker"),
        signal: controller.signal,
        timeoutMs: narratedRenderDeadlines(record.manifest.durationInFrames)
          .supervisorMs,
      },
    );
    stage = "verify render";
    const result = await verifyExport(
      output,
      record.manifest,
      expectedHash,
      config,
      controller.signal,
    );
    for (const name of [
      "manifest.json",
      "render-props.json",
      "captions.srt",
      "captions.vtt",
    ])
      assert.deepEqual(result.files[name], original[name]);
    assert.deepEqual(
      await fingerprintExport(source, controller.signal),
      original,
    );
    verified = true;
    log("benchmark.render.result", {
      status: "verified",
      trialId,
      sourceExportId: exportId,
      manifestSha256: expectedHash,
      manifestFileSha256: rawHash,
      renderConcurrency: config.renderConcurrency,
      video: result.video,
      renderElapsedMs: result.renderElapsedMs,
      decodedPeakDbfs: result.decodedPeakDbfs,
      exportBytes: Object.values(result.files).reduce(
        (sum, file) => sum + file.sizeBytes,
        0,
      ),
      files: result.files,
      output,
    });
  } finally {
    log("benchmark.summary", await benchmark.finish(verified));
  }
}

process.once("SIGINT", abort);
process.once("SIGTERM", abort);
main()
  .catch(() => {
    log("benchmark.render.failed", {
      status: "failed",
      reason:
        "Check preflight, available resources and prior benchmark events.",
    });
    process.exitCode = 1;
  })
  .finally(() => {
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
  });
