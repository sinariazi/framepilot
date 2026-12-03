import assert from "node:assert/strict";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { VideoManifestSchema } from "@framepilot/schemas";
import { LocalAssetStore } from "./store.ts";
import { inspectPcmWav } from "./wav.ts";
import {
  attachVerifiedIllustration,
  stageVerifiedIllustrations,
} from "./illustration-attachment.ts";

const sourceArg = process.env.FP036_SOURCE;
const targetArg = process.env.FP036_TARGET;
const assetId = process.env.FP036_ASSET_ID;
assert(sourceArg && targetArg && assetId);
const source = await realpath(sourceArg);
const target = await realpath(targetArg);
assert(source !== target);
const store = await LocalAssetStore.create(join(source, "data"));
const original = VideoManifestSchema.parse(
  JSON.parse(
    await readFile(
      new URL("../../../examples/registry/typography.json", import.meta.url),
      "utf8",
    ),
  ).manifest,
);
const wav = await readFile(join(target, "narration.wav"));
const pcm = inspectPcmWav(wav);
assert.equal(pcm.sampleRate, 24000);
assert(pcm.peak > 100 && pcm.durationMs >= 1000 && pcm.durationMs <= 15000);
const fixtureStore = await LocalAssetStore.create(join(target, "data"));
const audio = await fixtureStore.put(wav, {
  kind: "audio",
  mimeType: "audio/wav",
  durationMs: pcm.durationMs,
  provenance: { source: "built-in", provider: "macOS speech fixture" },
});
const loaded = await fixtureStore.read(audio.id);
assert.deepEqual(loaded.asset, audio);
assert(Buffer.from(loaded.bytes).equals(wav));

const durationInFrames = Math.ceil((pcm.durationMs * 30) / 1000);
const silent = VideoManifestSchema.parse({
  ...original,
  durationInFrames,
  scenes: original.scenes.map((entry) => ({
    ...entry,
    durationInFrames,
    scene: {
      ...entry.scene,
      estimatedDurationSec: Math.ceil(pcm.durationMs / 1000),
    },
  })),
});
const illustrated = await attachVerifiedIllustration(store, silent, {
  manifestId: "fp036-narrated-illustration",
  sceneId: "intro",
  assetId,
});
await stageVerifiedIllustrations(
  store,
  illustrated,
  join(target, "public"),
  process.env.FFMPEG_PATH ?? "ffmpeg",
);
const entry = illustrated.scenes[0]!;
const manifest = VideoManifestSchema.parse({
  ...illustrated,
  assets: [...illustrated.assets, audio],
  scenes: [
    {
      ...entry,
      audioAssetId: audio.id,
      audioDurationMs: pcm.durationMs,
      captions: [
        {
          id: "fixture-caption",
          startMs: 0,
          endMs: pcm.durationMs,
          text: entry.scene.narration,
        },
      ],
    },
  ],
});
await mkdir(join(target, "public", "narration"), { mode: 0o700 });
await writeFile(
  join(target, "public", "narration", audio.id + ".wav"),
  loaded.bytes,
  { mode: 0o600, flag: "wx" },
);
for (const mode of ["burned-in", "sidecar"] as const) {
  await writeFile(
    join(target, mode + ".json"),
    JSON.stringify({ manifest, captionMode: mode }, null, 2) + "\n",
    { mode: 0o600, flag: "wx" },
  );
}
await writeFile(
  join(target, "fixture-audio.json"),
  JSON.stringify({ audio, pcm, durationInFrames }, null, 2) + "\n",
  { mode: 0o600, flag: "wx" },
);
console.log("VERIFIED NARRATED ILLUSTRATION FIXTURE PREPARED");
