import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { VideoManifestSchema } from "@framepilot/schemas";
import { inspectPcmWav } from "./wav.ts";
import { reconcileCaptionRecord } from "./caption-reconciliation.ts";
import { serializeSrt, serializeVtt } from "./captions.ts";

const sha = (data: Uint8Array | string) =>
  createHash("sha256").update(data).digest("hex");
async function main() {
  assert.equal(
    process.argv.length,
    3,
    "Supply retained measured evidence directory.",
  );
  const root = findWorkspaceRoot();
  const dir = resolve(root, process.argv[2]!);
  const rawBytes = await readFile(join(dir, "captions.json"));
  const manifestBytes = await readFile(join(dir, "source-manifest.json"));
  const manifest = VideoManifestSchema.parse(
    JSON.parse(manifestBytes.toString("utf8")),
  );
  assert.equal(manifest.scenes.length, 1);
  const entry = manifest.scenes[0]!;
  assert.ok(!entry.executionBinding, "Do not mutate a bound manifest.");
  const asset = manifest.assets.find((a) => a.id === entry.audioAssetId);
  assert.ok(asset?.kind === "audio" && asset.mimeType === "audio/wav");
  const speech = JSON.parse(await readFile(join(dir, "speech.json"), "utf8"));
  assert.equal(speech.provider, "kokoro-onnx-v1.0");
  assert.equal(speech.sceneId, entry.scene.id);
  assert.equal(speech.narrationHash, sha(entry.scene.narration));
  assert.deepEqual(speech.asset, asset);
  const wav = await readFile(join(dir, "narration.wav"));
  assert.equal(sha(wav), asset.sha256);
  assert.equal(wav.length, asset.sizeBytes);
  const pcm = inspectPcmWav(wav);
  assert.equal(pcm.durationMs, asset.durationMs);
  assert.equal(pcm.sampleRate, 24000);
  assert.ok(pcm.peak > 0);
  const input = JSON.parse(rawBytes.toString("utf8"));
  assert.deepEqual(input.cues, entry.captions);
  const source = {
    sceneId: entry.scene.id,
    narrationHash: speech.narrationHash as string,
    language: speech.language as string,
    asset,
    transcript: entry.scene.narration,
  };
  await mkdir(join(root, "tmp"), { recursive: true });
  const target = await mkdtemp(
    join(root, "tmp", "fp060-caption-reconciliation-"),
  );
  console.log("Evidence: " + target);
  const save = (name: string, value: unknown) =>
    writeFile(join(target, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  await writeFile(join(target, "raw-captions.json"), rawBytes, {
    flag: "wx",
    mode: 0o600,
  });
  try {
    const result = reconcileCaptionRecord(input, source);
    await save("reconciliation.json", {
      ...result,
      sourceManifestSha256: sha(manifestBytes),
      rawCaptionSha256: sha(rawBytes),
      audioSha256: sha(wav),
      newInference: 0,
      newSpeech: 0,
      newCaptionAlignment: 0,
      existingBindingChanged: false,
      productionMutation: false,
      editorialApproval: false,
    });
    await save("corrected-captions.json", result.corrected);
    await writeFile(
      join(target, "captions.srt"),
      serializeSrt(result.corrected.cues, asset.durationMs),
      { flag: "wx", mode: 0o600 },
    );
    await writeFile(
      join(target, "captions.vtt"),
      serializeVtt(result.corrected.cues, asset.durationMs),
      { flag: "wx", mode: 0o600 },
    );
    console.log(
      JSON.stringify(
        {
          status: "review-required",
          changes: result.changes,
          timingChanged: false,
          rawPreserved: true,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    await save("outcome.json", {
      passed: false,
      detail: error instanceof Error ? error.message : "Reconciliation failed",
      productionMutation: false,
    });
    throw error;
  }
}
void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Reconciliation failed",
  );
  process.exitCode = 1;
});
