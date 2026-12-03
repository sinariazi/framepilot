import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ComfyImageProvider } from "./comfy-image.ts";
import { LocalAssetStore } from "./store.ts";

const directory = process.env.FP036_BENCHMARK_DIR;
assert(directory, "Run through the private native benchmark supervisor.");
const root = await realpath(directory);
const provider = new ComfyImageProvider({
  origin: "http://127.0.0.1:8188",
  checkpoint: "v1-5-pruned-emaonly-fp16.safetensors",
  checkpointSha256:
    "e9476a13728cd75d8279f6ec8bad753a66a1957ca375a1464dc63b37db6e3916",
  license: "CreativeML Open RAIL-M",
  ffmpegPath: process.env.FP036_FFMPEG_PATH ?? "ffmpeg",
  timeoutMs: 900000,
});
const request = {
  prompt:
    "A detailed editorial illustration of a solitary tree on a green hill, " +
    "distant mountains, morning sunlight, soft painted textures, no text",
  width: 512,
  height: 512,
  seed: 42,
};
const data = join(root, "data");
const record = await provider.generateAndStore(
  await LocalAssetStore.create(data),
  request,
);
const reopened = await LocalAssetStore.create(data);
const loaded = await reopened.read(record.asset.id);
assert.deepEqual(loaded.asset, record.asset);
assert.equal(
  createHash("sha256").update(loaded.bytes).digest("hex"),
  record.evidence.imageSha256,
);
const receipt = join(root, "generation.json");
await writeFile(receipt, JSON.stringify(record, null, 2) + "\n", {
  flag: "wx",
  mode: 0o600,
});
assert.deepEqual(JSON.parse(await readFile(receipt, "utf8")), record);
console.log(JSON.stringify(record, null, 2));
console.log("COMFY REAL IMAGE PROVIDER READBACK VERIFIED");
