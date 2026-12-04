import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { cp, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import {
  inspectPcmWav,
  LocalAssetStore,
  verifyStoredIllustration,
} from "../packages/media/src/index.ts";
import {
  findWorkspaceRoot,
  loadRuntimeConfig,
} from "../packages/runtime/src/index.ts";
import {
  CreativeBriefSchema,
  FIGURE_ACTION_POSES,
  StoryboardSchema,
  VideoManifestSchema,
} from "../packages/schemas/src/index.ts";
import {
  createPool,
  leaseFor,
  migrate,
  repositories,
  WorkflowService,
} from "../packages/storage/src/index.ts";

const imageId = "35643cd4-976b-4126-8815-06d37109f69d";
const imageHash =
  "0c975c2de037da52354694f0f59cc24d5fdd71892c2160b3a34a218bfa9c7fcf";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = async (path) => JSON.parse(await readFile(path, "utf8"));

// Non-silent synthetic PCM is required by the production narration validator.
// Distinct low-amplitude tones verify the audio pipeline, not speech quality.
function tone(index) {
  const rate = 24000;
  const samples = 2 * rate;
  const b = Buffer.alloc(44 + samples * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const envelope = Math.min(1, i / 240, (samples - 1 - i) / 240);
    const value = Math.round(
      500 * envelope * Math.sin((2 * Math.PI * (220 + index * 20) * i) / rate),
    );
    b.writeInt16LE(value, 44 + i * 2);
  }
  const pcm = inspectPcmWav(b);
  assert.equal(pcm.sampleRate, 24000);
  assert.equal(pcm.durationMs, 2000);
  assert(pcm.peak > 0);
  return b;
}

async function main() {
  const root = findWorkspaceRoot();
  const evidence = await realpath(resolve(root, "tmp/fp037"));
  const arg = process.env.FP037_TARGET;
  const nonce = process.env.FP037_DATABASE_NONCE;
  const connection = process.env.DATABASE_URL;
  const orientation = process.env.FP037_ORIENTATION;
  assert(arg && nonce && connection);
  assert(orientation === "landscape" || orientation === "portrait");
  assert.match(nonce, /^[a-f0-9]{16}$/);
  assert.equal(process.env.FP037_BROWSER_QUALIFICATION, "1");
  assert.equal(process.env.FP037_COMPILED_QUALIFICATION, "1");
  assert.equal(process.env.FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT, "0");
  const target = await realpath(arg);
  assert.equal(dirname(target), evidence);
  assert.match(
    basename(target),
    /^compiled-(landscape|portrait)-[a-zA-Z0-9_-]+$/,
  );
  assert(basename(target).startsWith("compiled-" + orientation + "-"));
  const name = "fp037_" + nonce;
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
    assert.equal(
      (
        await pool.query(
          "SELECT count(*) FROM pg_tables WHERE schemaname='public'",
        )
      ).rows[0].count,
      "0",
    );
    assert.deepEqual(
      await migrate(pool),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    );
    assert.deepEqual(await migrate(pool), []);
    const store = await LocalAssetStore.create(data);
    const source = resolve(
      root,
      "tmp/fp036/native-cli-verification-feany6f6/data/assets",
      imageId,
    );
    await cp(source, resolve(store.root, imageId), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    const receipt = await store.readIllustration(imageId);
    assert.equal(receipt.asset.sha256, imageHash);
    assert.equal(sha((await store.read(imageId)).bytes), imageHash);
    await verifyStoredIllustration(store, receipt.asset, config.ffmpegPath);
    await repositories(pool).assets.registerIllustration(receipt);
    const fixture = async (type) =>
      VideoManifestSchema.parse(
        (await json(resolve(root, "examples/registry", type + ".json")))
          .manifest,
      );
    const first = await fixture("typography");
    const format =
      orientation === "landscape"
        ? { width: 1920, height: 1080, fps: 30 }
        : { width: 1080, height: 1920, fps: 30 };
    const types = [
      "diagram",
      "line-chart",
      "bar-chart",
      "comparison",
      "whiteboard",
      "quote",
    ];
    const scenes = [
      first.scenes[0].scene,
      {
        ...first.scenes[0].scene,
        props: { headline: "Static typography fixture", animation: "fade-up" },
      },
    ];
    for (const type of types)
      scenes.push((await fixture(type)).scenes[0].scene);
    for (const action of [
      "walking-cycle",
      "celebrating",
      "waving",
      "presenting",
    ]) {
      scenes.push({
        id: action,
        type: "stick-figure",
        narration: "Synthetic fixture for " + action + ".",
        estimatedDurationSec: 2,
        props: {
          character: "person",
          pose: FIGURE_ACTION_POSES[action],
          emotion: "happy",
          animation: "idle",
          action,
          ...(action === "presenting"
            ? {
                presentation: {
                  title: "Review the result",
                  points: ["First point", "Second point"],
                },
              }
            : {}),
        },
      });
    }
    const board = StoryboardSchema.parse({
      schemaVersion: 1,
      title: "FP-037 mixed registry " + orientation,
      themeId: first.theme.id,
      format,
      scenes: scenes.map((scene, index) => ({
        ...scene,
        id: "scene-" + (index + 1),
        estimatedDurationSec: 2,
        narration: "Synthetic qualification audio " + (index + 1) + ".",
      })),
    });
    assert.equal(board.scenes.length, 12);
    assert.equal(new Set(board.scenes.map((scene) => scene.type)).size, 8);
    const brief = CreativeBriefSchema.parse({
      ...(await json(resolve(root, "examples/creative-brief.json"))),
      targetDurationSec: 24,
      format,
      themeId: board.themeId,
    });
    const service = new WorkflowService(pool);
    const { projectId, revisionId } = await service.create(
      board.title,
      brief,
      first.theme,
    );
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
        { model: "qualification-fixture", promptVersion: "fp037" },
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
    const assets = [];
    const entries = [];
    for (const [index, scene] of board.scenes.entries()) {
      const asset = await store.put(tone(index), {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 2000,
        provenance: { source: "built-in", provider: "qualification-tone" },
      });
      assets.push(asset);
      const captions = [
        {
          id: "cue-" + index,
          startMs: 100,
          endMs: 1400,
          text: scene.narration,
        },
      ];
      entries.push({
        scene,
        startFrame: index * 60,
        durationInFrames: 60,
        audioAssetId: asset.id,
        audioDurationMs: 2000,
        assetIds: [],
        captions,
        transition: { type: "cut" },
      });
      await service.checkpoint(
        media,
        scene.id,
        { fixture: true, asset },
        { fixture: true, cues: captions },
        asset,
      );
    }
    const original = VideoManifestSchema.parse({
      schemaVersion: 1,
      id: randomUUID(),
      projectId,
      revisionId,
      title: board.title,
      format,
      theme: first.theme,
      durationInFrames: 720,
      componentVersion: first.componentVersion,
      seed: first.seed,
      assets,
      scenes: entries,
    });
    await service.queue.complete(
      leaseFor(media),
      service.mediaCompletion(media, original),
    );
    const frozen = await service.lifecycle.getFrozen(original.id);
    assert.deepEqual(frozen?.manifest, original);
    await writeFile(
      resolve(target, "browser-seed.json"),
      JSON.stringify(
        {
          projectId,
          revisionId,
          originalId: original.id,
          imageId,
          imageHash,
          orientation,
          durationInFrames: original.durationInFrames,
          sceneCount: original.scenes.length,
          syntheticAudio: true,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    console.log(
      "PASS: Real private database and synthetic mixed media fixture seeded.",
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  // Avoid displaying connection strings or disposable credentials.
  console.error("Mixed fixture seeding failed:", error?.name ?? "Error");
  process.exitCode = 1;
});
