import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  writeFile,
} from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { LocalAssetStore } from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  VideoManifestSchema,
  narratedRenderDeadlines,
  replaceSceneIllustration,
  type VideoManifest,
} from "@framepilot/schemas";
import { manifestHash } from "@framepilot/storage";
import { videoCaptions } from "../../cli/src/narrated-render.ts";
import {
  attemptPaths,
  cleanAttempt,
  fingerprintExport,
  prepareAttempt,
  verifyExport,
} from "./export-artifacts.ts";
import { runSupervised } from "./process-supervisor.ts";

const controller = new AbortController();
const abort = () => controller.abort();
const hash = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const imageId = "1f092c92-1571-41a6-be90-b164f79f71f6";
const imageHash =
  "97529a4e3cf4c1bf7eefb5b02e09dc449f59af6885f4f33f418044aea4b55488";
const audioId = "087e9a28-a92b-4a76-bad4-6c3e818f7ab5";

async function absent(path: string) {
  try {
    await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  throw new Error("Unexpected existing path: " + path);
}

async function main() {
  const root = findWorkspaceRoot();
  const evidenceRoot = await realpath(resolve(root, "tmp/fp036"));
  const arg = process.env.FP036_TARGET;
  assert(arg, "Provide a fresh private qualification directory.");
  const target = await realpath(arg);
  assert.equal(dirname(target), evidenceRoot);
  assert.match(
    target.split("/").at(-1)!,
    /^worker-export-verification-[a-zA-Z0-9]+$/,
  );
  const data = resolve(target, "data");
  await absent(data);
  // No database, model calls or production asset storage.
  process.env.DATABASE_URL = "";
  process.env.FRAMEPILOT_DATA_DIR = data;
  process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434";
  process.env.OLLAMA_MODEL = "qwen3:4b";
  process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA = "0";
  process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA = "0";
  const config = loadRuntimeConfig();
  assert.equal(config.databaseUrl, undefined);
  assert.equal(config.dataDir, data);

  const receiptRoot = resolve(evidenceRoot, "receipt-verification-VCARquzW");
  const narrationRoot = resolve(evidenceRoot, "narrated-verification-YNKKeHVb");
  // The caller verifies the historical evidence checksums before and after.
  const source = await LocalAssetStore.create(resolve(receiptRoot, "data"));
  const speech = await LocalAssetStore.create(resolve(narrationRoot, "data"));
  const receipt = await source.readIllustration(imageId);
  const image = await source.read(imageId);
  const audio = await speech.read(audioId);
  assert.equal(image.asset.sha256, imageHash);
  assert.equal(hash(image.bytes), imageHash);
  const manifest = VideoManifestSchema.parse(
    JSON.parse(await readFile(resolve(narrationRoot, "burned-in.json"), "utf8"))
      .manifest,
  );
  assert.equal(manifest.durationInFrames, 120);
  assert.equal(manifest.scenes.length, 1);
  assert.deepEqual(
    manifest.assets.find((item) => item.id === imageId),
    image.asset,
  );
  assert.deepEqual(
    manifest.assets.find((item) => item.id === audioId),
    audio.asset,
  );

  const store = await LocalAssetStore.create(data);
  for (const [asset, bytes, extension] of [
    [image.asset, image.bytes, "png"],
    [audio.asset, audio.bytes, "wav"],
  ] as const) {
    const dir = resolve(store.root, asset.id);
    await mkdir(dir, { mode: 0o700 });
    await writeFile(
      resolve(dir, "asset.json"),
      JSON.stringify(asset, null, 2) + "\n",
      {
        flag: "wx",
        mode: 0o600,
      },
    );
    await writeFile(resolve(dir, "content." + extension), bytes, {
      flag: "wx",
      mode: 0o600,
    });
    assert.deepEqual(await store.read(asset.id), { asset, bytes });
  }
  await store.recordIllustration(receipt);
  assert.deepEqual(await store.readIllustration(imageId), receipt);
  const fallback = replaceSceneIllustration(
    manifest,
    {
      action: "remove",
      expectedManifestId: manifest.id,
      sceneId: manifest.scenes[0]!.scene.id,
    },
    randomUUID(),
  );
  assert.deepEqual(videoCaptions(manifest), videoCaptions(fallback));

  async function render(
    name: string,
    snapshot: VideoManifest,
    shouldReject = false,
  ) {
    const trial = randomUUID();
    const paths = attemptPaths(root, config.dataDir, trial);
    // The existing renderer requires a unique workspace data/cli attempt.
    // The asset store and final qualification outputs are outside production.
    await prepareAttempt(paths);
    try {
      const content = JSON.stringify(snapshot, null, 2) + "\n";
      const fileHash = hash(content);
      const inputDir = resolve(paths.directory, "audio-manifests");
      await mkdir(inputDir, { mode: 0o700 });
      await writeFile(resolve(inputDir, fileHash + ".json"), content, {
        flag: "wx",
        mode: 0o600,
      });
      const output = resolve(
        paths.directory,
        "narrated-exports",
        fileHash + "-burned-in",
      );
      console.log("Supervised render:", name, trial);
      const run = () =>
        runSupervised(
          process.execPath,
          [
            "--import",
            "tsx",
            resolve(root, "apps/cli/src/render-worker.ts"),
            trial,
            fileHash,
            snapshot.id,
            snapshot.projectId,
            snapshot.revisionId,
          ],
          {
            cwd: resolve(root, "apps/worker"),
            signal: controller.signal,
            timeoutMs: narratedRenderDeadlines(snapshot.durationInFrames)
              .supervisorMs,
          },
        );
      if (shouldReject) {
        await assert.rejects(run, /Supervised render failed/);
        controller.signal.throwIfAborted();
        await absent(output);
        console.log("PASS: missing receipt rejected without completed export.");
        return;
      }
      await run();
      const verified = await verifyExport(
        output,
        snapshot,
        manifestHash(snapshot),
        config,
        controller.signal,
      );
      assert.equal(Object.keys(verified.files).length, 8);
      const captions = videoCaptions(snapshot);
      assert.equal(
        await readFile(resolve(output, "captions.srt"), "utf8"),
        captions.srt,
      );
      assert.equal(
        await readFile(resolve(output, "captions.vtt"), "utf8"),
        captions.vtt,
      );
      assert.deepEqual(
        JSON.parse(
          await readFile(resolve(output, "render-props.json"), "utf8"),
        ),
        { manifest: snapshot, captionMode: "burned-in" },
      );
      const approval = JSON.parse(
        await readFile(resolve(output, "approval.json"), "utf8"),
      );
      assert.equal(approval.method, "approved-workflow-snapshot");
      assert.equal(approval.manifestSha256, fileHash);
      assert.equal(
        approval.propsSha256,
        verified.files["render-props.json"]?.sha256,
      );
      const saved = resolve(target, name);
      await absent(saved);
      await cp(output, saved, {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
      assert.deepEqual(await fingerprintExport(saved), verified.files);
      await writeFile(
        resolve(target, name + "-verified.json"),
        JSON.stringify(verified, null, 2) + "\n",
        {
          flag: "wx",
          mode: 0o600,
        },
      );
      console.log("PASS: eight verified export files:", name);
    } finally {
      await cleanAttempt(paths, false);
      await absent(paths.directory);
      await absent(paths.pending);
      await absent(paths.target);
    }
  }

  await render("illustrated", manifest);
  await render("fallback", fallback);
  const generation = resolve(store.root, imageId, "generation.json");
  const held = resolve(target, "held-generation.json");
  await absent(held);
  await rename(generation, held);
  try {
    await assert.rejects(store.readIllustration(imageId), {
      code: "NOT_FOUND",
    });
    await render("missing-receipt", manifest, true);
  } finally {
    await rename(held, generation);
  }
  assert.deepEqual(await store.readIllustration(imageId), receipt);
  assert.deepEqual(await store.read(imageId), image);
  assert.deepEqual(await store.read(audioId), audio);
  for (const name of ["captions.srt", "captions.vtt"]) {
    assert.deepEqual(
      await readFile(resolve(target, "illustrated", name)),
      await readFile(resolve(target, "fallback", name)),
    );
  }
  await writeFile(
    resolve(target, "supervised-outcome.json"),
    JSON.stringify(
      {
        verifiedExports: 2,
        verifiedExportFiles: 16,
        missingReceiptRejected: true,
        identicalSidecars: true,
        privateAssetsRestored: true,
        registeredJobs: 0,
        databasePublicationQualified: false,
        deploymentAuthorized: false,
      },
      null,
      2,
    ) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log("FP-036 SUPERVISED EXPORT QUALIFICATION PASSED");
}

process.once("SIGINT", abort);
process.once("SIGTERM", abort);
main()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : "Qualification failed.",
    );
    process.exitCode = 1;
  })
  .finally(() => {
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
  });
