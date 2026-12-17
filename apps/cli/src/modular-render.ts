import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import {
  inspectPcmWav,
  LocalAssetStore,
  localMediaInputOptions,
} from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  IdSchema,
  narratedRenderDeadlines,
  type VideoManifest,
} from "@framepilot/schemas";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import {
  standardArchitectureConcepts,
  verifyStandardArchitectureReceipt,
} from "./stage-standard-architecture.ts";
import {
  renderNarrated,
  verifyNarratedProbe,
  videoCaptions,
} from "./narrated-render.ts";

import { masterNarratedExport } from "./audio-mastering.ts";

const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const name = (index: number) => "episode-" + String(index + 1).padStart(2, "0");
const rate = 24000;
const maxVideoBytes = 512 * 1024 * 1024;

export function partitionModularManifest(value: unknown) {
  const { manifest } = selectNarratedRender(value, "burned-in");
  const count = manifest.scenes.length / 8;
  if (![8, 9, 10].includes(count))
    throw new Error(
      "Modular rendering requires eight scenes per complete episode.",
    );
  const episodes = Array.from({ length: count }, (_, index) => {
    const entries = manifest.scenes.slice(index * 8, index * 8 + 8);
    const startFrame = entries[0]!.startFrame;
    const ids = new Set<string>();
    for (const [position, entry] of entries.entries()) {
      if (
        entry.scene.id !==
        name(index) + "-scene-" + String(position + 1).padStart(2, "0")
      )
        throw new Error("Modular episode order or scene identity changed.");
      if (entry.audioAssetId) ids.add(entry.audioAssetId);
      for (const id of entry.assetIds) ids.add(id);
    }
    const durationInFrames = entries.reduce(
      (sum, entry) => sum + entry.durationInFrames,
      0,
    );
    const child = selectNarratedRender(
      {
        ...manifest,
        id: "modular-" + digest(manifest.id + ":" + index).slice(0, 40),
        durationInFrames,
        assets: manifest.assets.filter((asset) => ids.has(asset.id)),
        scenes: entries.map((entry) => ({
          ...entry,
          startFrame: entry.startFrame - startFrame,
        })),
      },
      "burned-in",
    ).manifest;
    return { index, startFrame, manifest: child, hash: digest(serial(child)) };
  });
  return { manifest, episodes };
}

