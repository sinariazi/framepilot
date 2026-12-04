import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { cp, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { LocalAssetStore, verifyStoredIllustration } from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  ExportDetailResponseSchema,
  FrozenManifestResponseSchema,
  IllustrationAssetListResponseSchema,
  StoryboardSchema,
  SubmitJobResponseSchema,
  VideoManifestSchema,
  replaceSceneIllustration,
} from "@framepilot/schemas";
import {
  createPool,
  leaseFor,
  manifestHash,
  migrate,
  repositories,
  WorkflowService,
} from "@framepilot/storage";
import { createLocalApi } from "../../studio/lib/local-api.ts";
import { videoCaptions } from "../../cli/src/narrated-render.ts";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";

const imageId = "4060894b-4eea-44c9-bea1-b7c9b655dd8d";
const imageHash =
  "0c975c2de037da52354694f0f59cc24d5fdd71892c2160b3a34a218bfa9c7fcf";
const audioId = "087e9a28-a92b-4a76-bad4-6c3e818f7ab5";
const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const controller = new AbortController();
const abort = () => controller.abort();

async function main() {
  const root = findWorkspaceRoot();
  const evidence = await realpath(resolve(root, "tmp/fp036"));
  const arg = process.env.FP036_TARGET;
  const nonce = process.env.FP036_DATABASE_NONCE;
  const connection = process.env.DATABASE_URL;
  assert(arg && nonce && connection);
  assert.match(nonce, /^[a-f0-9]{16}$/);
  const target = await realpath(arg);
  assert.equal(dirname(target), evidence);
  assert.match(basename(target), /^publication-verification-[a-zA-Z0-9_-]+$/);
  const name = "fp036_" + nonce;
  const url = new URL(connection);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, name);
  assert.equal(url.pathname, "/" + name);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert(Number(url.port) >= 1024 && url.port !== "5433");
  assert(!url.search && !url.hash);
  const data = await realpath(resolve(target, "data"));
  const config = loadRuntimeConfig();
  assert.equal(config.databaseUrl, connection);
  assert.equal(config.dataDir, data);
  assert.equal(config.ollamaBaseUrl, "http://127.0.0.1:1");
  assert.equal(config.renderConcurrency, 1);
  const mode = process.argv[2] ?? "direct";
  assert(["direct", "browser-seed", "browser-render"].includes(mode));
  if (mode !== "direct")
    assert.equal(process.env.FP036_BROWSER_QUALIFICATION, "1");
  assert.equal(
    process.env.FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT,
    mode === "browser-render" ? "1" : "0",
  );

  const pool = createPool(connection);
  try {
    assert.deepEqual(
      (
        await pool.query(
          "SELECT current_database() AS name, current_user AS role",
        )
      ).rows,
      [{ name, role: name }],
    );
    if (mode === "browser-render") {
      const seed = JSON.parse(
        await readFile(resolve(target, "browser-seed.json"), "utf8"),
      ) as { projectId: string; revisionId: string; originalId: string };
      const service = new WorkflowService(pool);
      const before = await service.get(seed.revisionId);
      assert.equal(before.projectId, seed.projectId);
      assert(before.render && before.render.status === "queued");
      assert(before.manifestId && before.manifestId !== seed.originalId);
      const frozen = await service.lifecycle.getFrozen(before.manifestId);
      assert.equal(frozen?.manifest.scenes[0]?.illustration?.assetId, imageId);
      const handler = productionHandlers(service).render;
      assert(handler);
      await runWorker(
        service.queue,
        { render: handler },
        {
          workerId: randomUUID(),
          projectId: seed.projectId,
          workflowOnly: true,
          once: true,
          signal: controller.signal,
        },
      );
      const state = await service.get(seed.revisionId);
      assert.equal(state.render?.id, before.render.id);
      assert.equal(state.render?.status, "completed");
      assert.equal(state.render?.attempt, 1);
      assert(state.exportId);
      assert.equal(
        (await pool.query("SELECT count(*) FROM frozen_manifests")).rows[0]
          ?.count,
        "4",
      );
      assert.equal(
        (
          await pool.query(
            "SELECT count(*) FROM jobs WHERE status IN ('queued','running')",
          )
        ).rows[0]?.count,
        "0",
      );
      console.log("PASS: Browser-submitted render completed on attempt one.");
      return;
    }
    assert.equal(
      (
        await pool.query(
          "SELECT count(*) FROM pg_tables WHERE schemaname='public'",
        )
      ).rows[0]?.count,
      "0",
    );
    assert.deepEqual(
      await migrate(pool),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    );
    assert.deepEqual(await migrate(pool), []);
    const store = await LocalAssetStore.create(data);
    const imageRoot = resolve(evidence, "native-cli-verification-zjekkulf");
    const speechRoot = resolve(evidence, "narrated-verification-YNKKeHVb");
    for (const [source, id] of [
      [imageRoot, imageId],
      [speechRoot, audioId],
    ] as const) {
      await cp(resolve(source, "data/assets", id), resolve(store.root, id), {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
    }
    const receipt = await store.readIllustration(imageId);
    assert.equal(receipt.asset.sha256, imageHash);
    const image = await store.read(imageId);
    assert.equal(sha(image.bytes), imageHash);
    await verifyStoredIllustration(store, receipt.asset, config.ffmpegPath);
    const repo = repositories(pool);
    await repo.assets.registerIllustration(receipt);
    const audio = await store.read(audioId);
    assert.equal(audio.asset.kind, "audio");
    const prior = VideoManifestSchema.parse(
      JSON.parse(await readFile(resolve(speechRoot, "burned-in.json"), "utf8"))
        .manifest,
    );
    assert.equal(prior.scenes.length, 1);
    assert.deepEqual(
      prior.assets.find((asset) => asset.id === audioId),
      audio.asset,
    );
    const sceneId = prior.scenes[0]!.scene.id;
    const fallback = replaceSceneIllustration(
      prior,
      { action: "remove", expectedManifestId: prior.id, sceneId },
      randomUUID(),
    );
    const board = StoryboardSchema.parse({
      schemaVersion: 1,
      title: fallback.title,
      themeId: fallback.theme.id,
      format: fallback.format,
      scenes: fallback.scenes.map((entry) => entry.scene),
    });
    const brief = CreativeBriefSchema.parse({
      ...JSON.parse(
        await readFile(resolve(root, "examples/creative-brief.json"), "utf8"),
      ),
      format: board.format,
      themeId: board.themeId,
    });
    const service = new WorkflowService(pool);
    const handle = createLocalApi(
      () => pool,
      () => data,
    );
    const call = (path: string, init: RequestInit = {}) =>
      handle(
        new Request("http://127.0.0.1:3000/api/v1/" + path, init),
        path.split("?")[0]!.split("/"),
      );
    async function checked(
      path: string,
      status: number,
      init: RequestInit = {},
    ) {
      const response = await call(path, init);
      assert.equal(response.status, status, path);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return response;
    }
    const post = (body: unknown): RequestInit => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const created = await service.create(
      "FP-036 illustration qualification",
      brief,
      fallback.theme,
    );
    const { projectId, revisionId } = created;
    const path = "revisions/" + revisionId;
    const claim = { workerId: randomUUID(), projectId, workflowOnly: true };
    const generated = await service.submit(
      revisionId,
      "generate-storyboard",
      1,
    );
    const generation = await service.queue.claim({
      ...claim,
      kinds: ["generate-storyboard"],
    });
    assert(generation && generation.id === generated.jobId);
    await service.queue.complete(
      leaseFor(generation),
      service.generationCompletion(
        generation,
        board,
        { model: "qualification-fixture", promptVersion: "fp036" },
        { fixture: true },
      ),
    );
    await service.approve(
      revisionId,
      (await service.get(revisionId)).editVersion,
    );
    const prepared = await service.submit(revisionId, "prepare-media", 1);
    const media = await service.queue.claim({
      ...claim,
      kinds: ["prepare-media"],
    });
    assert(media && media.id === prepared.jobId);
    const original = VideoManifestSchema.parse({
      ...fallback,
      id: randomUUID(),
      projectId,
      revisionId,
    });
    // The generation and media jobs are seeded from accepted fixtures, not
    // live model calls. All subsequent publication and render work is real.
    await service.checkpoint(
      media,
      sceneId,
      { fixture: true, asset: audio.asset },
      { fixture: true, cues: original.scenes[0]!.captions },
      audio.asset,
    );
    await service.queue.complete(
      leaseFor(media),
      service.mediaCompletion(media, original),
    );
    const frozen = FrozenManifestResponseSchema.parse(
      await (await checked(path + "/manifest", 200)).json(),
    );
    assert.deepEqual(frozen.manifest, original);
    if (mode === "browser-seed") {
      await writeFile(
        resolve(target, "browser-seed.json"),
        JSON.stringify(
          {
            projectId,
            revisionId,
            originalId: original.id,
            imageId,
            imageHash,
          },
          null,
          2,
        ) + "\n",
        { flag: "wx", mode: 0o600 },
      );
      console.log(
        "PASS: Private database and media fixtures prepared for real browser.",
      );
      return;
    }
    const attach = {
      action: "attach" as const,
      expectedManifestId: original.id,
      sceneId,
      assetId: imageId,
      sha256: imageHash,
    };
    const edit = path + "/illustration";
    await checked("illustrations", 404);
    await checked(edit, 404, post(attach));
    process.env.FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT = "1";
    const listing = IllustrationAssetListResponseSchema.parse(
      await (await checked("illustrations?limit=1", 200)).json(),
    );
    assert.deepEqual(listing, { assets: [receipt.asset], nextCursor: null });
    await checked("illustrations?limit=101", 400);
    await checked("illustrations?limit=1&limit=2", 400);
    const preview = "assets/" + imageId + "/illustration/" + imageHash;
    const response = await checked(preview, 200);
    assert.equal(response.headers.get("etag"), '"' + imageHash + '"');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), image.bytes);
    const range = await checked(preview, 206, {
      headers: { range: "bytes=0-31" },
    });
    assert.deepEqual(
      Buffer.from(await range.arrayBuffer()),
      image.bytes.subarray(0, 32),
    );
    await checked("assets/" + imageId + "/illustration/" + "f".repeat(64), 409);
    await checked(edit, 403, {
      ...post(attach),
      headers: {
        "content-type": "application/json",
        origin: "http://evil.example",
      },
    });
    await checked(edit, 409, post({ ...attach, sha256: "f".repeat(64) }));
    const receiptPath = resolve(store.root, imageId, "generation.json");
    const held = resolve(target, "held-receipt.json");
    await rename(receiptPath, held);
    try {
      await checked(preview, 409);
      await checked(edit, 409, post(attach));
    } finally {
      await rename(held, receiptPath);
    }
    assert.equal((await service.get(revisionId)).manifestId, original.id);
    assert.equal(
      (await pool.query("SELECT count(*) FROM frozen_manifests")).rows[0]
        ?.count,
      "1",
    );
    const competing = await Promise.all([
      call(edit, post(attach)),
      call(edit, post(attach)),
    ]);
    assert.deepEqual(competing.map((item) => item.status).sort(), [201, 409]);
    const attached = FrozenManifestResponseSchema.parse(
      await competing.find((item) => item.status === 201)!.json(),
    );
    assert.deepEqual(
      attached.manifest,
      replaceSceneIllustration(
        original,
        attach,
        attached.manifest.id,
        receipt.asset,
      ),
    );
    await checked(edit, 409, post(attach));
    const removed = FrozenManifestResponseSchema.parse(
      await (
        await checked(
          edit,
          201,
          post({
            action: "remove",
            expectedManifestId: attached.manifest.id,
            sceneId,
          }),
        )
      ).json(),
    );
    assert.deepEqual(removed.manifest, {
      ...original,
      id: removed.manifest.id,
    });
    const final = FrozenManifestResponseSchema.parse(
      await (
        await checked(
          edit,
          201,
          post({
            ...attach,
            expectedManifestId: removed.manifest.id,
          }),
        )
      ).json(),
    );
    assert.deepEqual(final.manifest, {
      ...attached.manifest,
      id: final.manifest.id,
    });
    assert.equal(final.sha256, manifestHash(final.manifest));
    assert.deepEqual(await service.lifecycle.getFrozen(original.id), frozen);
    assert.deepEqual(
      await service.lifecycle.getFrozen(attached.manifest.id),
      attached,
    );
    assert.deepEqual(
      await service.lifecycle.getFrozen(removed.manifest.id),
      removed,
    );
    assert.deepEqual(videoCaptions(final.manifest), videoCaptions(original));
    console.log(
      "PASS: real API handler discovery, preview bytes, receipt rejection, competing edits, removal and immutable successors.",
    );

    await checked(
      path + "/jobs",
      409,
      post({ kind: "render", expectedManifestId: original.id }),
    );
    const render = SubmitJobResponseSchema.parse(
      await (
        await checked(
          path + "/jobs",
          202,
          post({
            kind: "render",
            expectedManifestId: final.manifest.id,
          }),
        )
      ).json(),
    );
    await checked(
      edit,
      409,
      post({
        action: "remove",
        expectedManifestId: final.manifest.id,
        sceneId,
      }),
    );
    const handler = productionHandlers(service).render;
    assert(handler);
    await runWorker(
      service.queue,
      { render: handler },
      {
        ...claim,
        once: true,
        signal: controller.signal,
      },
    );
    const state = await service.get(revisionId);
    assert.equal(state.render?.id, render.jobId);
    assert.equal(state.render?.status, "completed");
    assert.equal(state.render?.attempt, 1);
    assert(state.exportId);
    const exportPath = "exports/" + state.exportId;
    const details = ExportDetailResponseSchema.parse(
      await (await checked(exportPath, 200)).json(),
    );
    assert.equal(details.jobId, render.jobId);
    assert.deepEqual(details.manifest, final.manifest);
    assert.equal(details.manifestSha256, final.sha256);
    assert(details.artifacts);
    assert.equal(Object.keys(details.artifacts.files).length, 8);
    const downloaded = new Map<string, Buffer>();
    for (const [file, fingerprint] of Object.entries(details.artifacts.files)) {
      const bytes = Buffer.from(
        await (await checked(exportPath + "/files/" + file, 200)).arrayBuffer(),
      );
      assert.equal(bytes.length, fingerprint.sizeBytes);
      assert.equal(sha(bytes), fingerprint.sha256);
      assert.deepEqual(
        bytes,
        await readFile(resolve(data, "exports", state.exportId, file)),
      );
      downloaded.set(file, bytes);
    }
    const captions = videoCaptions(final.manifest);
    assert.equal(
      downloaded.get("captions.srt")?.toString("utf8"),
      captions.srt,
    );
    assert.equal(
      downloaded.get("captions.vtt")?.toString("utf8"),
      captions.vtt,
    );
    const video = downloaded.get("video.mp4")!;
    const partial = await checked(exportPath + "/files/video.mp4", 206, {
      headers: { range: "bytes=0-63" },
    });
    assert.deepEqual(
      Buffer.from(await partial.arrayBuffer()),
      video.subarray(0, 64),
    );
    await checked(exportPath + "/files/video.mp4", 416, {
      headers: { range: "bytes=999999999-" },
    });
    assert.deepEqual(
      await service.lifecycle.getFrozen(final.manifest.id),
      final,
    );
    assert.equal(
      (await pool.query("SELECT count(*) FROM frozen_manifests")).rows[0]
        ?.count,
      "4",
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*) FROM jobs WHERE status IN ('queued','running')",
        )
      ).rows[0]?.count,
      "0",
    );
    assert.deepEqual(await store.readIllustration(imageId), receipt);
    await writeFile(
      resolve(target, "publication-outcome.json"),
      JSON.stringify(
        {
          passed: true,
          projectId,
          revisionId,
          renderJobId: render.jobId,
          exportId: state.exportId,
          manifestId: final.manifest.id,
          manifestSha256: final.sha256,
          verifiedSnapshots: 4,
          verifiedExportFiles: 8,
          renderAttempts: 1,
          imageId,
          imageSha256: imageHash,
          video: details.artifacts.video,
          seededStoryboardAndNarration: true,
          apiHandlerQualified: true,
          browserQualified: false,
          additionalInference: false,
          deploymentAuthorized: false,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    console.log(
      "PASS: real Worker queue completion, eight verified export downloads and range checks.",
    );
  } finally {
    await pool.end();
  }
}

process.once("SIGINT", abort);
process.once("SIGTERM", abort);
main()
  .catch((error: unknown) => {
    // Assertion text can contain local paths, not connection credentials.
    console.error(
      error instanceof assert.AssertionError
        ? error.message
        : "Illustration workflow qualification failed.",
    );
    process.exitCode = 1;
  })
  .finally(() => {
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
  });
