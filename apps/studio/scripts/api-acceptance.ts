import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { createPool, migrate, repositories, testDatabaseUrl } from "@framepilot/storage";
import {
  AssetDetailResponseSchema, CreateProjectRequestSchema, CreateProjectResponseSchema,
  ExportDetailResponseSchema, ExportFileNameSchema, FrozenManifestResponseSchema,
  JobDetailResponseSchema, JobEventsResponseSchema, ProjectDetailResponseSchema,
  RevisionDetailResponseSchema, RevisionStateResponseSchema, SubmitJobResponseSchema,
  type SubmitJobRequest, type FileFingerprint,
} from "@framepilot/schemas";

const shutdown = new AbortController();
type ManagedChild = { child: ChildProcess; ended: Promise<void>; finished: boolean };
const children = new Set<ManagedChild>();
let stage = "preflight";
function log(event: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ event, ...fields }));
}
function childStart(cwd: string, args: string[], env: NodeJS.ProcessEnv): ManagedChild {
  shutdown.signal.throwIfAborted();
  const child = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "inherit", "inherit"], detached: true });
  const item: ManagedChild = { child, finished: false, ended: Promise.resolve() };
  item.ended = new Promise<void>((done) => {
    const finish = () => { item.finished = true; done(); };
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
    if (!address || typeof address === "string") throw new Error("No loopback port.");
    return address.port;
  } finally {
    if (server.listening) await new Promise<void>((done, reject) =>
      server.close((error) => error ? reject(error) : done()));
  }
}
async function checkedBytes(response: Response, expected: FileFingerprint) {
  assert.equal(response.headers.get("content-length"), String(expected.sizeBytes));
  assert.equal(response.headers.get("etag"), '"' + expected.sha256 + '"');
  assert.ok(response.body);
  const reader = response.body.getReader();
  const hash = createHash("sha256");
  let size = 0;
  const prefix = Buffer.alloc(Math.min(64, expected.sizeBytes));
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      assert.ok(size + value.byteLength <= expected.sizeBytes);
      if (size < prefix.length) prefix.set(value.subarray(0, prefix.length - size), size);
      hash.update(value);
      size += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  assert.equal(size, expected.sizeBytes);
  assert.equal(hash.digest("hex"), expected.sha256);
  return prefix;
}
async function main() {
  const root = findWorkspaceRoot(), config = loadRuntimeConfig();
  if (!config.databaseUrl) throw new Error("Missing database configuration.");
  const testUrl = testDatabaseUrl(config.databaseUrl);
  const pool = createPool(testUrl);
  let studio: ManagedChild | undefined, worker: ManagedChild | undefined;
  try {
    assert.equal((await pool.query("SELECT current_database() AS name")).rows[0]?.name, "framepilot_test");
    const applied = await migrate(pool);
    assert.deepEqual(await migrate(pool), []);
    // A unique readback sentinel proves the HTTP server points at the test database
    // before the first HTTP mutation. Never print the database URL or env.
    const marker = await repositories(pool).projects.create("API acceptance database marker " + randomUUID());
    const port = await freePort();
    const origin = "http://127.0.0.1:" + port;
    const base = origin + "/api/v1/";
    const studioDir = resolve(root, "apps", "studio");
    const workerDir = resolve(root, "apps", "worker");
    const sharedEnv = { ...process.env, FRAMEPILOT_DATA_DIR: config.dataDir };
    async function request(path: string, status: number, init: RequestInit = {}) {
      const headers = new Headers(init.headers);
      headers.set("Origin", origin);
      const response = await fetch(base + path, { ...init, headers,
        redirect: "error", signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(60000)]) });
      if (response.status !== status) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`${init.method ?? "GET"} ${path}: expected ${status}, received ${response.status}`);
      }
      assert.equal(response.headers.get("cache-control"), "no-store");
      return response;
    }
    async function json(path: string, status = 200, init: RequestInit = {}) {
      return (await request(path, status, init)).json();
    }
    const body = (value: unknown, method = "POST"): RequestInit => ({
      method, headers: {"Content-Type":"application/json"}, body:JSON.stringify(value),
    });
    async function startStudio() {
      studio = childStart(studioDir, [resolve(studioDir, "node_modules", "next", "dist", "bin", "next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], { ...sharedEnv, DATABASE_URL: testUrl });
      const end = Date.now() + 30000;
      for (;;) {
        shutdown.signal.throwIfAborted();
        if (studio.finished || Date.now() >= end) throw new Error("Studio startup failed.");
        try {
          const response = await fetch(base + "projects/" + marker.id, { signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(2000)]) });
          if (response.status === 200) {
            const found = ProjectDetailResponseSchema.parse(await response.json());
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
      worker = childStart(workerDir, ["--import", "tsx", resolve(workerDir,"src","index.ts"), "--test-workflow", projectId], { ...sharedEnv, DATABASE_URL: config.databaseUrl! });
    }
    async function waitJob(jobId: string) {
      const end = Date.now() + 30 * 60 * 1000;
      let last = "";
      for (;;) {
        shutdown.signal.throwIfAborted();
        if (!worker || worker.finished) throw new Error("Workflow worker exited.");
        const job = JobDetailResponseSchema.parse(await json("jobs/" + jobId));
        const key = [job.status,job.attempt,job.progress,job.errorCode].join(":");
        if (key !== last) { log("api.job", {jobId,kind:job.kind,status:job.status,attempt:job.attempt,progress:job.progress,errorCode:job.errorCode}); last = key; }
        if (job.status === "completed") {
          assert.equal(job.progress,100);
          const events = JobEventsResponseSchema.parse(await json("jobs/" + jobId + "/events"));
          assert.equal(events.events[0]?.event,"queued");
          assert.equal(events.events.at(-1)?.event,"completed");
          return job;
        }
        if (job.status === "cancelled" || job.status === "failed") throw new Error("Stage ended unsuccessfully: " + (job.errorCode ?? job.status));
        if (Date.now() >= end) throw new Error("Stage polling deadline exceeded.");
        await sleep(1000, undefined, {signal:shutdown.signal});
      }
    }
    stage = "HTTP create and validation";
    await startStudio();
    const brief = JSON.parse(await readFile(resolve(root,"examples","creative-brief.json"),"utf8"));
    const theme = JSON.parse(await readFile(resolve(root,"examples","theme.json"),"utf8"));
    const input = CreateProjectRequestSchema.parse({ title:"Real HTTP acceptance " + new Date().toISOString(),brief,theme });
    await json("projects?limit=101",400);
    await json("projects/missing-acceptance-project",404);
    await json("projects",400,body({...input, unexpected:true}));
    const blocked = await fetch(base+"projects",{headers:{Origin:"http://example.com"},signal:AbortSignal.timeout(10000)});
    assert.equal(blocked.status,403);
    await blocked.body?.cancel();
    const created = CreateProjectResponseSchema.parse(await json("projects",201,body(input)));
    const {projectId,revisionId} = created;
    assert.ok(await repositories(pool).projects.get(projectId));
    log("api.project",created);
    const rp = "revisions/" + revisionId;
    const getRevision = async () => RevisionDetailResponseSchema.parse(await json(rp));
    const submit = async (kind: SubmitJobRequest["kind"]) => SubmitJobResponseSchema.parse(await json(rp+"/jobs",202,body({kind})));
    await json(rp+"/approve",409,body({expectedVersion:1}));
    await json(rp+"/jobs",409,body({kind:"render"}));
    const cancelled = await submit("generate-storyboard");
    assert.equal(JobDetailResponseSchema.parse(await json("jobs/"+cancelled.jobId+"/cancel",200,body({}))).status,"cancelled");
    const generation = await submit("generate-storyboard");
    await json(rp+"/jobs",409,body({kind:"generate-storyboard"}));
    stage = "real generation";
    startWorker(projectId);
    await waitJob(generation.jobId);
    const generated = await getRevision();
    assert.ok(generated.revision.storyboard);
    assert.ok(generated.provenance.model);
    const storyboard = generated.revision.storyboard;
    log("api.generated",{revisionId,editVersion:generated.editVersion,sceneCount:storyboard.scenes.length,model:generated.provenance.model});
    // Test-only explicit approval; this is not a subjective editorial review.
    stage = "HTTP edit and approval";
    const edited = RevisionStateResponseSchema.parse(await json(rp,200,body({expectedVersion:generated.editVersion,storyboard:{...storyboard,title:"HTTP acceptance: small daily habits"}},"PATCH")));
    await json(rp,409,body({expectedVersion:generated.editVersion,storyboard},"PATCH"));
    const approved = RevisionStateResponseSchema.parse(await json(rp+"/approve",200,body({expectedVersion:edited.editVersion})));
    assert.equal(approved.revision.status,"approved");
    await json(rp,409,body({expectedVersion:approved.editVersion,storyboard},"PATCH"));
    stage = "restart worker and prepare real media";
    await stop(worker); worker = undefined;
    const media = await submit("prepare-media");
    startWorker(projectId);
    await waitJob(media.jobId);
    const prepared = await getRevision();
    assert.equal(prepared.preparedScenes,storyboard.scenes.length);
    const frozen = FrozenManifestResponseSchema.parse(await json(rp+"/manifest"));
    assert.equal(frozen.manifest.id,prepared.manifestId);
    assert.equal(frozen.manifest.revisionId,revisionId);
    assert.deepEqual(frozen.manifest.scenes.map(entry=>entry.scene),approved.revision.storyboard?.scenes);
    assert.ok(frozen.manifest.scenes.every(entry=>entry.audioAssetId && entry.captions.length));
    let assetCount=0;
    for(const asset of frozen.manifest.assets) {
      assert.deepEqual(AssetDetailResponseSchema.parse(await json("assets/"+asset.id)),asset);
      const response=await request("assets/"+asset.id+"/content",200);
      assert.equal(response.headers.get("content-type"),asset.mimeType);
      await checkedBytes(response,asset);
      assetCount++;
    }
    assert.ok(assetCount>0);
    log("api.media",{manifestId:frozen.manifest.id,manifestSha256:frozen.sha256,preparedScenes:prepared.preparedScenes,assetCount});
    stage = "real render";
    const render=await submit("render");
    await waitJob(render.jobId);
    const completed=await getRevision();
    assert.ok(completed.exportId);
    const exportId=completed.exportId;
    const ep="exports/"+exportId;
    const output=ExportDetailResponseSchema.parse(await json(ep));
    assert.ok(output.artifacts);
    assert.equal(output.jobId,render.jobId);
    assert.equal(output.manifestSha256,frozen.sha256);
    assert.deepEqual(output.manifest,frozen.manifest);
    const artifacts=output.artifacts;
    assert.equal(artifacts.video.codec,"h264");
    assert.equal(artifacts.video.audioCodec,"aac");
    assert.equal(artifacts.video.frames,frozen.manifest.durationInFrames);
    assert.equal(artifacts.video.width,frozen.manifest.format.width);
    assert.equal(artifacts.video.height,frozen.manifest.format.height);
    assert.equal(artifacts.video.fps,frozen.manifest.format.fps);
    stage = "HTTP file integrity";
    let videoPrefix: Buffer | undefined;
    for (const name of ExportFileNameSchema.options) {
      const response=await request(ep+"/files/"+name,200);
      const prefix=await checkedBytes(response,artifacts.files[name]);
      if(name==="video.mp4") { videoPrefix=prefix; assert.equal(response.headers.get("content-type"),"video/mp4"); }
      log("api.file",{name,...artifacts.files[name]});
    }
    assert.ok(videoPrefix && videoPrefix.length===64);
    const videoPath=ep+"/files/video.mp4";
    const ranged=await request(videoPath,206,{headers:{Range:"bytes=0-63"}});
    assert.equal(ranged.headers.get("content-range"),"bytes 0-63/"+artifacts.files["video.mp4"].sizeBytes);
    assert.deepEqual(Buffer.from(await ranged.arrayBuffer()),videoPrefix);
    const impossible=await request(videoPath,416,{headers:{Range:"bytes="+artifacts.files["video.mp4"].sizeBytes+"-"}});
    await impossible.body?.cancel();
    await json(ep+"/files/unknown.txt",404);
    stage="restart HTTP server and verify persistence";
    await stop(worker);worker=undefined;
    await stop(studio);studio=undefined;
    await startStudio();
    const readback=await getRevision();
    assert.equal(readback.exportId,exportId);
    assert.deepEqual(FrozenManifestResponseSchema.parse(await json(rp+"/manifest")),frozen);
    assert.deepEqual(ExportDetailResponseSchema.parse(await json(ep)),output);
    await checkedBytes(await request(videoPath,200),artifacts.files["video.mp4"]);
    log("api.acceptance",{
      status:"verified",database:"framepilot_test",applied,projectId,revisionId,
      cancelledJobId:cancelled.jobId,generationJobId:generation.jobId,mediaJobId:media.jobId,renderJobId:render.jobId,
      manifestId:frozen.manifest.id,manifestSha256:frozen.sha256,exportId,
      realGeneration:true,realMedia:true,realRender:true,queuedCancellation:true,
      invalidRequests:true,staleEditRejected:true,approvedImmutable:true,workerRestart:true,studioRestart:true,
      assetsVerified:assetCount,exportFilesVerified:ExportFileNameSchema.options.length,rangeVerified:true,
      video:artifacts.video,modelRelease:artifacts.modelRelease,renderElapsedMs:artifacts.renderElapsedMs,
      mp4:artifacts.files["video.mp4"],videoPath:resolve(config.dataDir,"exports",exportId,"video.mp4"),
    });
  } finally {
    try { await stop(worker); } finally { try { await stop(studio); } finally { await pool.end(); } }
  }
}
const interrupt=()=>shutdown.abort();
process.once("SIGINT",interrupt);
process.once("SIGTERM",interrupt);
main().catch((error:unknown)=>{
  // Only log explicit assertion errors / HTTP diagnostics. Do not print database or provider errors.
  log("api.acceptance.failed",{stage,reason:error instanceof assert.AssertionError ? "Assertion failed" : error instanceof Error && /^(GET |POST |PATCH |Stage ended unsuccessfully:|Stage polling deadline exceeded|Studio startup failed|Workflow worker exited)/.test(error.message) ? error.message : "Check local services and preceding events."});
  process.exitCode=1;
}).finally(async()=>{
  for(const child of children) await stop(child).catch(()=>{process.exitCode=1;});
  process.removeListener("SIGINT",interrupt);
  process.removeListener("SIGTERM",interrupt);
});