// Preserve the measured frame clock. A single AAC encode of original PCM
// avoids accumulated encoder priming/padding from independently encoded MP4s.
export function scenePcm(
  bytes: Uint8Array,
  durationInFrames: number,
  fps: number,
) {
  const pcm = inspectPcmWav(bytes);
  const samples = (durationInFrames * rate) / fps;
  if (
    pcm.sampleRate !== rate ||
    pcm.peak === 0 ||
    !Number.isSafeInteger(samples) ||
    samples < pcm.frames ||
    samples > rate * 120
  )
    throw new Error("Narration samples do not fit measured scene.");
  const wav = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const output = Buffer.alloc(samples * 2);
  for (let offset = 12; offset < wav.length;) {
    const size = wav.readUInt32LE(offset + 4);
    if (wav.toString("ascii", offset, offset + 4) === "data") {
      wav.copy(output, 0, offset + 8, offset + 8 + size);
      return output;
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error("Missing PCM data.");
}

async function regular(path: string, limit: number) {
  const info = await lstat(path);
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.nlink !== 1 ||
    info.size <= 0 ||
    info.size > limit
  )
    throw new Error("Invalid modular render artifact.");
}

async function fingerprint(path: string) {
  await regular(path, maxVideoBytes);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function execute(binary: string, args: string[], cwd: string, timeout: number) {
  const result = spawnSync(binary, args, {
    cwd,
    encoding: "utf8",
    timeout,
    killSignal: "SIGKILL",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      "Modular media subprocess failed: " +
        (result.stderr || result.error?.message || result.status),
    );
  return result;
}

const probeEntries =
  "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels,pix_fmt,time_base,profile,level:format=duration";

function probe(
  path: string,
  config: ReturnType<typeof loadRuntimeConfig>,
  cwd: string,
  manifest: VideoManifest,
) {
  const raw: unknown = JSON.parse(
    execute(
      config.ffprobePath,
      [
        "-v",
        "error",
        ...localMediaInputOptions("mov"),
        "-show_entries",
        probeEntries,
        "-of",
        "json",
        path,
      ],
      cwd,
      15000,
    ).stdout,
  );
  const verified = verifyNarratedProbe(raw, manifest);
  return { raw, verified };
}

async function writePcm(
  path: string,
  manifest: VideoManifest,
  config: ReturnType<typeof loadRuntimeConfig>,
) {
  const store = await LocalAssetStore.create(config.dataDir);
  const assets = new Map(manifest.assets.map((asset) => [asset.id, asset]));
  const chunks: Buffer[] = [];
  for (const entry of manifest.scenes) {
    const asset = assets.get(entry.audioAssetId ?? "");
    if (asset?.kind !== "audio") throw new Error("Missing approved narration.");
    const loaded = await store.read(asset.id);
    if (
      loaded.asset.kind !== "audio" ||
      loaded.asset.mimeType !== "audio/wav" ||
      loaded.asset.sha256 !== asset.sha256 ||
      loaded.asset.sizeBytes !== asset.sizeBytes ||
      loaded.asset.durationMs !== asset.durationMs ||
      inspectPcmWav(loaded.bytes).durationMs !== asset.durationMs
    )
      throw new Error("Approved narration asset changed.");
    chunks.push(
      scenePcm(loaded.bytes, entry.durationInFrames, manifest.format.fps),
    );
  }
  const bytes = Buffer.concat(chunks);
  if (
    bytes.length !==
    (manifest.durationInFrames * rate * 2) / manifest.format.fps
  )
    throw new Error("Master narration sample count changed.");
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
  return bytes.length / 2;
}

// Detached, explicitly approved snapshot operation. No model or DB access.
// A new attempt directory is required after interruption; never silently
// overwrite previously rendered episodes. Production dispatch is separate.
export async function renderModularNarrated(
  runId: string,
  hash: string,
  expected: { id: string; projectId: string; revisionId: string },
  masterAudio = false,
) {
  IdSchema.parse(runId);
  if (!/^[a-f0-9]{64}$/.test(hash))
    throw new Error("Invalid approved manifest hash.");
  const root = findWorkspaceRoot();
  const directory = resolve(root, "data", "cli", runId);
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new Error("Invalid render attempt.");
  const config = loadRuntimeConfig();
  const manifestDir = resolve(directory, "audio-manifests");
  const source = resolve(manifestDir, hash + ".json");
  await regular(source, 2 * 1024 * 1024);
  const input = await readFile(source, "utf8");
  if (digest(input) !== hash) throw new Error("Approved master hash mismatch.");
  const { manifest, episodes } = partitionModularManifest(JSON.parse(input));
  if (
    manifest.id !== expected.id ||
    manifest.projectId !== expected.projectId ||
    manifest.revisionId !== expected.revisionId
  )
    throw new Error("Approved master identity mismatch.");
  const exportsDir = resolve(directory, "narrated-exports");
  await mkdir(exportsDir, { recursive: true, mode: 0o700 });
  const lock = resolve(directory, ".modular-render-lock");
  await mkdir(lock, { mode: 0o700 });
  const started = performance.now();
  let temporary: string | undefined;
  try {
    const target = resolve(exportsDir, hash + "-burned-in");
    // Reserve only new output; even a previous successful attempt is immutable.
    try {
      await lstat(target);
      throw new Error("Modular export already exists.");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const work = await mkdtemp(resolve(directory, ".modular-assembly-"));
    temporary = work;
    const pending = resolve(work, "export");
    await mkdir(pending, { mode: 0o700 });
    const deadlines = narratedRenderDeadlines(manifest.durationInFrames);
    const list: string[] = [];
    const evidence = [];
    let streamSignature: string | undefined;
    for (const episode of episodes) {
      const child = episode.manifest;
      await writeFile(
        resolve(manifestDir, episode.hash + ".json"),
        serial(child),
        {
          flag: "wx",
          mode: 0o600,
        },
      );
      console.log(
        JSON.stringify({
          event: "modular-render.episode-start",
          episode: episode.index + 1,
          frames: child.durationInFrames,
        }),
      );
      await renderNarrated([runId, episode.hash, "--burned-in", "--approve"], {
        id: child.id,
        projectId: child.projectId,
        revisionId: child.revisionId,
      });
      const output = resolve(
        exportsDir,
        episode.hash + "-burned-in",
        "video.mp4",
      );
      const standardArchitecture = standardArchitectureConcepts(child).length
        ? verifyStandardArchitectureReceipt(
            child,
            (
              JSON.parse(
                await readFile(
                  resolve(
                    exportsDir,
                    episode.hash + "-burned-in",
                    "approval.json",
                  ),
                  "utf8",
                ),
              ) as Record<string, unknown>
            ).standardArchitecture,
          )
        : undefined;
      const videoSha256 = await fingerprint(output);
      const measured = probe(output, config, work, child);
      const stream = (
        measured.raw as { streams: Record<string, unknown>[] }
      ).streams.find((s) => s.codec_type === "video")!;
      const signature = JSON.stringify([
        stream.codec_name,
        stream.width,
        stream.height,
        stream.pix_fmt,
        stream.time_base,
        stream.profile,
        stream.level,
      ]);
      if (streamSignature !== undefined && streamSignature !== signature)
        throw new Error("Episode video stream parameters differ.");
      streamSignature = signature;
      const segment = name(episode.index) + ".mp4";
      execute(
        config.ffmpegPath,
        [
          "-nostdin",
          "-v",
          "error",
          "-xerror",
          "-n",
          ...localMediaInputOptions("mov"),
          "-i",
          output,
          "-map",
          "0:v:0",
          "-c:v",
          "copy",
          "-an",
          "-map_metadata",
          "-1",
          "-video_track_timescale",
          String(rate),
          segment,
        ],
        work,
        deadlines.decodeMs,
      );
      await regular(resolve(work, segment), maxVideoBytes);
      if ((await fingerprint(output)) !== videoSha256)
        throw new Error("Episode changed during assembly.");
      list.push(
        "file '" + segment + "'",
        "duration " + (child.durationInFrames / child.format.fps).toFixed(9),
      );
      evidence.push({
        index: episode.index,
        startFrame: episode.startFrame,
        frames: child.durationInFrames,
        manifestSha256: episode.hash,
        videoSha256,
        video: measured.verified,
        ...(standardArchitecture ? { standardArchitecture } : {}),
      });
    }
    await writeFile(
      resolve(work, "episodes.ffconcat"),
      "ffconcat version 1.0\n" + list.join("\n") + "\n",
      { flag: "wx", mode: 0o600 },
    );
    const samples = await writePcm(
      resolve(work, "narration.pcm"),
      manifest,
      config,
    );
    const video = resolve(pending, "video.mp4");
    execute(
      config.ffmpegPath,
      [
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-n",
        "-protocol_whitelist",
        "file",
        "-f",
        "concat",
        "-safe",
        "1",
        "-i",
        "episodes.ffconcat",
        "-protocol_whitelist",
        "file",
        "-f",
        "s16le",
        "-ar",
        String(rate),
        "-ac",
        "1",
        "-i",
        "narration.pcm",
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-video_track_timescale",
        String(rate),
        "-map_metadata",
        "-1",
        "-movflags",
        "+faststart",
        video,
      ],
      work,
      deadlines.decodeMs,
    );
    await regular(video, maxVideoBytes);
    // Child episodes remain unmastered. Master the assembled timeline once.
    const mastered = resolve(pending, "video-mastered.mp4");
    const audioMastering = masterAudio
      ? masterNarratedExport(root, video, mastered, manifest, config)
      : undefined;
    if (audioMastering) await rename(mastered, video);
    const final = probe(video, config, work, manifest);
    const decoded = execute(
      config.ffmpegPath,
      [
        "-nostdin",
        "-hide_banner",
        "-v",
        "info",
        "-xerror",
        ...localMediaInputOptions("mov"),
        "-i",
        video,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
      ],
      work,
      deadlines.decodeMs,
    );
    const peak = Number(
      /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(decoded.stderr)?.[1],
    );
    if (!Number.isFinite(peak) || peak <= -60 || peak > 0)
      throw new Error("Assembled audio failed decode or is silent.");
    const videoSha256 = await fingerprint(video);
    const props = serial({ manifest, captionMode: "burned-in" });
    const captions = videoCaptions(manifest);
    const files = {
      "manifest.json": input,
      "render-props.json": props,
      "approval.json": serial({
        method: "approved-modular-workflow-snapshot",
        approvedAt: new Date().toISOString(),
        manifestSha256: hash,
        propsSha256: digest(props),
        captionMode: "burned-in",
        episodeManifestSha256: episodes.map((item) => item.hash),
        episodeVideoSha256: evidence.map((item) => item.videoSha256),
        ...(standardArchitectureConcepts(manifest).length
          ? {
              episodeStandardArchitecture: evidence.map(
                (item) => item.standardArchitecture ?? null,
              ),
            }
          : {}),
        samples,
        sampleRate: rate,
        videoSha256,
        ...(audioMastering ? { audioMastering } : {}),
      }),
      "captions.srt": captions.srt,
      "captions.vtt": captions.vtt,
      "ffprobe.json": serial(final.raw),
      "verification.json": serial({
        ...final.verified,
        renderElapsedMs: Math.round(performance.now() - started),
        decodedPeakDbfs: peak,
      }),
    };
    for (const [filename, content] of Object.entries(files))
      await writeFile(resolve(pending, filename), content, {
        flag: "wx",
        mode: 0o600,
      });
    const receipt = {
      schemaVersion: 1,
      masterManifestSha256: hash,
      episodes: evidence,
      samples,
      sampleRate: rate,
      videoSha256,
      ...final.verified,
    };
    await writeFile(
      resolve(directory, "modular-render-receipt.json"),
      serial(receipt),
      { flag: "wx", mode: 0o600 },
    );
    await rename(pending, target);
    return { output: target, receipt };
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true });
    await rm(lock, { recursive: true, force: true });
  }
}
