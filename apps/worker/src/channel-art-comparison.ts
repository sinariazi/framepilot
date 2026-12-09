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
import { findWorkspaceRoot } from "@framepilot/runtime";
import { narratedRenderDeadlines, type VideoFormat } from "@framepilot/schemas";
import { scenePcm } from "../../cli/src/modular-render.ts";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { authoredArtExcerpt } from "./channel-editorial-art-fixtures.ts";
import { runSupervised } from "./process-supervisor.ts";

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const priorSha =
  "4495e8333bac6903d63be322782a1dd19bd9d132fce260eee387aa263669956a";
const hashFile = async (path: string) => sha(await readFile(path));
const save = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
function run(bin: string, args: string[]) {
  return execFileSync(bin, args, {
    encoding: "utf8",
    timeout: 90000,
    maxBuffer: 1024 * 1024,
  });
}
const ff = (args: string[]) =>
  run("ffmpeg", ["-nostdin", "-v", "error", "-xerror", "-n", ...args]);
const decodedAudio = (path: string) =>
  ff([
    "-i",
    path,
    "-map",
    "0:a",
    "-c:a",
    "pcm_s16le",
    "-f",
    "hash",
    "-hash",
    "sha256",
    "-",
  ]).trim();
const orientations: { orientation: string; format: VideoFormat }[] = [
  { orientation: "landscape", format: { width: 1920, height: 1080, fps: 30 } },
  { orientation: "portrait", format: { width: 1080, height: 1920, fps: 30 } },
];

async function main() {
  assert.deepEqual(process.argv.slice(2), ["--private-art-comparison"]);
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(process.env.FP060_ART_COMPARISON_TARGET ?? "");
  const stat = await lstat(out);
  assert(
    dirname(out) === tmp &&
      /^fp060-art-comparison-[A-Za-z0-9_-]+$/.test(basename(out)),
  );
  assert(
    stat.isDirectory() &&
      (stat.mode & 0o077) === 0 &&
      (await readdir(out)).length === 0,
  );
  const baseline = join(tmp, "fp060-editorial-benchmark-Wy4GJCBk");
  const priorPath = join(baseline, "qualification-report.json");
  const prior = await readFile(priorPath);
  assert.equal(sha(prior), priorSha);
  // The parsed report is used only after matching the accepted exact bytes.
  const { results } = JSON.parse(prior.toString("utf8")) as {
    results: {
      channel: string;
      profile: unknown;
      scenes: {
        sceneId: string;
        frames: number;
        sourceSha256: string;
        visuals: { source: unknown };
      }[];
      reports: { name: string; sceneReports: { videoSha256: string }[] }[];
    }[];
  };
  const verifiedInputs = new Map([[priorPath, priorSha]]);
  const evidence = [];
  for (const video of results) {
    const scene = video.scenes[0]!;
    const media = join(baseline, video.channel);
    const wav = join(media, "scene-1-narration.wav");
    const wavBytes = await readFile(wav);
    assert.equal(sha(wavBytes), scene.sourceSha256);
    verifiedInputs.set(wav, scene.sourceSha256);
    const props = authoredArtExcerpt(
      video.channel,
      video.profile,
      scene.visuals.source,
    );
    const frames = props.source.durationInFrames;
    assert.equal(frames, scene.frames);
    assert.equal(props.source.audioSha256, scene.sourceSha256);
    const dir = join(out, video.channel);
    await mkdir(dir, { mode: 0o700 });
    const pcm = scenePcm(wavBytes, frames, 30);
    const raw = join(dir, "comparison.pcm");
    const sharedAudio = join(dir, "comparison.m4a");
    await writeFile(raw, pcm, { flag: "wx", mode: 0o600 });
    ff([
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
      sharedAudio,
    ]);
    const audioSha = decodedAudio(sharedAudio);
    const exports = [];
    for (const { orientation, format } of orientations) {
      const before = join(media, `scene-1-${orientation}-normalized.mp4`);
      const old = video.reports.find(({ name }) => name === orientation)!
        .sceneReports[0]!;
      assert.equal(await hashFile(before), old.videoSha256);
      verifiedInputs.set(before, old.videoSha256);
      const input = join(dir, `${orientation}-props.json`);
      await save(input, { ...props, format });
      const silent = join(dir, `${orientation}-revised-silent.mp4`);
      const deadlines = narratedRenderDeadlines(frames);
      console.log("Rendering", video.channel, orientation, frames);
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
          "--props=" + input,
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
      const files = [];
      for (const [label, visual] of [
        ["before", before],
        ["revised", silent],
      ]) {
        const path = join(dir, `${orientation}-${label}.mp4`);
        ff([
          "-i",
          visual!,
          "-i",
          sharedAudio,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          path,
        ]);
        const probe = JSON.parse(
          run("ffprobe", [
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
            "-of",
            "json",
            path,
          ]),
        );
        const verified = verifyNarratedProbe(probe, {
          format,
          durationInFrames: frames,
        });
        ff(["-i", path, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"]);
        assert.equal(decodedAudio(path), audioSha);
        files.push({ label, sha256: await hashFile(path), ...verified });
      }
      const compare = join(dir, `${orientation}-comparison.png`);
      const sampled =
        video.channel === "systems-of-tomorrow"
          ? [94, 290, 475, 630]
          : [46, 209, 328, 501];
      const select = sampled.map((frame) => `eq(n,${frame})`).join("+");
      const scale = orientation === "portrait" ? 280 : 620;
      ff([
        "-i",
        join(dir, `${orientation}-before.mp4`),
        "-i",
        join(dir, `${orientation}-revised.mp4`),
        "-filter_complex_threads",
        "1",
        "-filter_complex",
        `[0:v]select='${select}',scale=${scale}:-2[old];[1:v]select='${select}',scale=${scale}:-2[new];[old][new]hstack,tile=1x4`,
        "-frames:v",
        "1",
        compare,
      ]);
      exports.push({
        orientation,
        audioSha,
        files,
        comparedFrames: sampled,
        comparisonSha256: await hashFile(compare),
      });
    }
    evidence.push({
      channel: video.channel,
      sceneId: scene.sceneId,
      durationSec: frames / 30,
      portraitReframed: true,
      sourceWavSha256: scene.sourceSha256,
      narrationPcmSha256: sha(pcm),
      proposed: props.layoutTrack.cinematic,
      exports,
    });
  }
  for (const [path, original] of verifiedInputs)
    assert.equal(await hashFile(path), original);
  await save(join(out, "report.json"), {
    scope: "authored art comparison; owner review required",
    speechRequests: 0,
    inferenceRequests: 0,
    priorSha,
    evidence,
  });
  console.log(out);
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
