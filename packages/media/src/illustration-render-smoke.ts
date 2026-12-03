import assert from "node:assert/strict";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { VideoManifestSchema } from "@framepilot/schemas";
import { LocalAssetStore } from "./store.ts";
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
const snapshot = structuredClone(original);
const landscape = await attachVerifiedIllustration(store, original, {
  manifestId: "fp036-illustrated-landscape",
  sceneId: "intro",
  assetId,
});
const portraitSource = VideoManifestSchema.parse({
  ...original,
  id: "fp036-portrait-source",
  format: { width: 1080, height: 1920, fps: 30 },
});
const portrait = await attachVerifiedIllustration(store, portraitSource, {
  manifestId: "fp036-illustrated-portrait",
  sceneId: "intro",
  assetId,
});
assert.deepEqual(original, snapshot);
await stageVerifiedIllustrations(
  store,
  landscape,
  join(target, "public"),
  process.env.FFMPEG_PATH ?? "ffmpeg",
);
for (const [name, manifest] of [
  ["landscape", landscape],
  ["portrait", portrait],
  ["fallback", original],
] as const) {
  await writeFile(
    join(target, name + ".json"),
    JSON.stringify({ manifest }, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
}
console.log("VERIFIED ILLUSTRATION SUCCESSOR AND STAGING PREPARED");
