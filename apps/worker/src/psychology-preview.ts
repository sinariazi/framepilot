import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  lstat,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  FFmpegMediaProcessor,
  inspectPcmWav,
  KokoroSpeechProvider,
  serializeSrt,
  serializeVtt,
} from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  compileProcrastinationPreviewV1,
  narratedRenderDeadlines,
  PROCRASTINATION_PREVIEW_SEGMENTS,
  psychologyPreviewSource,
  ThemeSchema,
  type Caption,
  type VideoFormat,
} from "@framepilot/schemas";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { runSupervised } from "./process-supervisor.ts";
import themeInput from "../../../examples/theme.json" with { type: "json" };

const sha = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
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
  assert.deepEqual(process.argv.slice(2), ["--private-psychology-preview"]);
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const target = await realpath(
    process.env.FRAMEPILOT_PSYCHOLOGY_PREVIEW_TARGET ?? "",
  );
  assert.equal(dirname(target), tmp);
  assert.match(basename(target), /^fp060-psychology-preview-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(target)).mode & 0o077, 0);
  assert.equal((await readdir(target)).length, 0);
  const modelPath = resolve(root, "models/kokoro/kokoro-v1.0.onnx");
  const voicesPath = resolve(root, "models/kokoro/voices-v1.0.bin");
  assert.equal(
    sha(await readFile(modelPath)),
    "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
  );
  assert.equal(
    sha(await readFile(voicesPath)),
    "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
  );
  const provider = new KokoroSpeechProvider({
    pythonPath: resolve(root, "models/kokoro/.venv/bin/python"),
    scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
    modelPath,
    voicesPath,
  });
  const processor = new FFmpegMediaProcessor({
    ffmpegPath: "ffmpeg",
    ffprobePath: "ffprobe",
  });
  const captions: Caption[] = [];
  const chunks: Uint8Array[] = [];
  const segments = [];
  let samples = 0;
  for (const segment of PROCRASTINATION_PREVIEW_SEGMENTS) {
    console.log("Synthesizing local narration: " + segment.id);
    const produced = await provider.synthesize({
      text: segment.text,
      language: "en",
      voiceId: "af_sarah",
      speed: 1,
    });
    const pcm = inspectPcmWav(produced.bytes);
    assert(pcm.sampleRate === 24000 && pcm.peak > 0);
    const startMs = Math.ceil(samples / 24);
    samples += pcm.frames;
    const endMs = Math.ceil(samples / 24);
    captions.push({ ...segment, startMs, endMs });
    chunks.push(produced.bytes);
    await writeFile(join(target, segment.id + ".wav"), produced.bytes, {
      flag: "wx",
      mode: 0o600,
    });
    segments.push({
      ...segment,
      samples: pcm.frames,
      sha256: sha(produced.bytes),
    });
  }
  const combined = await processor.concatenate(chunks);
  const pcm = inspectPcmWav(combined.bytes);
  assert.equal(pcm.frames, samples);
  assert.equal(pcm.sampleRate, 24000);
  assert(pcm.peak > 0);
  const durationInFrames = Math.ceil((pcm.durationMs * 30) / 1000);
  const duration = durationInFrames / 30;
  assert(duration > 0 && duration <= 45);
  const wav = join(target, "narration.wav");
  await writeFile(wav, combined.bytes, { flag: "wx", mode: 0o600 });
  const choreography = psychologyPreviewSource({
    captions,
    audioSha256: sha(combined.bytes),
    audioDurationMs: pcm.durationMs,
    durationInFrames,
  });
  const compiled = compileProcrastinationPreviewV1(choreography);
  await save(join(target, "choreography.json"), {
    source: compiled.source,
    beats: compiled.beats,
  });
  await save(join(target, "segments.json"), segments);
  await save(join(target, "captions.json"), captions);
  await writeFile(
    join(target, "captions.srt"),
    serializeSrt(captions, pcm.durationMs),
    { flag: "wx", mode: 0o600 },
  );
  await writeFile(
    join(target, "captions.vtt"),
    serializeVtt(captions, pcm.durationMs),
    { flag: "wx", mode: 0o600 },
  );
  const theme = ThemeSchema.parse(themeInput);
  const formats: { name: string; format: VideoFormat }[] = [
    { name: "landscape", format: { width: 1920, height: 1080, fps: 30 } },
    { name: "portrait", format: { width: 1080, height: 1920, fps: 30 } },
  ];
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
    const props = join(target, name + "-props.json");
    await save(props, {
      choreography,
      format,
      theme,
      editorialRevision: "procrastination-v1",
    });
    const silent = join(target, name + "-silent.mp4");
    const final = join(target, name + ".mp4");
    console.log("Rendering " + name + " " + durationInFrames + " frames");
    const deadlines = narratedRenderDeadlines(durationInFrames);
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
      durationInFrames: durationInFrames,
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
      ...compiled.beats.flatMap((beat) => [
        beat.startFrame,
        Math.floor((beat.startFrame + beat.endFrame - 1) / 2),
        beat.endFrame - 1,
      ]),
      durationInFrames - 1,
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
  assert.equal(sha(await readFile(wav)), choreography.audioSha256);
  const report = {
    status: "private-psychology-preview-media-verified",
    sceneId: choreography.sceneId,
    audioSha256: choreography.audioSha256,
    durationSec: duration,
    frames: durationInFrames,
    sampleCount: samples,
    captionTiming: "measured-synthesized-segment-boundaries",
    captionsSha256: sha(serial(captions)),
    segments,
    beats: compiled.beats,
    speechProvider: provider.id,
    voice: "af_sarah",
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
