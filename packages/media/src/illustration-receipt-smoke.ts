import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { StoredIllustrationSchema } from "@framepilot/schemas";
import { LocalAssetStore } from "./store.ts";

const sourceArg = process.env.FP036_SOURCE;
const targetArg = process.env.FP036_TARGET;
assert(sourceArg && targetArg, "Explicit isolated source and target required.");
const source = await realpath(sourceArg);
const target = await realpath(targetArg);
assert(source !== target);
const receipt = StoredIllustrationSchema.parse(
  JSON.parse(await readFile(join(source, "generation.json"), "utf8")),
);
const original = await LocalAssetStore.create(join(source, "data"));
const loaded = await original.read(receipt.asset.id);
assert.deepEqual(loaded.asset, receipt.asset);
const store = await LocalAssetStore.create(join(target, "data"));
const asset = await store.put(loaded.bytes, {
  kind: "image",
  mimeType: "image/png",
  width: receipt.evidence.width,
  height: receipt.evidence.height,
  provenance: receipt.asset.provenance,
});
const saved = await store.recordIllustration({
  asset,
  evidence: receipt.evidence,
});
const reopened = await LocalAssetStore.create(join(target, "data"));
assert.deepEqual(await reopened.readIllustration(asset.id), saved);
assert.deepEqual((await reopened.read(asset.id)).bytes, loaded.bytes);
assert.notEqual(asset.id, receipt.asset.id);
console.log(JSON.stringify(saved, null, 2));
console.log("REAL ILLUSTRATION RECEIPT PERSISTENCE VERIFIED");
