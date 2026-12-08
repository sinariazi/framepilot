import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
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
import { LocalAssetStore, inspectPcmWav } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  compileIllustratedChoreographyV1,
  narratedRenderDeadlines,
  VideoManifestSchema,
  type IllustratedChoreographyV1,
  type VideoFormat,
} from "@framepilot/schemas";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { uniqueCaptionWindow } from "./documentary-visual-revision.ts";
import { runSupervised } from "./process-supervisor.ts";
import pilot from "../../../examples/qualification/fp059-page-load-motion-pilot.json" with { type: "json" };

const sha = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const sourceHash =
  "4908da5fc1781ce09d3e1d78fd1b97c86ee3bae01c74ea1fe9fc4b59a3d8025b";

const save = (path: string, value: unknown) =>
  writeFile(path, serial(value), { flag: "wx", mode: 0o600 });

function run(executable: string, args: string[], timeout = 120000) {
  return execFileSync(executable, args, {
    encoding: "utf8",
    timeout,
    maxBuffer: 2 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function main() {
  const args = process.argv.slice(2);
  const remediation =
    args[0] === "--private-illustrated-composition-remediation";
  assert.deepEqual(args, [
    remediation
      ? "--private-illustrated-composition-remediation"
      : "--private-illustrated-composition",
  ]);
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const source = join(tmp, "fp059-full-preview-7CcqLrOQ");
  assert.equal(await realpath(source), source);
  const target = await realpath(
    process.env.FRAMEPILOT_COMPOSITION_PREVIEW_TARGET ?? "",
  );
  assert.equal(dirname(target), tmp);
  assert.match(
    basename(target),
    remediation
      ? /^fp060-composition-remediation-[A-Za-z0-9_-]+$/
      : /^fp060-composition-preview-[A-Za-z0-9_-]+$/,
  );
  assert.equal((await lstat(target)).mode & 0o077, 0);
  assert.equal((await readdir(target)).length, 0);

  const sourceManifest = join(source, "measured-manifest.json");
  const original = await readFile(sourceManifest);
  assert.equal(sha(original), sourceHash);
  const master = VideoManifestSchema.parse(JSON.parse(original.toString()));
  const sceneId = "episode-03-scene-05";
  const entry = master.scenes.find((item) => item.scene.id === sceneId);
  assert(entry?.audioAssetId && entry.audioDurationMs && entry.captions.length);
  const curated = pilot.edits.find((item) => item.sceneId === sceneId);
  assert.equal(entry.scene.narration, curated?.expectedNarration);
  const asset = master.assets.find((item) => item.id === entry.audioAssetId);
  assert(asset?.kind === "audio" && asset.mimeType === "audio/wav");

  const data = join(target, "assets");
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
  const pcm = inspectPcmWav(loaded.bytes);
  assert.equal(pcm.durationMs, entry.audioDurationMs);
  assert.equal(pcm.sampleRate, 24000);
  assert(pcm.peak > 0);
  const wav = join(target, "original.wav");
  await writeFile(wav, loaded.bytes, { flag: "wx", mode: 0o600 });

  const anchor = (phrase: string) =>
    uniqueCaptionWindow(entry.captions, phrase);
  const loss = anchor("packet loss");
  const retransmit = anchor("retransmit");
  const timeout = anchor("after a timeout");
  const waiting = anchor("substantial waiting time");
  const choreography: IllustratedChoreographyV1 = {
    version: 1,
    revisionId: master.revisionId,
    sceneId,
    audioAssetId: asset.id,
    audioSha256: asset.sha256,
    audioDurationMs: entry.audioDurationMs,
    captions: entry.captions,
    fps: master.format.fps,
    durationInFrames: entry.durationInFrames,
    composition: {
      version: 1,
      packVersion: 1,
      title: "Packet loss extends connection setup",
      layout: "cause-effect",
      objects: [
        { id: "client", kind: "browser", label: "Client" },
        { id: "server", kind: "server", label: "Server" },
        { id: "clock", kind: "clock", label: "Waiting time" },
      ],
      relationships: [
        { from: "client", to: "server" },
        { from: "server", to: "clock" },
      ],
    },
    cues: [
      {
        ...loss,
        id: "loading",
        objectId: "client",
        type: "appearance",
        appearance: { kind: "browser", state: "loading" },
      },
      { ...loss, id: "loss-focus", objectId: "client", type: "highlight" },
      { ...retransmit, id: "retry-client", objectId: "client", type: "pulse" },
      { ...retransmit, id: "retry-server", objectId: "server", type: "pulse" },
      {
        ...timeout,
        id: "clock-running",
        objectId: "clock",
        type: "appearance",
        appearance: { kind: "clock", state: "running" },
      },
      { ...waiting, id: "time-focus", objectId: "clock", type: "highlight" },
    ],
  };
  const compiled = compileIllustratedChoreographyV1(choreography);
  assert.deepEqual(compiled.source.captions, entry.captions);
  await save(join(target, "choreography.json"), compiled);
  await save(join(target, "original-captions.json"), entry.captions);

  // Local-only isolated visual rendering; no provider or database is used.
  const formats: { name: string; format: VideoFormat }[] = [
    { name: "landscape", format: { width: 1920, height: 1080, fps: 30 } },
    { name: "portrait", format: { width: 1080, height: 1920, fps: 30 } },
  ];
  const duration = entry.durationInFrames / master.format.fps;
  assert(duration > 0 && duration <= 45);
  const narration = join(target, "narration.m4a");
  run("ffmpeg", [
    "-nostdin",
    "-v",
    "error",
    "-n",
    "-i",
    wav,
    "-map",
    "0:a:0",
    "-af",
    "apad",
    "-t",
    String(duration),
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    narration,
  ]);
  const audioHash = (file: string) =>
    run("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-i",
      file,
      "-map",
      "0:a:0",
      "-c:a",
      "pcm_s16le",
      "-f",
      "hash",
      "-hash",
      "sha256",
      "-",
    ]).trim();
  const referenceAudioHash = audioHash(narration);
  const reports = [];
  for (const { name, format } of formats) {
    assert.equal(format.fps, master.format.fps);
    const props = join(target, name + "-props.json");
    await save(props, {
      choreography,
      format,
      theme: master.theme,
      ...(remediation ? { editorialRevision: "packet-loss-v1" } : {}),
    });
    const silent = join(target, name + "-silent.mp4");
    const final = join(target, name + ".mp4");
    console.log("Rendering " + name + " " + entry.durationInFrames + " frames");
    const deadlines = narratedRenderDeadlines(entry.durationInFrames);
    await runSupervised(
      "pnpm",
      [
        "--filter",
        "@framepilot/video",
        "exec",
        "remotion",
        "render",
        "src/illustrated-preview-entry.tsx",
        "FramePilotIllustratedPreviewV1",
        silent,
        "--props=" + props,
        "--codec=h264",
        "--pixel-format=yuv420p",
        "--concurrency=1",
        "--disallow-parallel-encoding",
        "--muted",
      ],
      {
        cwd: root,
        signal: AbortSignal.timeout(deadlines.supervisorMs),
        timeoutMs: deadlines.renderMs,
      },
    );
    run("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-n",
      "-i",
      silent,
      "-i",
      narration,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      final,
    ]);
    const probe = JSON.parse(
      run("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
        "-of",
        "json",
        final,
      ]),
    ) as unknown;
    const verified = verifyNarratedProbe(probe, {
      format,
      durationInFrames: entry.durationInFrames,
    });
    run("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-i",
      final,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-f",
      "null",
      "-",
    ]);
    assert.equal(audioHash(final), referenceAudioHash);
    await save(join(target, name + "-ffprobe.json"), probe);
    const stillFrames = new Set([
      0,
      ...compiled.events.map((event) =>
        Math.floor((event.startFrame + event.endFrame - 1) / 2),
      ),
      entry.durationInFrames - 1,
      ...(remediation
        ? entry.captions.flatMap((caption) => {
            const start = Math.ceil((caption.startMs * format.fps) / 1000);
            const end = Math.ceil((caption.endMs * format.fps) / 1000);
            return [start, Math.floor((start + end - 1) / 2), end - 1];
          })
        : []),
    ]);
    for (const frame of [...stillFrames].sort((a, b) => a - b)) {
      run("ffmpeg", [
        "-nostdin",
        "-v",
        "error",
        "-n",
        "-i",
        final,
        "-vf",
        "select=eq(n\\," + frame + ")",
        "-frames:v",
        "1",
        join(target, name + "-frame-" + frame + ".png"),
      ]);
    }
    reports.push({
      name,
      video: final,
      sha256: sha(await readFile(final)),
      ...verified,
      decodedAudioHash: referenceAudioHash,
      propsSha256: sha(await readFile(props)),
      stillFrames: [...stillFrames].sort((a, b) => a - b),
    });
  }
  assert.equal(sha(await readFile(sourceManifest)), sourceHash);
  assert.equal(sha(await readFile(wav)), asset.sha256);
  const report = {
    status: "private-illustrated-composition-media-verified",
    ...(remediation ? { editorialRevision: "packet-loss-v1" } : {}),
    sceneId,
    sourceManifestSha256: sourceHash,
    originalAudioSha256: asset.sha256,
    durationSec: duration,
    frames: entry.durationInFrames,
    originalCaptionCount: entry.captions.length,
    captionsSha256: sha(serial(entry.captions)),
    events: compiled.events,
    newHostedRequests: 0,
    productionDeployment: false,
    visualQualityApproved: false,
    reports,
  };
  await save(join(target, "preview-report.json"), report);
  console.log(serial(report));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
