import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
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
  VisualPlanningSourceV1Schema,
  narratedRenderDeadlines,
  PROCRASTINATION_PREVIEW_SEGMENTS,
  type Caption,
  type VideoFormat,
  type VisualPlanningSourceV1,
} from "@framepilot/schemas";
import { scenePcm } from "../../cli/src/modular-render.ts";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { runSupervised } from "./process-supervisor.ts";
import {
  compileBenchmarkScene,
  editorialBenchmarkVideos,
} from "./channel-editorial-benchmark-fixtures.ts";

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const save = (path: string, value: unknown) =>
  writeFile(path, serial(value), { flag: "wx", mode: 0o600 });
const write = (path: string, bytes: Uint8Array | string) =>
  writeFile(path, bytes, { flag: "wx", mode: 0o600 });
function run(executable: string, args: string[], cwd?: string) {
  return execFileSync(executable, args, {
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 2 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    ...(cwd ? { cwd } : {}),
  });
}
function audioHash(path: string) {
  return run("ffmpeg", [
    "-nostdin",
    "-v",
    "error",
    "-xerror",
    "-i",
    path,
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
}
function probe(path: string) {
  return JSON.parse(
    run("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels,pix_fmt,time_base,profile,level:format=duration",
      "-of",
      "json",
      path,
    ]),
  ) as { streams: Record<string, unknown>[]; format: { duration: string } };
}
const formats: { name: string; format: VideoFormat }[] = [
  { name: "landscape", format: { width: 1920, height: 1080, fps: 30 } },
  { name: "portrait", format: { width: 1080, height: 1920, fps: 30 } },
];

type PreparedScene = {
  prefix: string;
  sceneId: string;
  visuals: ReturnType<typeof compileBenchmarkScene>;
  startFrame: number;
  frames: number;
  originalSamples: number;
  paddingSamples: number;
  sourceSha256: string;
  speechMode: "reused" | "local-kokoro";
  preparationElapsedMs: number;
};

type PreviousSceneReport = {
  sceneId: string;
  propsSha256: string;
  videoSha256: string;
};

type SceneReport = PreviousSceneReport & {
  startFrame: number;
  frames: number;
  renderElapsedMs: number;
  reused: boolean;
};

async function main() {
  const revision = process.argv[2] === "--private-editorial-revision";
  assert.deepEqual(process.argv.slice(2), [
    revision ? "--private-editorial-revision" : "--private-editorial-benchmark",
  ]);
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(
    process.env.FP060_EDITORIAL_BENCHMARK_TARGET ?? "",
  );
  assert.equal(dirname(out), tmp);
  assert.match(basename(out), /^fp060-editorial-benchmark-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(out)).mode & 0o077, 0);
  assert.deepEqual(await readdir(out), []);
  const oldTechnical = join(tmp, "fp060-semantic-editorial-XYvbHLwr");
  const oldPsychology = join(tmp, "fp060-psychology-preview-TG04T7Py");
  const pinned = new Map<string, string>([
    [
      join(oldTechnical, "landscape.mp4"),
      "c8a4601187c75779589232f00ff371a7dde2c45797926fbe38b67099ddaa714e",
    ],
    [
      join(oldTechnical, "portrait.mp4"),
      "66a231f981ab79fd7ae9743687660f947a60656a4c7ba6e393cf6f5ebdb64755",
    ],
    [
      join(oldTechnical, "qualification-report.json"),
      "86fca09becaccf6d0c24dd0abc548953e52e31ad8542e8d9b55a8b67c58a68a1",
    ],
    [
      join(oldPsychology, "narration.wav"),
      "39a0fe040dc111660e239baff96baeefd5ad257955ba05b6bd64e5d791384d0e",
    ],
    [
      join(oldPsychology, "landscape.mp4"),
      "37eb3907e2a70452d12f26db390a707e9ca101b203b8feeb41574c8b850e4898",
    ],
    [
      join(oldPsychology, "portrait.mp4"),
      "08782c8e8a10a6e107989b22684d738fb32316d269c719ff27306f66065b928f",
    ],
  ]);
  const previous = join(tmp, "fp060-editorial-benchmark-KWlQMp55");
  const priorReportPath = join(previous, "qualification-report.json");
  const prior = revision ? await readFile(priorReportPath) : null;
  if (prior) {
    assert.equal(
      sha(prior),
      "813a25cfedfa9d1bb14bd9ca483d5609aa28492c890055168c53c6687d3f7d99",
    );
    pinned.set(priorReportPath, sha(prior));
  }
  const priorReport = prior
    ? (JSON.parse(prior.toString("utf8")) as {
        results: {
          channel: string;
          frames: number;
          pcmSha256: string;
          captionsSha256: string;
          scenes: {
            sceneId: string;
            frames: number;
            sourceSha256: string;
            visuals: { source: VisualPlanningSourceV1 };
          }[];
          reports: {
            name: string;
            videoSha256: string;
            decodedAudioHash: string;
            sceneReports: {
              sceneId: string;
              propsSha256: string;
              videoSha256: string;
            }[];
          }[];
        }[];
      })
    : null;
  for (const video of priorReport?.results ?? [])
    for (const report of video.reports)
      pinned.set(
        join(previous, video.channel, report.name + ".mp4"),
        report.videoSha256,
      );
  const checkPinned = async () => {
    for (const [path, digest] of pinned)
      assert.equal(sha(await readFile(path)), digest, path);
  };
  await checkPinned();
  const modelPath = resolve(root, "models/kokoro/kokoro-v1.0.onnx");
  const voicesPath = resolve(root, "models/kokoro/voices-v1.0.bin");
  const provider = revision
    ? null
    : await (async () => {
        assert.equal(
          sha(await readFile(modelPath)),
          "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
        );
        assert.equal(
          sha(await readFile(voicesPath)),
          "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
        );
        return new KokoroSpeechProvider({
          pythonPath: resolve(root, "models/kokoro/.venv/bin/python"),
          scriptPath: resolve(
            root,
            "packages/media/python/kokoro_synthesize.py",
          ),
          modelPath,
          voicesPath,
        });
      })();
  const processor = new FFmpegMediaProcessor({
    ffmpegPath: "ffmpeg",
    ffprobePath: "ffprobe",
  });
  let localSpeechSegments = 0;
  const results = [];
  for (const video of editorialBenchmarkVideos) {
    const target = join(out, video.id);
    const oldVideo = priorReport?.results.find(
      (item) => item.channel === video.id,
    );
    if (revision) assert(oldVideo);
    const oldTarget = join(previous, video.id);
    await mkdir(target, { mode: 0o700 });
    const prepared: PreparedScene[] = [];
    const pcmChunks: Buffer[] = [];
    const masterCaptions: Caption[] = [];
    let frames = 0;
    for (const [index, scene] of video.scenes.entries()) {
      const prefix = "scene-" + String(index + 1);
      const speechStart = performance.now();
      const oldScene = oldVideo?.scenes[index];
      if (revision) assert.equal(oldScene?.sceneId, scene.id);
      const captions: Caption[] = [];
      const chunks: Uint8Array[] = [];
      let samples = 0;
      const sampleWindows: { start: number; end: number }[] = [];
      for (const cue of scene.cues) {
        const { id, text } = cue;
        const oldPath = revision
          ? join(oldTarget, prefix + "-" + id + ".wav")
          : join(oldPsychology, id + ".wav");
        const bytes =
          revision || scene.reusePsychology
            ? await readFile(oldPath)
            : (
                await provider!.synthesize({
                  text,
                  language: "en",
                  voiceId: "af_sarah",
                  speed: 1,
                })
              ).bytes;
        if (revision || scene.reusePsychology) pinned.set(oldPath, sha(bytes));
        else localSpeechSegments++;
        const pcm = inspectPcmWav(bytes);
        assert.equal(pcm.sampleRate, 24000);
        assert(pcm.peak > 0);
        const start = samples;
        const startMs = Math.ceil(samples / 24);
        samples += pcm.frames;
        sampleWindows.push({ start, end: samples });
        captions.push({ id, text, startMs, endMs: Math.ceil(samples / 24) });
        chunks.push(bytes);
        await write(join(target, prefix + "-" + id + ".wav"), bytes);
      }
      const joined = (await processor.concatenate(chunks)).bytes;
      assert.equal(inspectPcmWav(joined).frames, samples);
      let audio = joined;
      if (revision && oldScene) {
        const oldWav = join(oldTarget, prefix + "-narration.wav");
        audio = await readFile(oldWav);
        assert.equal(sha(audio), oldScene.sourceSha256);
        pinned.set(oldWav, oldScene.sourceSha256);
        const reconstructed = join(target, prefix + "-reconstructed.wav");
        await write(reconstructed, joined);
        assert.equal(audioHash(reconstructed), audioHash(oldWav));
        assert.deepEqual(captions, oldScene.visuals.source.captions);
      } else if (scene.reusePsychology) {
        assert.equal(samples, 458288);
        assert.deepEqual(
          captions.map(({ id, text }) => ({ id, text })),
          [...PROCRASTINATION_PREVIEW_SEGMENTS],
        );
        assert.deepEqual(
          captions,
          JSON.parse(
            await readFile(join(oldPsychology, "captions.json"), "utf8"),
          ),
        );
        const reconstructed = join(target, prefix + "-reconstructed.wav");
        await write(reconstructed, joined);
        assert.equal(
          audioHash(reconstructed),
          audioHash(join(oldPsychology, "narration.wav")),
        );
        audio = await readFile(join(oldPsychology, "narration.wav"));
      }
      const wav = join(target, prefix + "-narration.wav");
      await write(wav, audio);
      const pcm = inspectPcmWav(audio);
      const durationInFrames = Math.ceil((pcm.durationMs * 30) / 1000);
      assert(durationInFrames > 0 && durationInFrames <= 45 * 30);
      const source = VisualPlanningSourceV1Schema.parse({
        version: 1,
        revisionId: "private-editorial-benchmark",
        sceneId: scene.id,
        audioAssetId: scene.id + "-audio",
        audioSha256: sha(audio),
        audioDurationMs: pcm.durationMs,
        fps: 30,
        durationInFrames,
        captions,
      });
      if (oldScene) assert.deepEqual(source, oldScene.visuals.source);
      const visuals = compileBenchmarkScene(video, scene, source);
      const padded = scenePcm(audio, durationInFrames, 30);
      assert.equal(padded.length, durationInFrames * 1600);
      pcmChunks.push(padded);
      // Millisecond captions are authored segment boundaries; master
      // offsets follow the same measured frame timeline, not estimates.
      masterCaptions.push(
        ...captions.map((cue, i) => ({
          ...cue,
          id: prefix + "-" + cue.id,
          startMs: Math.ceil((frames * 800 + sampleWindows[i]!.start) / 24),
          endMs: Math.ceil((frames * 800 + sampleWindows[i]!.end) / 24),
        })),
      );
      prepared.push({
        prefix,
        sceneId: scene.id,
        visuals,
        startFrame: frames,
        frames: durationInFrames,
        originalSamples: pcm.frames,
        paddingSamples: durationInFrames * 800 - pcm.frames,
        sourceSha256: sha(audio),
        speechMode:
          revision || scene.reusePsychology ? "reused" : "local-kokoro",
        preparationElapsedMs: Math.round(performance.now() - speechStart),
      });
      frames += durationInFrames;
      await save(join(target, prefix + "-inputs.json"), visuals);
      console.log("Prepared", video.id, scene.id, durationInFrames, "frames");
    }
    const durationMs = Math.ceil((frames * 1000) / 30);
    assert(frames > 0 && frames <= 120 * 30);
    const narration = Buffer.concat(pcmChunks);
    assert.equal(narration.length, frames * 1600);
    const raw = join(target, "narration.pcm");
    await write(raw, narration);
    const encoded = join(target, "narration.m4a");
    if (oldVideo) {
      assert.equal(frames, oldVideo.frames);
      assert.equal(sha(narration), oldVideo.pcmSha256);
      const oldRaw = join(oldTarget, "narration.pcm");
      pinned.set(oldRaw, oldVideo.pcmSha256);
      const oldEncoded = join(oldTarget, "narration.m4a");
      const bytes = await readFile(oldEncoded);
      pinned.set(oldEncoded, sha(bytes));
      assert.equal(
        audioHash(oldEncoded),
        oldVideo.reports[0]!.decodedAudioHash,
      );
      await write(encoded, bytes);
    } else
      run("ffmpeg", [
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-n",
        "-f",
        "s16le",
        "-ar",
        "24000",
        "-ac",
        "1",
        "-i",
        raw,
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        encoded,
      ]);
    const decoded = audioHash(encoded);
    await save(join(target, "captions.json"), masterCaptions);
    if (oldVideo) {
      assert.equal(
        sha(await readFile(join(target, "captions.json"))),
        oldVideo.captionsSha256,
      );
      pinned.set(join(oldTarget, "captions.json"), oldVideo.captionsSha256);
    }
    await write(
      join(target, "captions.srt"),
      serializeSrt(masterCaptions, durationMs),
    );
    await write(
      join(target, "captions.vtt"),
      serializeVtt(masterCaptions, durationMs),
    );
    const reports = [];
    for (const { name, format } of formats) {
      const start = performance.now();
      const lines = ["ffconcat version 1.0"];
      const sceneReports: SceneReport[] = [];
      let signature: string | undefined;
      for (const item of prepared) {
        const props = join(target, item.prefix + "-" + name + "-props.json");
        await save(props, { ...item.visuals, format });
        const silent = join(target, item.prefix + "-" + name + "-silent.mp4");
        const normalized = item.prefix + "-" + name + "-normalized.mp4";
        const deadlines = narratedRenderDeadlines(item.frames);
        console.log(
          "Rendering",
          video.id,
          item.sceneId,
          name,
          item.frames,
          "frames",
        );
        const renderStart = performance.now();
        const oldSceneRender: PreviousSceneReport | undefined =
          oldVideo?.reports
            .find((report) => report.name === name)
            ?.sceneReports.find((scene) => scene.sceneId === item.sceneId);
        const reused =
          oldSceneRender !== undefined &&
          sha(await readFile(props)) === oldSceneRender.propsSha256;
        if (reused) {
          const oldNormalized = join(oldTarget, normalized);
          const bytes = await readFile(oldNormalized);
          assert.equal(sha(bytes), oldSceneRender.videoSha256);
          pinned.set(oldNormalized, oldSceneRender.videoSha256);
          await write(join(target, normalized), bytes);
        } else {
          await runSupervised(
            "pnpm",
            [
              "--filter",
              "@framepilot/video",
              "exec",
              "remotion",
              "render",
              "src/channel-semantic-preview-entry.tsx",
              "FramePilotChannelSemanticPreview",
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
            "-xerror",
            "-n",
            "-i",
            silent,
            "-map",
            "0:v:0",
            "-c:v",
            "copy",
            "-an",
            "-map_metadata",
            "-1",
            "-video_track_timescale",
            "24000",
            join(target, normalized),
          ]);
        }
        const p = probe(join(target, normalized));
        assert.equal(p.streams.length, 1);
        const stream = p.streams[0]!;
        assert.equal(stream.codec_type, "video");
        assert.equal(stream.codec_name, "h264");
        assert.equal(stream.width, format.width);
        assert.equal(stream.height, format.height);
        assert.equal(Number(stream.nb_frames), item.frames);
        assert.equal(stream.avg_frame_rate, "30/1");
        const sig = JSON.stringify([
          stream.codec_name,
          stream.width,
          stream.height,
          stream.pix_fmt,
          stream.time_base,
          stream.profile,
          stream.level,
        ]);
        if (signature !== undefined) assert.equal(sig, signature);
        signature = sig;
        lines.push(
          "file '" + normalized + "'",
          "duration " + (item.frames / 30).toFixed(9),
        );
        sceneReports.push({
          sceneId: item.sceneId,
          startFrame: item.startFrame,
          frames: item.frames,
          propsSha256: sha(await readFile(props)),
          videoSha256: sha(await readFile(join(target, normalized))),
          renderElapsedMs: Math.round(performance.now() - renderStart),
          reused,
        });
      }
      const list = name + ".ffconcat";
      await write(join(target, list), lines.join("\n") + "\n");
      const final = join(target, name + ".mp4");
      run(
        "ffmpeg",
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
          list,
          "-i",
          encoded,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-c",
          "copy",
          "-video_track_timescale",
          "24000",
          "-map_metadata",
          "-1",
          "-movflags",
          "+faststart",
          final,
        ],
        target,
      );
      const p = probe(final);
      const verified = verifyNarratedProbe(p, {
        format,
        durationInFrames: frames,
      });
      assert.equal(verified.audioSampleRate, 24000);
      assert.equal(verified.audioChannels, 1);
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
      assert.equal(audioHash(final), decoded);
      await save(join(target, name + "-ffprobe.json"), p);
      reports.push({
        name,
        ...verified,
        videoSha256: sha(await readFile(final)),
        decodedAudioHash: decoded,
        sceneReports,
        elapsedMs: Math.round(performance.now() - start),
      });
    }
    assert.equal(sha(await readFile(raw)), sha(narration));
    results.push({
      channel: video.id,
      title: video.title,
      profile: prepared[0]!.visuals.profile,
      sceneCount: prepared.length,
      frames,
      seconds: frames / 30,
      samples: narration.length / 2,
      pcmSha256: sha(narration),
      captionTiming: "measured authored speech segments",
      captionsSha256: sha(await readFile(join(target, "captions.json"))),
      scenes: prepared,
      reports,
    });
  }
  await checkPinned();
  if (revision) assert.equal(localSpeechSegments, 0);
  const report = {
    scope: revision
      ? "private hand-authored multi-scene editorial revision"
      : "private hand-authored multi-scene editorial benchmark",
    ...(revision ? { baselineReportSha256: sha(prior!) } : {}),
    status: "media-verified",
    newInference: false,
    newHostedRequests: 0,
    localSpeechSegments,
    productionChanges: false,
    editorialApproval: false,
    priorEvidencePreserved: true,
    results,
  };
  await save(join(out, "qualification-report.json"), report);
  console.log(
    serial({
      status: report.status,
      localSpeechSegments,
      videos: results.map(
        ({ channel, frames, seconds, sceneCount, reports }) => ({
          channel,
          frames,
          seconds,
          sceneCount,
          reports,
        }),
      ),
    }),
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
