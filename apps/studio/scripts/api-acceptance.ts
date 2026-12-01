import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { startBenchmark } from "./benchmark-metrics.ts";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  createPool,
  migrate,
  repositories,
  testDatabaseUrl,
} from "@framepilot/storage";
import {
  AssetDetailResponseSchema,
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
  IdSchema,
  ExportDetailResponseSchema,
  ExportFileNameSchema,
  FrozenManifestResponseSchema,
  JobDetailResponseSchema,
  JobEventsResponseSchema,
  ProjectDetailResponseSchema,
  RevisionDetailResponseSchema,
  RevisionStateResponseSchema,
  SubmitJobResponseSchema,
  type SubmitJobRequest,
  type FileFingerprint,
} from "@framepilot/schemas";

const shutdown = new AbortController();
type ManagedChild = {
  child: ChildProcess;
  ended: Promise<void>;
  finished: boolean;
};
const children = new Set<ManagedChild>();
let stage = "preflight";
let benchmark: Awaited<ReturnType<typeof startBenchmark>> | undefined;
let acceptanceVerified = false;
function log(event: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ event, ...fields }));
}
function childStart(
  cwd: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): ManagedChild {
  shutdown.signal.throwIfAborted();
  const child = spawn(process.execPath, args, {
    cwd,
    env,
    stdio: ["ignore", "inherit", "inherit"],
    detached: true,
  });
  const item: ManagedChild = {
    child,
    finished: false,
    ended: Promise.resolve(),
  };
  item.ended = new Promise<void>((done) => {
    const finish = () => {
      item.finished = true;
      done();
    };
    child.once("exit", finish);
    child.once("error", finish);
  });
  children.add(item);
  return item;
}
async function stop(item: ManagedChild | undefined) {
  if (!item) return;
  if (!item.finished) {
    item.child.kill("SIGTERM");
    await Promise.race([item.ended, sleep(15000, undefined, { ref: false })]);
    if (!item.finished) {
      item.child.kill("SIGKILL");
      await Promise.race([item.ended, sleep(5000, undefined, { ref: false })]);
    }
  }
  if (!item.finished) throw new Error("Child process did not exit.");
  children.delete(item);
}
async function freePort(): Promise<number> {
  const server = createServer();
  try {
    await new Promise<void>((done, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", done);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("No loopback port.");
    return address.port;
  } finally {
    if (server.listening)
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
  }
}
async function checkedBytes(response: Response, expected: FileFingerprint) {
  // Next.js may stream a response without a Content-Length header. If it
  // supplies a length, it must match; always check received bytes and SHA-256.
  const length = response.headers.get("content-length");
  if (length !== null)
    assert.equal(
      length,
      String(expected.sizeBytes),
      "HTTP file Content-Length mismatch",
    );
  assert.equal(
    response.headers.get("etag"),
    '"' + expected.sha256 + '"',
    "HTTP file ETag mismatch",
  );
  assert.ok(response.body, "HTTP file response body missing");
  const reader = response.body.getReader();
  const hash = createHash("sha256");
  let size = 0;
  const prefix = Buffer.alloc(Math.min(64, expected.sizeBytes));
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      assert.ok(
        size + value.byteLength <= expected.sizeBytes,
        "HTTP file exceeds registered size",
      );
      if (size < prefix.length)
        prefix.set(value.subarray(0, prefix.length - size), size);
      hash.update(value);
      size += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  assert.equal(size, expected.sizeBytes, "HTTP file byte count mismatch");
  assert.equal(
    hash.digest("hex"),
    expected.sha256,
    "HTTP file SHA-256 mismatch",
  );
  return prefix;
}
async function main() {
  const args = process.argv.slice(2);
  const resume =
    args[0] === "--resume-prepared" && args.length === 2
      ? IdSchema.parse(args[1])
      : undefined;
  if (args.length && !resume) throw new Error("Invalid acceptance arguments.");
  const root = findWorkspaceRoot(),
    config = loadRuntimeConfig();
  if (!config.databaseUrl) throw new Error("Missing database configuration.");
  const testUrl = testDatabaseUrl(config.databaseUrl, {
    allowCompose: process.env.FRAMEPILOT_ALLOW_COMPOSE_TEST_DB === "1",
  });
  if (process.env.FRAMEPILOT_BENCHMARK === "1") {
    if (resume)
      throw new Error("Benchmark requires a fresh acceptance project.");
    benchmark = await startBenchmark(config.dataDir, () => stage);
  }
  const pool = createPool(testUrl);
  let studio: ManagedChild | undefined, worker: ManagedChild | undefined;
  try {
    assert.equal(
      (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
      "framepilot_test",
    );
    const applied = await migrate(pool);
    assert.deepEqual(await migrate(pool), []);
    // A unique readback sentinel proves the HTTP server points at the test database
    // before the first HTTP mutation. Never print the database URL or env.
    const marker = await repositories(pool).projects.create(
      "API acceptance database marker " + randomUUID(),
    );
    const port = await freePort();
    const origin = "http://127.0.0.1:" + port;
    const base = origin + "/api/v1/";
    const studioDir = resolve(root, "apps", "studio");
    const workerDir = resolve(root, "apps", "worker");
    const sharedEnv = { ...process.env, FRAMEPILOT_DATA_DIR: config.dataDir };
    async function request(
      path: string,
      status: number,
      init: RequestInit = {},
    ) {
      const headers = new Headers(init.headers);
      headers.set("Origin", origin);
      // The acceptance check compares exact on-disk bytes and uncompressed length.
      headers.set("Accept-Encoding", "identity");
      const response = await fetch(base + path, {
        ...init,
        headers,
        redirect: "error",
        signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(60000)]),
      });
      if (response.status !== status) {
        await response.body?.cancel().catch(() => {});
        throw new Error(
          `${init.method ?? "GET"} ${path}: expected ${status}, received ${response.status}`,
        );
      }
      assert.equal(
        response.headers.get("cache-control"),
        "no-store",
        "HTTP Cache-Control mismatch",
      );
      return response;
    }
    async function json(path: string, status = 200, init: RequestInit = {}) {
      return (await request(path, status, init)).json();
    }
    const body = (value: unknown, method = "POST"): RequestInit => ({
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    async function startStudio() {
      studio = childStart(
        studioDir,
        [
          resolve(studioDir, "node_modules", "next", "dist", "bin", "next"),
          "start",
          "--hostname",
          "127.0.0.1",
          "--port",
          String(port),
        ],
        { ...sharedEnv, DATABASE_URL: testUrl },
      );
      const end = Date.now() + 30000;
      for (;;) {
        shutdown.signal.throwIfAborted();
        if (studio.finished || Date.now() >= end)
          throw new Error("Studio startup failed.");
        try {
          const response = await fetch(base + "projects/" + marker.id, {
            signal: AbortSignal.any([
              shutdown.signal,
              AbortSignal.timeout(2000),
            ]),
          });
          if (response.status === 200) {
            const found = ProjectDetailResponseSchema.parse(
              await response.json(),
            );
            assert.equal(found.project.id, marker.id);
            assert.equal(found.project.title, marker.title);
            break;
          }
          await response.body?.cancel().catch(() => {});
        } catch {
          // Startup may not yet be listening.
        }
        await sleep(250, undefined, { signal: shutdown.signal });
      }
      if (studio.finished) throw new Error("Studio exited.");
      log("api.ready", { origin, database: "framepilot_test" });
    }
    function startWorker(projectId: string) {
      worker = childStart(
        workerDir,
        [
          "--import",
          "tsx",
          resolve(workerDir, "src", "index.ts"),
          "--test-workflow",
          projectId,
        ],
        { ...sharedEnv, DATABASE_URL: config.databaseUrl! },
      );
    }
    async function waitJob(jobId: string) {
      const end = Date.now() + 30 * 60 * 1000;
      let last = "";
      for (;;) {
        shutdown.signal.throwIfAborted();
        if (!worker || worker.finished)
          throw new Error("Workflow worker exited.");
        const job = JobDetailResponseSchema.parse(await json("jobs/" + jobId));
        const key = [job.status, job.attempt, job.progress, job.errorCode].join(
          ":",
        );
        if (key !== last) {
          log("api.job", {
            jobId,
            kind: job.kind,
            status: job.status,
            attempt: job.attempt,
            progress: job.progress,
            errorCode: job.errorCode,
          });
          last = key;
        }
        if (job.status === "completed") {
          assert.equal(job.progress, 100);
          const events = JobEventsResponseSchema.parse(
            await json("jobs/" + jobId + "/events"),
          );
          assert.equal(events.events[0]?.event, "queued");
          assert.equal(events.events.at(-1)?.event, "completed");
          benchmark?.recordJob(job.kind, events.events);
          return job;
        }
        if (job.status === "cancelled" || job.status === "failed")
          throw new Error(
            "Stage ended unsuccessfully: " + (job.errorCode ?? job.status),
          );
        if (Date.now() >= end)
          throw new Error("Stage polling deadline exceeded.");
        await sleep(1000, undefined, { signal: shutdown.signal });
      }
    }
    stage = "HTTP create and validation";
    await startStudio();
    const brief = JSON.parse(
      await readFile(resolve(root, "examples", "creative-brief.json"), "utf8"),
    );
    const theme = JSON.parse(
      await readFile(resolve(root, "examples", "theme.json"), "utf8"),
    );
    const input = CreateProjectRequestSchema.parse({
      title: "Real HTTP acceptance " + new Date().toISOString(),
      brief,
      theme,
    });
    await json("projects?limit=101", 400);
    await json("projects/missing-acceptance-project", 404);
    await json("projects", 400, body({ ...input, unexpected: true }));
    const blocked = await fetch(base + "projects", {
      headers: { Origin: "http://example.com" },
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(blocked.status, 403);
    await blocked.body?.cancel();
    let projectId: string, revisionId: string;
    let cancelledJobId: string, generationJobId: string, mediaJobId: string;
    let priorFailedRenderJobId: string | undefined;
    if (resume) {
      stage = "resume prepared revision";
      const saved = RevisionDetailResponseSchema.parse(
        await json("revisions/" + resume),
      );
      const project = ProjectDetailResponseSchema.parse(
        await json("projects/" + saved.revision.projectId),
      );
      assert.ok(
        project.project.title.startsWith("Real HTTP acceptance "),
        "Resume requires a dedicated acceptance project",
      );
      assert.equal(
        saved.revision.status,
        "approved",
        "Resume requires approved revision",
      );
      assert.equal(
        saved.generation?.status,
        "completed",
        "Resume requires completed generation",
      );
      assert.equal(
        saved.media?.status,
        "completed",
        "Resume requires completed media",
      );
      assert.ok(
        saved.manifestId && saved.revision.storyboard && saved.provenance.model,
        "Resume requires frozen narrated storyboard",
      );
      assert.ok(
        !saved.exportId && (!saved.render || saved.render.status === "failed"),
        "Resume requires no export and either no render or a failed render",
      );
      if (saved.render) {
        const prior = JobDetailResponseSchema.parse(
          await json("jobs/" + saved.render.id),
        );
        assert.equal(prior.status, "failed", "Prior render must be terminal");
        assert.equal(prior.revisionId, saved.revision.id);
        assert.equal(prior.kind, "render");
        priorFailedRenderJobId = prior.id;
      }
      projectId = saved.revision.projectId;
      revisionId = saved.revision.id;
      generationJobId = saved.generation!.id;
      mediaJobId = saved.media!.id;
      const cancelled = await pool.query<{ id: string }>(
        "SELECT j.id FROM jobs j JOIN workflow_jobs w ON w.job_id=j.id WHERE w.revision_id=$1 AND j.kind='generate-storyboard' AND j.status='cancelled' AND j.attempt=0 ORDER BY j.created_at LIMIT 1",
        [revisionId],
      );
      assert.ok(cancelled.rows[0], "Resume requires prior queued cancellation");
      cancelledJobId = cancelled.rows[0]!.id;
      assert.equal(
        JobDetailResponseSchema.parse(await json("jobs/" + cancelledJobId))
          .status,
        "cancelled",
        "Prior cancellation readback",
      );
      for (const jobId of [generationJobId, mediaJobId]) {
        const job = JobDetailResponseSchema.parse(await json("jobs/" + jobId));
        assert.equal(job.status, "completed", "Prior completed job readback");
        assert.equal(job.progress, 100, "Prior completed progress");
        const events = JobEventsResponseSchema.parse(
          await json("jobs/" + jobId + "/events"),
        );
        assert.equal(
          events.events.at(-1)?.event,
          "completed",
          "Prior completed event",
        );
      }
      log("api.resume", {
        projectId,
        revisionId,
        cancelledJobId,
        generationJobId,
        mediaJobId,
        priorFailedRenderJobId,
      });
    } else {
      const created = CreateProjectResponseSchema.parse(
        await json("projects", 201, body(input)),
      );
      projectId = created.projectId;
      revisionId = created.revisionId;
      assert.ok(await repositories(pool).projects.get(projectId));
      log("api.project", created);
      const rp = "revisions/" + revisionId;
      const submit = async (kind: SubmitJobRequest["kind"]) =>
        SubmitJobResponseSchema.parse(
          await json(rp + "/jobs", 202, body({ kind })),
        );
      await json(rp + "/approve", 409, body({ expectedVersion: 1 }));
      await json(rp + "/jobs", 409, body({ kind: "render" }));
      const cancelled = await submit("generate-storyboard");
      cancelledJobId = cancelled.jobId;
      assert.equal(
        JobDetailResponseSchema.parse(
          await json("jobs/" + cancelledJobId + "/cancel", 200, body({})),
        ).status,
        "cancelled",
      );
      const generation = await submit("generate-storyboard");
      generationJobId = generation.jobId;
      await json(rp + "/jobs", 409, body({ kind: "generate-storyboard" }));
      stage = "real generation";
      startWorker(projectId);
      await waitJob(generationJobId);
      const generated = RevisionDetailResponseSchema.parse(await json(rp));
      assert.ok(generated.revision.storyboard);
      assert.ok(generated.provenance.model);
      const storyboard = generated.revision.storyboard;
      log("api.generated", {
        revisionId,
        editVersion: generated.editVersion,
        sceneCount: storyboard.scenes.length,
        model: generated.provenance.model,
      });
      stage = "HTTP edit and approval";
      const edited = RevisionStateResponseSchema.parse(
        await json(
          rp,
          200,
          body(
            {
              expectedVersion: generated.editVersion,
              storyboard: {
                ...storyboard,
                title: "HTTP acceptance: small daily habits",
              },
            },
            "PATCH",
          ),
        ),
      );
      await json(
        rp,
        409,
        body({ expectedVersion: generated.editVersion, storyboard }, "PATCH"),
      );
      const approved = RevisionStateResponseSchema.parse(
        await json(
          rp + "/approve",
          200,
          body({ expectedVersion: edited.editVersion }),
        ),
      );
      assert.equal(approved.revision.status, "approved");
      await json(
        rp,
        409,
        body({ expectedVersion: approved.editVersion, storyboard }, "PATCH"),
      );
      stage = "restart worker and prepare real media";
      await stop(worker);
      worker = undefined;
      const media = await submit("prepare-media");
      mediaJobId = media.jobId;
      startWorker(projectId);
      await waitJob(mediaJobId);
    }
    const rp = "revisions/" + revisionId;
    const getRevision = async () =>
      RevisionDetailResponseSchema.parse(await json(rp));
    const submit = async (kind: SubmitJobRequest["kind"]) =>
      SubmitJobResponseSchema.parse(
        await json(rp + "/jobs", 202, body({ kind })),
      );
    stage = "prepared revision readback";
    const prepared = await getRevision();
    assert.ok(prepared.revision.storyboard, "Prepared storyboard missing");
    assert.equal(
      prepared.revision.status,
      "approved",
      "Prepared revision not approved",
    );
    assert.equal(
      prepared.preparedScenes,
      prepared.revision.storyboard.scenes.length,
      "Prepared scene count mismatch",
    );
    stage = "frozen manifest readback";
    const frozen = FrozenManifestResponseSchema.parse(
      await json(rp + "/manifest"),
    );
    assert.equal(
      frozen.manifest.id,
      prepared.manifestId,
      "Frozen manifest ID mismatch",
    );
    assert.equal(
      frozen.manifest.revisionId,
      revisionId,
      "Frozen revision ID mismatch",
    );
    assert.deepEqual(
      frozen.manifest.scenes.map((entry) => entry.scene),
      prepared.revision.storyboard.scenes,
      "Frozen storyboard scene mismatch",
    );
    assert.ok(
      frozen.manifest.scenes.every(
        (entry) => entry.audioAssetId && entry.captions.length,
      ),
      "Frozen narration or captions missing",
    );
    let assetCount = 0;
    for (const asset of frozen.manifest.assets) {
      stage = "asset metadata " + asset.id;
      assert.deepEqual(
        AssetDetailResponseSchema.parse(await json("assets/" + asset.id)),
        asset,
        "Asset metadata mismatch",
      );
      stage = "asset HTTP bytes " + asset.id;
      const response = await request("assets/" + asset.id + "/content", 200);
      assert.equal(
        response.headers.get("content-type"),
        asset.mimeType,
        "Asset Content-Type mismatch",
      );
      log("api.asset.headers", {
        assetId: asset.id,
        contentLength: response.headers.get("content-length"),
        expectedLength: asset.sizeBytes,
        contentEncoding: response.headers.get("content-encoding"),
        etag: response.headers.get("etag"),
        expectedEtag: '"' + asset.sha256 + '"',
      });
      await checkedBytes(response, asset);
      assetCount++;
    }
    assert.ok(assetCount > 0);
    log("api.media", {
      manifestId: frozen.manifest.id,
      manifestSha256: frozen.sha256,
      preparedScenes: prepared.preparedScenes,
      assetCount,
    });
    stage = "real render";
    if (!worker) startWorker(projectId);
    const render = await submit("render");
    if (priorFailedRenderJobId)
      assert.notEqual(render.jobId, priorFailedRenderJobId);
    await waitJob(render.jobId);
    if (priorFailedRenderJobId) {
      const prior = JobDetailResponseSchema.parse(
        await json("jobs/" + priorFailedRenderJobId),
      );
      assert.equal(prior.status, "failed", "Prior failed render changed");
    }
    const completed = await getRevision();
    assert.ok(completed.exportId);
    const exportId = completed.exportId;
    const ep = "exports/" + exportId;
    const output = ExportDetailResponseSchema.parse(await json(ep));
    assert.ok(output.artifacts);
    assert.equal(output.jobId, render.jobId);
    assert.equal(output.manifestSha256, frozen.sha256);
    assert.deepEqual(output.manifest, frozen.manifest);
    const artifacts = output.artifacts;
    assert.equal(artifacts.video.codec, "h264");
    assert.equal(artifacts.video.audioCodec, "aac");
    assert.equal(artifacts.video.frames, frozen.manifest.durationInFrames);
    assert.equal(artifacts.video.width, frozen.manifest.format.width);
    assert.equal(artifacts.video.height, frozen.manifest.format.height);
    assert.equal(artifacts.video.fps, frozen.manifest.format.fps);
    stage = "HTTP file integrity";
    let videoPrefix: Buffer | undefined;
    for (const name of ExportFileNameSchema.options) {
      stage = "HTTP export file " + name;
      const response = await request(ep + "/files/" + name, 200);
      const prefix = await checkedBytes(response, artifacts.files[name]);
      if (name === "video.mp4") {
        videoPrefix = prefix;
        assert.equal(response.headers.get("content-type"), "video/mp4");
      }
      log("api.file", { name, ...artifacts.files[name] });
    }
    assert.ok(videoPrefix && videoPrefix.length === 64);
    const videoPath = ep + "/files/video.mp4";
    const ranged = await request(videoPath, 206, {
      headers: { Range: "bytes=0-63" },
    });
    assert.equal(
      ranged.headers.get("content-range"),
      "bytes 0-63/" + artifacts.files["video.mp4"].sizeBytes,
    );
    const rangeLength = ranged.headers.get("content-length");
    if (rangeLength !== null)
      assert.equal(rangeLength, "64", "HTTP range Content-Length mismatch");
    assert.deepEqual(
      Buffer.from(await ranged.arrayBuffer()),
      videoPrefix,
      "HTTP range bytes mismatch",
    );
    const impossible = await request(videoPath, 416, {
      headers: {
        Range: "bytes=" + artifacts.files["video.mp4"].sizeBytes + "-",
      },
    });
    await impossible.body?.cancel();
    await json(ep + "/files/unknown.txt", 404);
    stage = "restart HTTP server and verify persistence";
    await stop(worker);
    worker = undefined;
    await stop(studio);
    studio = undefined;
    await startStudio();
    const readback = await getRevision();
    assert.equal(readback.exportId, exportId);
    assert.deepEqual(
      FrozenManifestResponseSchema.parse(await json(rp + "/manifest")),
      frozen,
    );
    assert.deepEqual(ExportDetailResponseSchema.parse(await json(ep)), output);
    await checkedBytes(
      await request(videoPath, 200),
      artifacts.files["video.mp4"],
    );
    if (benchmark)
      log("benchmark.artifacts", {
        audioAssetBytes: frozen.manifest.assets.reduce(
          (sum, asset) => sum + asset.sizeBytes,
          0,
        ),
        exportBytes: Object.values(artifacts.files).reduce(
          (sum, file) => sum + file.sizeBytes,
          0,
        ),
        scenes: frozen.manifest.scenes.length,
        durationSec: artifacts.video.durationSec,
        frames: artifacts.video.frames,
        renderElapsedMs: artifacts.renderElapsedMs,
      });
    acceptanceVerified = true;
    log("api.acceptance", {
      status: "verified",
      database: "framepilot_test",
      applied,
      projectId,
      revisionId,
      cancelledJobId,
      generationJobId,
      mediaJobId,
      renderJobId: render.jobId,
      resumedPrepared: !!resume,
      priorFailedRenderJobId,
      manifestId: frozen.manifest.id,
      manifestSha256: frozen.sha256,
      exportId,
      realGeneration: true,
      realMedia: true,
      realRender: true,
      queuedCancellation: true,
      invalidRequests: true,
      staleEditRejected: resume ? "prior-run" : true,
      approvedImmutable: resume ? "prior-run" : true,
      workerRestart: resume ? "prior-run" : true,
      studioRestart: true,
      assetsVerified: assetCount,
      exportFilesVerified: ExportFileNameSchema.options.length,
      rangeVerified: true,
      video: artifacts.video,
      modelRelease: artifacts.modelRelease,
      renderElapsedMs: artifacts.renderElapsedMs,
      mp4: artifacts.files["video.mp4"],
      videoPath: resolve(config.dataDir, "exports", exportId, "video.mp4"),
    });
  } finally {
    try {
      await stop(worker);
    } finally {
      try {
        await stop(studio);
      } finally {
        await pool.end();
      }
    }
  }
}
const interrupt = () => shutdown.abort();
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);
main()
  .catch((error: unknown) => {
    // Only log explicit assertion errors / HTTP diagnostics. Do not print database or provider errors.
    log("api.acceptance.failed", {
      stage,
      reason:
        error instanceof assert.AssertionError
          ? // Explicit assertion labels are safe. Unlabelled assertions can contain full objects;
            // emit the source location, never generated actual/expected values.
            error.generatedMessage
            ? "Assertion failed"
            : error.message
          : error instanceof Error &&
              /^(GET |POST |PATCH |Stage ended unsuccessfully:|Stage polling deadline exceeded|Studio startup failed|Workflow worker exited)/.test(
                error.message,
              )
            ? error.message
            : "Check local services and preceding events.",
      location:
        error instanceof assert.AssertionError
          ? error.stack
              ?.split("\n")
              .find(
                (line) =>
                  line.includes("api-acceptance.ts:") &&
                  line.trimStart().startsWith("at "),
              )
              ?.match(/api-acceptance\.ts:\d+:\d+/)?.[0]
          : undefined,
    });
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const child of children)
      await stop(child).catch(() => {
        process.exitCode = 1;
      });
    if (benchmark)
      log(
        "benchmark.summary",
        await benchmark.finish(acceptanceVerified && !process.exitCode),
      );
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
  });
