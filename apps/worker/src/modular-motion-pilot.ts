import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  realpath,
  readdir,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { LocalAssetStore } from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { narratedRenderDeadlines } from "@framepilot/schemas";
import { manifestHash } from "@framepilot/storage";
import { partitionModularManifest } from "../../cli/src/modular-render.ts";
import {
  compileVisualRevision,
  type VisualEdit,
} from "./documentary-visual-revision.ts";
import { runSupervised } from "./process-supervisor.ts";
import { verifyExport } from "./export-artifacts.ts";
import pilot from "../../../examples/qualification/fp059-page-load-motion-pilot.json" with { type: "json" };

const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
async function fileHash(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
async function main() {
  assert.deepEqual(process.argv.slice(2), ["--private-motion-pilot"]);
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const source = join(tmp, "fp059-full-preview-7CcqLrOQ");
  assert.equal(await realpath(source), source);
  const output = await realpath(
    process.env.FRAMEPILOT_MOTION_PILOT_TARGET ?? "",
  );
  assert.equal(dirname(output), tmp);
  assert.match(basename(output), /^fp059-motion-pilot-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(output)).mode & 0o077, 0);
  assert.equal((await readdir(output)).length, 0);
  const masterBytes = await readFile(join(source, "measured-manifest.json"));
  const masterHash = digest(masterBytes);
  assert.equal(
    masterHash,
    "4908da5fc1781ce09d3e1d78fd1b97c86ee3bae01c74ea1fe9fc4b59a3d8025b",
  );
  const { manifest: master, episodes } = partitionModularManifest(
    JSON.parse(masterBytes.toString("utf8")),
  );
  assert.equal(master.title, pilot.source);
  assert.equal(master.durationInFrames, 29323);
  assert.equal(episodes.length, 8);
  const original = episodes[pilot.chapter - 1]!;
  assert.equal(original.manifest.durationInFrames, 3781);
  const baselineRun = join(
    root,
    "data",
    "cli",
    "25e40e08-1e19-446d-86e9-6fffc4d54c4c",
  );
  const baselineMaster = join(
    baselineRun,
    "narrated-exports",
    masterHash + "-burned-in",
  );
  assert.equal(
    await fileHash(join(baselineMaster, "video.mp4")),
    "0e7a4fde4a5a6858cb09c6b09e8ccb2bb52e0ccf042671ec4c824413674bfe72",
  );
  const approval = JSON.parse(
    await readFile(join(baselineMaster, "approval.json"), "utf8"),
  );
  assert.equal(
    approval.episodeManifestSha256[pilot.chapter - 1],
    original.hash,
  );
  const baseline = join(
    baselineRun,
    "narrated-exports",
    original.hash + "-burned-in",
  );
  assert.equal(await fileHash(join(baseline, "manifest.json")), original.hash);
  const baselineVideoSha256 = await fileHash(join(baseline, "video.mp4"));
  assert.equal(
    baselineVideoSha256,
    approval.episodeVideoSha256[pilot.chapter - 1],
  );
  // Explicit typed curated edits; no provider call and no source mutation.
  const edits: VisualEdit[] = pilot.edits.map((edit) => ({
    ...edit,
    cueAnchors: edit.cueAnchors.map((anchor) => {
      assert.equal(anchor.type, "packet");
      return {
        type: "packet" as const,
        edge: anchor.edge,
        phrase: anchor.phrase,
      };
    }),
  }));
  assert.equal(edits.length, 8);
  const { manifest, results } = compileVisualRevision(
    original.manifest,
    edits,
    { id: randomUUID(), revisionId: randomUUID() },
  );
  const mediaOnly = (value: typeof manifest) => ({
    assets: value.assets,
    durationInFrames: value.durationInFrames,
    format: value.format,
    scenes: value.scenes.map((entry) => ({
      id: entry.scene.id,
      narration: entry.scene.narration,
      estimatedDurationSec: entry.scene.estimatedDurationSec,
      startFrame: entry.startFrame,
      durationInFrames: entry.durationInFrames,
      audioAssetId: entry.audioAssetId,
      audioDurationMs: entry.audioDurationMs,
      captions: entry.captions,
      transition: entry.transition,
    })),
  });
  assert.deepEqual(mediaOnly(manifest), mediaOnly(original.manifest));
  const save = async (name: string, value: unknown) =>
    writeFile(join(output, name), serial(value), { flag: "wx", mode: 0o600 });
  await save("pilot-manifest.json", manifest);
  await save("visual-revision-report.json", {
    baselineManifestSha256: original.hash,
    baselineVideoSha256,
    sourceMasterSha256: masterHash,
    chapter: pilot.chapter,
    scenes: 8,
    frames: manifest.durationInFrames,
    mediaUnchanged: true,
    results,
    editorialApproval: false,
    newHostedRequests: 0,
    productionDeployment: false,
  });
  console.log(serial(results));
  const data = join(output, "assets");
  await mkdir(join(data, "assets"), { recursive: true, mode: 0o700 });
  for (const asset of manifest.assets) {
    assert.equal(asset.kind, "audio");
    const from = join(source, "assets", "assets", asset.id);
    assert.equal(await realpath(from), from);
    await cp(from, join(data, "assets", asset.id), {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
  }
  const store = await LocalAssetStore.create(data);
  for (const asset of manifest.assets) {
    const loaded = await store.read(asset.id);
    assert.deepEqual(loaded.asset, asset);
    assert.equal(digest(Buffer.from(loaded.bytes)), asset.sha256);
  }
  process.env.DATABASE_URL = "";
  process.env.AI_GATEWAY_API_KEY = "";
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
  process.env.OLLAMA_MODEL = "qwen3:4b";
  process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA = "0";
  process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA = "0";
  process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION = "0";
  process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY = "0";
  process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
  process.env.FRAMEPILOT_DATA_DIR = data;
  const config = loadRuntimeConfig();
  const runId = randomUUID();
  const directory = join(root, "data", "cli", runId);
  await mkdir(directory, { mode: 0o700 });
  await mkdir(join(directory, "audio-manifests"), { mode: 0o700 });
  const input = serial(manifest);
  const hash = digest(input);
  await writeFile(join(directory, "audio-manifests", hash + ".json"), input, {
    flag: "wx",
    mode: 0o600,
  });
  await save("render-intent.json", {
    runId,
    hash,
    privateDiagnostic: true,
    editorialApproval: false,
  });
  const signal = AbortSignal.timeout(3600000);
  await runSupervised(
    process.execPath,
    [
      "--import",
      "tsx",
      resolve(root, "apps/cli/src/render-worker.ts"),
      runId,
      hash,
      manifest.id,
      manifest.projectId,
      manifest.revisionId,
    ],
    {
      cwd: resolve(root, "apps/worker"),
      signal,
      timeoutMs: narratedRenderDeadlines(manifest.durationInFrames)
        .supervisorMs,
    },
  );
  const exported = join(directory, "narrated-exports", hash + "-burned-in");
  const metadata = await verifyExport(
    exported,
    manifest,
    manifestHash(manifest),
    config,
    signal,
  );
  assert.equal(metadata.video.frames, 3781);
  assert.equal(
    await fileHash(join(baseline, "video.mp4")),
    baselineVideoSha256,
  );
  assert.equal(
    await fileHash(join(source, "measured-manifest.json")),
    masterHash,
  );
  const report = {
    status: "verified-private-motion-pilot",
    baseline: join(baseline, "video.mp4"),
    revised: join(exported, "video.mp4"),
    metadata,
    sourceMasterSha256: masterHash,
    frames: manifest.durationInFrames,
    scenes: 8,
    results,
    mediaUnchanged: true,
    editorialApproval: false,
    visualQualityApproved: false,
    newHostedRequests: 0,
    productionDeployment: false,
  };
  await save("motion-pilot-report.json", report);
  console.log(serial(report));
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Motion pilot failed.",
  );
  process.exitCode = 1;
});
