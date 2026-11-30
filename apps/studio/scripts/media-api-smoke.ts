import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  writeFile,
  rename,
  symlink,
  rm,
  readFile,
} from "node:fs/promises";
import { join } from "node:path";
import { LocalAssetStore } from "@framepilot/media";
import { repositories, WorkflowService, leaseFor } from "@framepilot/storage";
import {
  ExportFileNameSchema,
  ExportArtifactMetadataSchema,
  ExportDetailResponseSchema,
  RenderHistoryResponseSchema,
  AssetDetailResponseSchema,
  VideoManifestSchema,
  SceneProposalRecordSchema,
  SceneProposalListResponseSchema,
  correctionWordCount,
  narrationCorrectionBounds,
  type RevisionStateResponse,
  type Theme,
} from "@framepilot/schemas";
import { createLocalApi } from "../lib/local-api.ts";

type Database = ConstructorParameters<typeof WorkflowService>[0];
const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export async function verifyMediaApi(
  pool: Database,
  dataDir: string,
  approved: RevisionStateResponse,
  theme: Theme,
) {
  const handle = createLocalApi(
    () => pool,
    () => dataDir,
  );
  const repo = repositories(pool);
  async function call(
    segments: string[],
    status: number,
    headers?: Record<string, string>,
  ) {
    const response = await handle(
      new Request("http://127.0.0.1:3000/api/v1/" + segments.join("/"), {
        headers,
      }),
      segments,
    );
    assert.equal(response.status, status, segments.join("/"));
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response;
  }
  const wav = Buffer.alloc(844);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(836, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(800, 40);
  const store = await LocalAssetStore.create(dataDir);
  const asset = await store.put(wav, {
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: 50,
    provenance: { source: "generated", provider: "smoke-fixture" },
  });
  await repo.assets.create(asset);
  const assetPath = ["assets", asset.id],
    contentPath = [...assetPath, "content"];
  assert.deepEqual(
    AssetDetailResponseSchema.parse(await (await call(assetPath, 200)).json()),
    asset,
  );
  const full = await call(contentPath, 200);
  assert.equal(full.headers.get("content-type"), "audio/wav");
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), wav);
  const partial = await call(contentPath, 206, { range: "bytes=0-43" });
  assert.equal(partial.headers.get("content-range"), "bytes 0-43/844");
  assert.deepEqual(
    Buffer.from(await partial.arrayBuffer()),
    wav.subarray(0, 44),
  );
  assert.equal(
    (await call(contentPath, 416, { range: "bytes=999-" })).headers.get(
      "content-range",
    ),
    "bytes */844",
  );
  await call(["assets", "missing-asset"], 404);
  await call(["assets", "..", "content"], 400);
  const content = join(store.root, asset.id, "content.wav");
  const modified = Buffer.from(wav);
  modified[44] = 1;
  await writeFile(content, modified);
  await call(contentPath, 409);
  await writeFile(content, wav);
  await rename(content, content + ".original");
  await symlink(content + ".original", content);
  await call(contentPath, 409);
  await rm(content);
  await rename(content + ".original", content);

  // Synthetic publication metadata for testing the read boundary only, not a rendered movie.
  const board = approved.revision.storyboard!;
  let frames = 0;
  const scenes = board.scenes.map((scene) => {
    const durationInFrames = Math.round(
      scene.estimatedDurationSec * board.format.fps,
    );
    const result = {
      scene,
      startFrame: frames,
      durationInFrames,
      assetIds: [],
      captions: [],
      transition: { type: "cut" as const },
    };
    frames += durationInFrames;
    return result;
  });
  const manifest = VideoManifestSchema.parse({
    schemaVersion: 1,
    id: randomUUID(),
    projectId: approved.revision.projectId,
    revisionId: approved.revision.id,
    title: board.title,
    format: board.format,
    theme,
    durationInFrames: frames,
    componentVersion: "api-smoke",
    seed: 1,
    assets: [],
    scenes,
  });
  const service = new WorkflowService(pool);
  // Use a synthetic narrated snapshot to exercise caption publication independently of local models.
  const prepared = VideoManifestSchema.parse({
    ...manifest,
    id: randomUUID(),
    assets: [asset],
    scenes: manifest.scenes.map((entry) => ({
      ...entry,
      audioAssetId: asset.id,
      audioDurationMs: 50,
      captions: [{ id: "cue-1", startMs: 0, endMs: 50, text: "Original" }],
    })),
  });
  const original = await service.lifecycle.freeze(prepared);
  const mediaJob = await repo.jobs.create({
    schemaVersion: 1,
    projectId: prepared.projectId,
    revisionId: prepared.revisionId,
    kind: "prepare-media",
  });
  await repo.jobs.updateStatus(mediaJob.id, "queued", "running");
  await repo.jobs.updateStatus(mediaJob.id, "running", "completed");
  await pool.query(
    "UPDATE workflow_runs SET media_job_id=$2,manifest_id=$3 WHERE revision_id=$1",
    [prepared.revisionId, mediaJob.id, prepared.id],
  );
  const path = ["revisions", prepared.revisionId, "captions"];
  const request = {
    expectedManifestId: prepared.id,
    sceneId: prepared.scenes[0]!.scene.id,
    captions: [{ id: "cue-1", startMs: 0, endMs: 50, text: "Corrected" }],
  };
  async function editCaption(body: unknown, status: number) {
    const response = await handle(
      new Request("http://127.0.0.1:3000/api/v1/" + path.join("/"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      path,
    );
    assert.equal(response.status, status);
    return response.json();
  }
  await editCaption(
    { ...request, captions: [{ ...request.captions[0], endMs: 51 }] },
    400,
  );
  const edited = await editCaption(request, 201);
  assert.notEqual(edited.manifest.id, original.manifest.id);
  assert.equal(edited.manifest.scenes[0].captions[0].text, "Corrected");
  assert.deepEqual(edited.manifest.assets, prepared.assets);
  assert.deepEqual(edited.manifest.scenes.slice(1), prepared.scenes.slice(1));
  assert.deepEqual(await service.lifecycle.getFrozen(prepared.id), original);
  await editCaption(request, 409);
  assert.equal(
    (await service.get(prepared.revisionId)).manifestId,
    edited.manifest.id,
  );
  const regenerationPath = [
    "revisions",
    prepared.revisionId,
    "media-regeneration",
  ];
  const regenerationInput = {
    expectedManifestId: edited.manifest.id,
    sceneId: request.sceneId,
    mode: "captions",
  };
  async function regenerationCall(status: number, body?: unknown) {
    const response = await handle(
      new Request(
        "http://127.0.0.1:3000/api/v1/" + regenerationPath.join("/"),
        body === undefined
          ? {}
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            },
      ),
      regenerationPath,
    );
    assert.equal(response.status, status);
    return response.json();
  }
  assert.equal(await regenerationCall(200), null);
  await regenerationCall(400, { ...regenerationInput, mode: "invalid" });
  await regenerationCall(409, {
    ...regenerationInput,
    expectedManifestId: prepared.id,
  });
  const regeneration = await regenerationCall(202, regenerationInput);
  await regenerationCall(409, regenerationInput);
  await editCaption(
    { ...request, expectedManifestId: edited.manifest.id },
    409,
  );
  assert.equal((await regenerationCall(200)).job.id, regeneration.jobId);
  const cancelPath = ["jobs", regeneration.jobId, "cancel"];
  const cancelled = await handle(
    new Request("http://127.0.0.1:3000/api/v1/" + cancelPath.join("/"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
    cancelPath,
  );
  assert.equal(cancelled.status, 200);
  assert.equal((await regenerationCall(200)).job.status, "cancelled");
  assert.equal(
    (await service.get(prepared.revisionId)).manifestId,
    edited.manifest.id,
  );
  // Independent fixture: original approved snapshot, explicit fork and
  // measured narration correction through the existing durable proposal routes.
  const correctionProject = await service.create(
    "Correction isolation",
    approved.revision.brief,
    theme,
  );
  const initial = await service.lifecycle.getRevision(
    correctionProject.revisionId,
  );
  const correctionBoard = {
    ...board,
    scenes: board.scenes.map((scene, i) =>
      i === 0
        ? {
            ...scene,
            narration:
              "Small actions repeated over time can create remarkable results.",
          }
        : scene,
    ),
  };
  const correctionDraft = await service.lifecycle.editDraft(
    correctionProject.projectId,
    correctionProject.revisionId,
    initial.editVersion,
    initial.revision.brief,
    correctionBoard,
  );
  const correctionApproved = await service.lifecycle.approve(
    correctionProject.projectId,
    correctionProject.revisionId,
    correctionDraft.editVersion,
  );
  const correctionFrozen = await service.lifecycle.freeze(
    VideoManifestSchema.parse({
      ...prepared,
      id: randomUUID(),
      projectId: correctionProject.projectId,
      revisionId: correctionProject.revisionId,
      scenes: prepared.scenes.map((entry, i) => ({
        ...entry,
        scene: correctionBoard.scenes[i]!,
      })),
    }),
  );
  // Synthetic audio, but a real durable job record: get() intentionally
  // exposes only queue-managed jobs. Keep the fixture consistent with that API.
  const correctionMedia = await service.queue.enqueue({
    schemaVersion: 1,
    projectId: correctionProject.projectId,
    revisionId: correctionProject.revisionId,
    kind: "prepare-media",
    narrationSettings: { voiceId: "af_heart", speed: 1.15 },
  });
  const parentMedia = await service.queue.claim({
    workerId: "correction-parent-smoke",
    projectId: correctionProject.projectId,
    kinds: ["prepare-media"],
  });
  assert.ok(parentMedia);
  assert.equal(parentMedia.id, correctionMedia.id);
  await service.queue.complete(leaseFor(parentMedia), async (client) => {
    await client.query(
      "INSERT INTO workflow_jobs(job_id,revision_id) VALUES ($1,$2)",
      [parentMedia.id, correctionProject.revisionId],
    );
    await client.query(
      "UPDATE workflow_runs SET media_job_id=$2,manifest_id=$3 WHERE revision_id=$1",
      [
        correctionProject.revisionId,
        parentMedia.id,
        correctionFrozen.manifest.id,
      ],
    );
  });
  const parentState = await service.get(correctionProject.revisionId);
  assert.equal(parentState.media?.status, "completed");
  assert.deepEqual(parentState.narrationSettings, {
    voiceId: "af_heart",
    speed: 1.15,
  });
  const fork = await service.fork(correctionProject.revisionId);
  const selected = correctionBoard.scenes[0]!;
  const target = narrationCorrectionBounds(
    correctionWordCount(selected.narration),
  ).minWords;
  const correction = {
    sourceManifestId: correctionFrozen.manifest.id,
    targetWords: target,
  };
  const rewriteRequest = {
    sceneId: selected.id,
    expectedVersion: fork.editVersion,
    instructions: "Measured duration correction",
    correction,
  };
  async function postJson(path: string[], body: unknown, status: number) {
    const response = await handle(
      new Request("http://127.0.0.1:3000/api/v1/" + path.join("/"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      path,
    );
    assert.equal(response.status, status, path.join("/"));
    return response.json();
  }
  const proposalRoute = ["revisions", fork.revisionId, "scene-proposals"];
  await postJson(
    proposalRoute,
    {
      ...rewriteRequest,
      correction: { ...correction, sourceManifestId: prepared.id },
    },
    409,
  );
  await postJson(
    proposalRoute,
    { ...rewriteRequest, correction: { ...correction, targetWords: 1 } },
    409,
  );
  await postJson(
    proposalRoute,
    { ...rewriteRequest, expectedVersion: fork.editVersion + 1 },
    409,
  );
  const submittedRewrite = await postJson(proposalRoute, rewriteRequest, 202);
  const rewriteJob = await service.queue.claim({
    workerId: "correction-smoke",
    projectId: correctionProject.projectId,
    kinds: ["regenerate-scene"],
    workflowOnly: true,
  });
  assert.ok(rewriteJob);
  assert.equal(rewriteJob.id, submittedRewrite.jobId);
  assert.equal(rewriteJob.maxAttempts, 1);
  const source = await service.sceneProposalContext(rewriteJob);
  assert.equal(source.measuredAudioMs, 50);
  const proposed = {
    ...selected,
    narration: "Repeated small actions can create results.",
  };
  const rewrite = {
    original: selected,
    proposed,
    model: "fixture",
    promptVersion: "narration-rewrite-fixture",
    attempts: 1,
    correction,
  };
  assert.throws(() =>
    service.sceneProposalCompletion(rewriteJob, {
      ...rewrite,
      correction: undefined,
    }),
  );
  assert.throws(() =>
    service.sceneProposalCompletion(rewriteJob, {
      ...rewrite,
      proposed: {
        ...proposed,
        estimatedDurationSec: proposed.estimatedDurationSec + 1,
      },
    }),
  );
  await service.queue.complete(
    leaseFor(rewriteJob),
    service.sceneProposalCompletion(rewriteJob, rewrite),
  );
  const list = SceneProposalListResponseSchema.parse(
    await (await call(proposalRoute, 200)).json(),
  );
  assert.deepEqual(list.jobs[0]?.request.correction, correction);
  assert.deepEqual(list.jobs[0]?.proposal?.correction, correction);
  assert.deepEqual(
    (await service.get(fork.revisionId)).revision.storyboard,
    correctionBoard,
  );
  await postJson(
    ["revisions", fork.revisionId, "approve"],
    { expectedVersion: fork.editVersion },
    409,
  );
  const accepted = SceneProposalRecordSchema.parse(
    await postJson(
      ["jobs", rewriteJob.id, "proposal-decision"],
      { decision: "accept" },
      200,
    ),
  );
  assert.equal(accepted.acceptedVersion, fork.editVersion + 1);
  assert.deepEqual((await service.get(fork.revisionId)).revision.storyboard, {
    ...correctionBoard,
    scenes: correctionBoard.scenes.map((scene, i) =>
      i === 0 ? proposed : scene,
    ),
  });
  assert.deepEqual(
    (await service.get(correctionProject.revisionId)).revision,
    correctionApproved.revision,
  );
  assert.deepEqual(
    await service.lifecycle.getFrozen(correctionFrozen.manifest.id),
    correctionFrozen,
  );
  // Once a scene has changed, its old measurements are not valid for another rewrite.
  await postJson(
    proposalRoute,
    { ...rewriteRequest, expectedVersion: accepted.acceptedVersion },
    409,
  );

  // A measured fork inherits the source settings, not a global default.
  const inherited = { voiceId: "af_heart", speed: 1.15 };
  assert.deepEqual(
    (await service.get(fork.revisionId)).narrationSettings,
    inherited,
  );
  await postJson(
    ["revisions", fork.revisionId, "approve"],
    { expectedVersion: accepted.acceptedVersion },
    200,
  );
  const correctedMediaPath = ["revisions", fork.revisionId, "jobs"];
  const firstMedia = await postJson(
    correctedMediaPath,
    { kind: "prepare-media" },
    202,
  );
  const firstInput = (await service.queue.get(firstMedia.jobId))?.input;
  assert.ok(firstInput?.kind === "prepare-media");
  assert.deepEqual(firstInput.narrationSettings, inherited);
  await postJson(["jobs", firstMedia.jobId, "cancel"], {}, 200);
  const override = { voiceId: "af_sarah", speed: 1 };
  const overrideMedia = await postJson(
    correctedMediaPath,
    { kind: "prepare-media", narrationSettings: override },
    202,
  );
  assert.deepEqual(
    (await service.get(fork.revisionId)).narrationSettings,
    override,
  );
  await postJson(["jobs", overrideMedia.jobId, "cancel"], {}, 200);
  const retry = await postJson(
    correctedMediaPath,
    { kind: "prepare-media" },
    202,
  );
  const retryInput = (await service.queue.get(retry.jobId))?.input;
  assert.ok(retryInput?.kind === "prepare-media");
  assert.deepEqual(retryInput.narrationSettings, override);
  await postJson(["jobs", retry.jobId, "cancel"], {}, 200);
  assert.deepEqual(
    (await service.get(correctionProject.revisionId)).narrationSettings,
    inherited,
  );
  assert.deepEqual(
    await service.lifecycle.getFrozen(correctionFrozen.manifest.id),
    correctionFrozen,
  );

  // Real API submissions against synthetic prepared media; no renderer invoked.
  const renderPath = ["revisions", prepared.revisionId, "jobs"];
  const historyPath = ["projects", prepared.projectId, "render-history"];
  async function renderSubmit(expectedManifestId: string, status: number) {
    const response = await handle(
      new Request("http://127.0.0.1:3000/api/v1/" + renderPath.join("/"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "render", expectedManifestId }),
      }),
      renderPath,
    );
    assert.equal(response.status, status);
    return response.json();
  }
  async function history(query = "") {
    const response = await handle(
      new Request(
        "http://127.0.0.1:3000/api/v1/" + historyPath.join("/") + query,
      ),
      historyPath,
    );
    assert.equal(response.status, 200);
    return RenderHistoryResponseSchema.parse(await response.json());
  }
  await renderSubmit(prepared.id, 409);
  const first = await renderSubmit(edited.manifest.id, 202);
  await renderSubmit(edited.manifest.id, 409);
  const firstCancel = ["jobs", first.jobId, "cancel"];
  assert.equal(
    (
      await handle(
        new Request("http://127.0.0.1:3000/api/v1/" + firstCancel.join("/"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        }),
        firstCancel,
      )
    ).status,
    200,
  );
  const second = await renderSubmit(edited.manifest.id, 202);
  const claimed = await service.queue.claim({
    workerId: "history-smoke",
    kinds: ["render"],
    projectId: prepared.projectId,
    workflowOnly: true,
  });
  assert.ok(claimed);
  assert.equal(claimed.id, second.jobId);
  const publishedId = randomUUID();
  await service.queue.complete(
    leaseFor(claimed),
    service.renderCompletion(claimed, edited.manifest, publishedId),
  );
  const page1 = await history("?limit=1");
  assert.equal(page1.entries[0]?.job.id, second.jobId);
  assert.equal(page1.entries[0]?.exportId, publishedId);
  assert.equal(page1.entries[0]?.job.status, "completed");
  assert.equal(page1.entries[0]?.output, null);
  assert.equal(page1.nextCursor, second.jobId);
  const page2 = await history("?limit=1&after=" + page1.nextCursor);
  assert.equal(page2.entries[0]?.job.id, first.jobId);
  assert.equal(page2.entries[0]?.job.status, "cancelled");
  assert.equal(page2.entries[0]?.exportId, null);
  assert.equal(page2.nextCursor, null);
  const other = await service.create(
    "History isolation",
    approved.revision.brief,
    theme,
  );
  assert.deepEqual(
    RenderHistoryResponseSchema.parse(
      await (
        await call(["projects", other.projectId, "render-history"], 200)
      ).json(),
    ).entries,
    [],
  );
  await call(["projects", "missing-project", "render-history"], 404);
  const frozen = await service.lifecycle.freeze(manifest);
  const job = await repo.jobs.create({
    schemaVersion: 1,
    kind: "render",
    projectId: manifest.projectId,
    revisionId: manifest.revisionId,
    manifestId: manifest.id,
  });
  await repo.jobs.updateStatus(job.id, "queued", "running");
  await repo.jobs.updateStatus(job.id, "running", "completed");
  const exported = await repo.exports.create(job.id, manifest);
  const exp = ["exports", exported.id],
    videoPath = [...exp, "files", "video.mp4"];
  const legacy = ExportDetailResponseSchema.parse(
    await (await call(exp, 200)).json(),
  );
  assert.equal(legacy.artifacts, null);
  await call(videoPath, 409);
  const dir = join(dataDir, "exports", exported.id);
  await mkdir(dir, { recursive: true });
  const video = Buffer.alloc(100000);
  video.writeUInt32BE(24, 0);
  video.write("ftyp", 4);
  video.write("isom", 8);
  for (const name of ExportFileNameSchema.options)
    await writeFile(
      join(dir, name),
      name === "video.mp4"
        ? video
        : Buffer.from(
            name === "manifest.json" ? JSON.stringify(manifest) : "fixture",
          ),
    );
  const files = Object.fromEntries(
    await Promise.all(
      ExportFileNameSchema.options.map(async (name) => {
        const bytes = await readFile(join(dir, name));
        return [name, { sizeBytes: bytes.length, sha256: sha(bytes) }];
      }),
    ),
  );
  const metadata = ExportArtifactMetadataSchema.parse({
    schemaVersion: 1,
    manifestSha256: frozen.sha256,
    files,
    video: {
      codec: "h264",
      width: board.format.width,
      height: board.format.height,
      fps: board.format.fps,
      frames,
      durationSec: frames / board.format.fps,
      audioCodec: "aac",
      audioSampleRate: 48000,
      audioChannels: 2,
      audioDurationSec: frames / board.format.fps,
      containerDurationSec: frames / board.format.fps,
    },
    renderElapsedMs: 1,
    decodedPeakDbfs: -6.3,
  });
  // Dedicated test record, never registered as a real renderer output.
  await pool.query(
    "INSERT INTO export_artifacts(export_id,metadata) VALUES ($1,$2)",
    [exported.id, JSON.stringify(metadata)],
  );
  const details = ExportDetailResponseSchema.parse(
    await (await call(exp, 200)).json(),
  );
  assert.deepEqual(details.artifacts, metadata);
  const whole = await call(videoPath, 200);
  assert.equal(whole.headers.get("content-type"), "video/mp4");
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), video);
  for (const [header, start, end] of [
    ["bytes=65530-65550", 65530, 65550],
    ["bytes=-32", 99968, 99999],
    ["bytes=99990-", 99990, 99999],
  ] as const) {
    const part = await call(videoPath, 206, { range: header });
    assert.equal(
      part.headers.get("content-range"),
      `bytes ${start}-${end}/100000`,
    );
    assert.deepEqual(
      Buffer.from(await part.arrayBuffer()),
      video.subarray(start, end + 1),
    );
  }
  for (const range of [
    "bytes=100000-",
    "bytes=10-1",
    "bytes=0-1,4-5",
    "bytes=-0",
  ])
    await call(videoPath, 416, { range });
  const ignored = await call(videoPath, 200, {
    range: "bytes=0-9",
    "if-range": '"wrong"',
  });
  assert.deepEqual(Buffer.from(await ignored.arrayBuffer()), video);
  const sidecar = await call([...exp, "files", "manifest.json"], 200);
  assert.equal(
    sidecar.headers.get("content-disposition"),
    'attachment; filename="manifest.json"',
  );
  assert.deepEqual(JSON.parse(await sidecar.text()), manifest);
  await call([...exp, "files", "../video.mp4"], 404);
  await call([...exp, "files", "not-allowed.txt"], 404);
  await call(["exports", "missing-export"], 404);
  const videoFile = join(dir, "video.mp4");
  video[100] = 1;
  await writeFile(videoFile, video);
  await call(videoPath, 409);
  video[100] = 0;
  await writeFile(videoFile, video);
  await rename(videoFile, videoFile + ".original");
  await symlink(videoFile + ".original", videoFile);
  await call(videoPath, 409);
  await rm(videoFile);
  await rename(videoFile + ".original", videoFile);
  await rename(dir, dir + ".original");
  await symlink(dir + ".original", dir);
  await call(videoPath, 409);
  await rm(dir);
  await rename(dir + ".original", dir);
  return {
    narrationCorrectionSubmission: true,
    narrationCorrectionSourceGuard: true,
    narrationCorrectionReviewIsolation: true,
    narrationCorrectionSettingsInheritance: true,
    renderSnapshotGuard: true,
    renderHistoryPagination: true,
    renderHistoryIsolation: true,
    renderHistoryPublication: true,
    mediaRegenerationSubmission: true,
    mediaRegenerationCancellation: true,
    mediaRegenerationIsolation: true,
    assetMetadata: true,
    assetContent: true,
    exportMetadata: true,
    exportContent: true,
    rangeRequests: true,
    corruptMediaRejected: true,
    symlinkRejected: true,
    pathTraversalRejected: true,
    unverifiedExportRejected: true,
  };
}
