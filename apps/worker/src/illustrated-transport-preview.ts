import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { LocalAssetStore } from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  narratedRenderDeadlines,
  VideoManifestSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { manifestHash } from "@framepilot/storage";
import {
  compileVisualRevision,
  type VisualEdit,
} from "./documentary-visual-revision.ts";
import { runSupervised } from "./process-supervisor.ts";
import { verifyExport } from "./export-artifacts.ts";
import pilot from "../../../examples/qualification/fp059-page-load-motion-pilot.json" with { type: "json" };

const sha = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const sourceHash =
  "4908da5fc1781ce09d3e1d78fd1b97c86ee3bae01c74ea1fe9fc4b59a3d8025b";

async function main() {
  assert.deepEqual(process.argv.slice(2), ["--private-illustrated-transport"]);
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const source = join(tmp, "fp059-full-preview-7CcqLrOQ");
  assert.equal(await realpath(source), source);
  const output = await realpath(
    process.env.FRAMEPILOT_TRANSPORT_PREVIEW_TARGET ?? "",
  );
  assert.equal(dirname(output), tmp);
  assert.match(basename(output), /^fp060-transport-preview-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(output)).mode & 0o077, 0);
  assert.equal((await readdir(output)).length, 0);
  const original = await readFile(join(source, "measured-manifest.json"));
  assert.equal(sha(original), sourceHash);
  const master = VideoManifestSchema.parse(
    JSON.parse(original.toString("utf8")),
  );
  const entry = master.scenes.find(
    (item) => item.scene.id === "episode-03-scene-03",
  );
  assert(
    entry?.audioAssetId &&
      entry.captions.length &&
      !entry.choreography &&
      !entry.illustration,
  );
  const asset = master.assets.find((item) => item.id === entry.audioAssetId);
  assert(asset?.kind === "audio");
  const curated = pilot.edits.find((item) => item.sceneId === entry.scene.id);
  assert(curated && curated.visual.type === "diagram");
  assert.equal(curated.expectedNarration, entry.scene.narration);
  const labels = ["SYN", "SYN-ACK", "ACK"];
  assert.equal(curated.cueAnchors.length, 3);
  const messages = curated.cueAnchors.map((anchor, index) => {
    const [from, to] = anchor.edge.split(":");
    return { from, to, label: labels[index]! };
  });
  const edit: VisualEdit = {
    sceneId: curated.sceneId,
    expectedNarration: curated.expectedNarration,
    visual: {
      type: "diagram",
      props: {
        ...curated.visual.props,
        transportPresentation: { version: 1, messages },
      },
    },
    cueAnchors: curated.cueAnchors.map((anchor) => ({
      type: "packet" as const,
      edge: anchor.edge,
      phrase: anchor.phrase,
    })),
  };
  const data = join(output, "assets");
  await mkdir(join(data, "assets"), { recursive: true, mode: 0o700 });
  const from = join(source, "assets", "assets", asset.id);
  assert.equal(await realpath(from), from);
  await cp(from, join(data, "assets", asset.id), {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  const store = await LocalAssetStore.create(data);
  const loaded = await store.read(asset.id);
  assert.deepEqual(loaded.asset, asset);
  assert.equal(sha(loaded.bytes), asset.sha256);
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
  const formats: { name: string; format: VideoFormat }[] = [
    { name: "landscape", format: { width: 1920, height: 1080, fps: 30 } },
    { name: "portrait", format: { width: 1080, height: 1920, fps: 30 } },
  ];
  const reports = [];
  for (const { name, format } of formats) {
    assert.equal(format.fps, master.format.fps);
    const isolated = VideoManifestSchema.parse({
      ...master,
      format,
      assets: [asset],
      scenes: [{ ...entry, startFrame: 0, transition: { type: "cut" } }],
      durationInFrames: entry.durationInFrames,
    });
    const { manifest, results } = compileVisualRevision(isolated, [edit], {
      id: randomUUID(),
      revisionId: randomUUID(),
    });
    const resolved = manifest.scenes[0]!;
    assert.equal(results[0]?.status, "bound");
    assert.equal(results[0]?.cues, 3);
    assert.deepEqual(resolved.captions, entry.captions);
    assert.equal(resolved.audioAssetId, entry.audioAssetId);
    assert.equal(resolved.audioDurationMs, entry.audioDurationMs);
    assert.equal(resolved.durationInFrames, entry.durationInFrames);
    assert.equal(resolved.scene.narration, entry.scene.narration);
    const events = resolved.choreography!.objectAnimation.plan.events;
    assert.equal(events.length, 3);
    const runId = randomUUID();
    const directory = join(root, "data", "cli", runId);
    await mkdir(directory, { mode: 0o700 });
    await mkdir(join(directory, "audio-manifests"), { mode: 0o700 });
    const input = serial(manifest);
    const hash = sha(input);
    await writeFile(join(directory, "audio-manifests", hash + ".json"), input, {
      flag: "wx",
      mode: 0o600,
    });
    const signal = AbortSignal.timeout(600000);
    console.log("Rendering " + name + " " + entry.durationInFrames + " frames");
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
    assert.equal(metadata.video.frames, entry.durationInFrames);
    const copied = join(output, name + "-export");
    await cp(exported, copied, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    const video = join(copied, "video.mp4");
    reports.push({
      name,
      format,
      video,
      videoSha256: sha(await readFile(video)),
      frames: entry.durationInFrames,
      events,
      manifestSha256: hash,
    });
  }
  assert.equal(
    sha(await readFile(join(source, "measured-manifest.json"))),
    sourceHash,
  );
  const report = {
    status: "verified-private-illustrated-transport",
    sourceManifestSha256: sourceHash,
    sceneId: entry.scene.id,
    originalStartFrame: entry.startFrame,
    durationSec: entry.durationInFrames / master.format.fps,
    mediaUnchanged: true,
    originalAudioSha256: asset.sha256,
    newHostedRequests: 0,
    editorialApproval: false,
    visualQualityApproved: false,
    productionDeployment: false,
    reports,
  };
  await writeFile(join(output, "preview-report.json"), serial(report), {
    flag: "wx",
    mode: 0o600,
  });
  console.log(serial(report));
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Illustrated preview failed.",
  );
  process.exitCode = 1;
});
