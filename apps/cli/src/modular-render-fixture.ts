import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { LocalAssetStore, localMediaInputOptions } from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { VideoManifestSchema } from "@framepilot/schemas";
import fixture from "../../../examples/video-fixture-props.json" with { type: "json" };
import {
  partitionModularManifest,
  renderModularNarrated,
} from "./modular-render.ts";

export function toneWav(frequency: number, frames = 7200) {
  const wav = Buffer.alloc(44 + frames * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24);
  wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++)
    wav.writeInt16LE(
      Math.round(6000 * Math.sin((2 * Math.PI * frequency * i) / 24000)),
      44 + 2 * i,
    );
  return wav;
}

async function main() {
  const root = findWorkspaceRoot();
  const runId = randomUUID();
  const directory = resolve(root, "data", "cli", runId);
  await mkdir(resolve(root, "data", "cli"), { recursive: true, mode: 0o700 });
  await mkdir(directory, { mode: 0o700 });
  // Dedicated synthetic assets; never use the production asset directory.
  process.env.FRAMEPILOT_DATA_DIR = resolve(directory, "fixture-assets");
  process.env.DATABASE_URL = "";
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
  process.env.OLLAMA_MODEL = "qwen3:4b";
  process.env.AI_GATEWAY_API_KEY = "";
  const config = loadRuntimeConfig();
  const store = await LocalAssetStore.create(config.dataDir);
  const assets = await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      store.put(toneWav(220 + index * 40), {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 300,
        provenance: { source: "generated", provider: "modular-render-fixture" },
      }),
    ),
  );
  const base = VideoManifestSchema.parse(fixture.manifest);
  let frame = 0;
  const scenes = Array.from({ length: 64 }, (_, index) => {
    const episode = Math.floor(index / 8);
    const position = index % 8;
    const id =
      "episode-" +
      String(episode + 1).padStart(2, "0") +
      "-scene-" +
      String(position + 1).padStart(2, "0");
    const durationInFrames = 15 + (index % 3 === 0 ? 1 : 0);
    const entry = {
      ...base.scenes[0]!,
      scene: {
        ...base.scenes[0]!.scene,
        id,
        narration: "Synthetic audio fixture " + (index + 1),
        props: {
          headline: "Episode " + (episode + 1) + " / " + (position + 1),
          animation: "fade-up",
        },
        estimatedDurationSec: durationInFrames / 30,
      },
      startFrame: frame,
      durationInFrames,
      audioAssetId: assets[episode]!.id,
      audioDurationMs: 300,
      captions: [
        { id: "cue", startMs: 0, endMs: 300, text: "Fixture " + (index + 1) },
      ],
    };
    frame += durationInFrames;
    return entry;
  });
  const manifest = VideoManifestSchema.parse({
    ...base,
    id: runId,
    projectId: runId,
    revisionId: runId,
    scenes,
    assets,
    durationInFrames: frame,
  });
  const input = JSON.stringify(manifest, null, 2) + "\n";
  const hash = createHash("sha256").update(input).digest("hex");
  await mkdir(resolve(directory, "audio-manifests"), { mode: 0o700 });
  await writeFile(
    resolve(directory, "audio-manifests", hash + ".json"),
    input,
    { flag: "wx", mode: 0o600 },
  );
  console.log("Fixture directory: " + directory);
  const result = await renderModularNarrated(runId, hash, {
    id: runId,
    projectId: runId,
    revisionId: runId,
  });
  const frameHashes = (path: string) => {
    const decoded = spawnSync(
      config.ffmpegPath,
      [
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        ...localMediaInputOptions("mov"),
        "-i",
        path,
        "-map",
        "0:v:0",
        "-fps_mode",
        "passthrough",
        "-f",
        "framemd5",
        "-",
      ],
      { encoding: "utf8", timeout: 180000, maxBuffer: 2 * 1024 * 1024 },
    );
    assert.equal(decoded.status, 0, decoded.stderr);
    assert.match(decoded.stdout, /^#tb 0: 1\/30$/m);
    return decoded.stdout
      .split("\n")
      .filter((line) => /^\s*\d+,/.test(line))
      .map((line, index) => {
        const fields = line.split(",").map((field) => field.trim());
        assert.equal(Number(fields[2]), index, "Frame PTS must be contiguous.");
        assert.equal(
          Number(fields[3]),
          1,
          "Each decoded frame must have one tick.",
        );
        return fields.at(-1)!;
      });
  };
  const expected = partitionModularManifest(manifest).episodes.flatMap(
    (episode) =>
      frameHashes(
        resolve(
          directory,
          "narrated-exports",
          episode.hash + "-burned-in",
          "video.mp4",
        ),
      ),
  );
  assert.equal(expected.length, frame);
  assert.deepEqual(frameHashes(resolve(result.output, "video.mp4")), expected);
  assert.equal(result.receipt.samples, frame * 800);
  assert.equal(result.receipt.episodes.length, 8);
  const audio = spawnSync(
    config.ffmpegPath,
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      ...localMediaInputOptions("mov"),
      "-i",
      resolve(result.output, "video.mp4"),
      "-map",
      "0:a:0",
      "-ar",
      "24000",
      "-ac",
      "1",
      "-f",
      "s16le",
      "-",
    ],
    { timeout: 180000, maxBuffer: 8 * 1024 * 1024 },
  );
  assert.equal(audio.status, 0, audio.stderr.toString());
  // AAC may have final encoder padding, but it must not shift scene starts.
  assert(
    audio.stdout.length >= frame * 1600 &&
      audio.stdout.length <= frame * 1600 + 4096,
  );
  for (const [index, entry] of manifest.scenes.entries()) {
    const start = entry.startFrame * 800;
    const frequency = 220 + Math.floor(index / 8) * 40;
    let real = 0,
      imaginary = 0,
      energy = 0,
      pause = 0;
    for (let sample = 1200; sample < 6000; sample++) {
      const value = audio.stdout.readInt16LE((start + sample) * 2);
      const angle = (2 * Math.PI * frequency * sample) / 24000;
      real += value * Math.cos(angle);
      imaginary += value * Math.sin(angle);
      energy += value * value;
    }
    for (
      let sample = 8400;
      sample < entry.durationInFrames * 800 - 1200;
      sample++
    ) {
      const value = audio.stdout.readInt16LE((start + sample) * 2);
      pause += value * value;
    }
    assert(
      (real * real + imaginary * imaginary) / (energy * 4800) > 0.35,
      "Expected episode tone missing at measured scene offset.",
    );
    assert(
      pause < energy * 0.01,
      "Unexpected audio during measured scene pause.",
    );
  }
  console.log(
    JSON.stringify(
      {
        status: "verified",
        independentEpisodeRenders: 8,
        scenes: 64,
        frames: frame,
        samples: result.receipt.samples,
        exactDecodedFrameOrder: true,
        exactFrameTimestamps: true,
        audioSceneAlignment: true,
        actualDurationSec: frame / 30,
        output: result.output,
        syntheticAudio: true,
        externalAiRequests: 0,
        productionDeployment: false,
      },
      null,
      2,
    ),
  );
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
