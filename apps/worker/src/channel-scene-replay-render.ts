import assert from "node:assert/strict";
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
  inspectPcmWav,
  LocalAssetStore,
  verifyChannelSceneAudio,
} from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { narratedRenderDeadlines, type VideoFormat } from "@framepilot/schemas";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { runSupervised } from "./process-supervisor.ts";
import {
  assertReplayBytes,
  compileReplayArtifact,
  replayHash,
  TECHNICAL_REPLAY,
} from "./channel-scene-replay.ts";
import profile from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };

const save = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });

function run(executable: string, args: string[]) {
  return execFileSync(executable, args, {
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 2 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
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

async function pinned(path: string, hash: string, max: number) {
  const stat = await lstat(path);
  assert(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1);
  assert(stat.size > 0 && stat.size <= max);
  assert.equal(await realpath(path), path);
  const bytes = await readFile(path);
  assert(bytes.length === stat.size && bytes.length <= max);
  assertReplayBytes(bytes, hash);
  return bytes;
}

async function main() {
  assert.deepEqual(process.argv.slice(2), ["--private-channel-replay"]);
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(
    process.env.FRAMEPILOT_CHANNEL_REPLAY_TARGET ?? "",
  );
  assert.equal(dirname(out), tmp);
  assert.match(basename(out), /^fp060-channel-replay-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(out)).mode & 0o077, 0);
  assert.deepEqual(await readdir(out), []);
  const media = join(tmp, "fp060-composition-remediation-51Hk0gib");
  const prior = join(tmp, "fp060-auto-preview-D9RQLTT2", "technical");
  const inputs = [
    {
      path: join(media, "original.wav"),
      sha256: TECHNICAL_REPLAY.wav,
      max: 8 * 1024 * 1024,
    },
    {
      path: join(media, "original-captions.json"),
      sha256: TECHNICAL_REPLAY.captions,
      max: 1024 * 1024,
    },
    {
      path: join(prior, "plan.json"),
      sha256: TECHNICAL_REPLAY.plan,
      max: 1024 * 1024,
    },
    {
      path: join(prior, "landscape.mp4"),
      sha256: TECHNICAL_REPLAY.video,
      max: 64 * 1024 * 1024,
    },
  ];
  const [wav, captionsBytes, planBytes, videoBytes] = await Promise.all(
    inputs.map(({ path, sha256, max }) => pinned(path, sha256, max)),
  );
  assert(wav && captionsBytes && planBytes && videoBytes);
  const measured = inspectPcmWav(wav);
  assert.equal(measured.sampleRate, 24000);
  assert(measured.peak > 0);
  const store = await LocalAssetStore.create(join(out, "isolated-store"));
  const asset = await store.put(wav, {
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: measured.durationMs,
    provenance: { source: "imported" },
  });
  // Reuse the exact previously accepted AAC stream, not a new synthesis
  // or a new encode. Its association to the WAV is historical evidence.
  const reference = join(out, "verified-reference.mp4");
  await writeFile(reference, videoBytes, { flag: "wx", mode: 0o600 });
  assert.equal(audioHash(reference), TECHNICAL_REPLAY.decodedAudio);
  const historical: unknown = JSON.parse(planBytes.toString("utf8"));
  const captions: unknown = JSON.parse(captionsBytes.toString("utf8"));
  const reports = [];
  const formats: { name: string; format: VideoFormat }[] = [
    { name: "landscape", format: { width: 1920, height: 1080, fps: 30 } },
    { name: "portrait", format: { width: 1080, height: 1920, fps: 30 } },
  ];
  for (const { name, format } of formats) {
    const { artifact, sha256 } = compileReplayArtifact(
      historical,
      captions,
      profile,
      asset,
      format,
    );
    const verified = await verifyChannelSceneAudio(store, artifact);
    assert.deepEqual(verified.bytes, wav);
    const props = join(out, name + "-props.json");
    await save(props, { artifact });
    const silent = join(out, name + "-silent.mp4");
    const final = join(out, name + ".mp4");
    const durationInFrames = artifact.source.durationInFrames;
    const deadlines = narratedRenderDeadlines(durationInFrames);
    console.log("Rendering", name, durationInFrames, "frames");
    await runSupervised(
      "pnpm",
      [
        "--filter",
        "@framepilot/video",
        "exec",
        "remotion",
        "render",
        "src/channel-scene-preview-entry.tsx",
        "FramePilotChannelScenePreview",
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
      reference,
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
    const probe: unknown = JSON.parse(
      run("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
        "-of",
        "json",
        final,
      ]),
    );
    const report = verifyNarratedProbe(probe, { format, durationInFrames });
    assert.equal(report.audioSampleRate, 24000);
    assert.equal(report.audioChannels, 1);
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
    assert.equal(audioHash(final), TECHNICAL_REPLAY.decodedAudio);
    await save(join(out, name + "-ffprobe.json"), probe);
    reports.push({
      name,
      ...report,
      artifactSha256: sha256,
      propsSha256: replayHash(await readFile(props)),
      videoSha256: replayHash(await readFile(final)),
      decodedAudioHash: audioHash(final),
    });
  }
  for (const { path, sha256, max } of inputs) await pinned(path, sha256, max);
  assertReplayBytes(await readFile(reference), TECHNICAL_REPLAY.video);
  await save(join(out, "qualification-report.json"), {
    scope: "isolated historical preview replay",
    sourceEvidence: TECHNICAL_REPLAY,
    measured,
    profile: profile.theme.id,
    profileVersion: profile.revision,
    narrationProvenance:
      "historical accepted media; voice not independently attested",
    directorOrigin: "replayed-qualification",
    newInference: false,
    newSpeech: false,
    databasePublication: false,
    productionChanges: false,
    editorialApproval: false,
    reports,
  });
  console.log(JSON.stringify({ status: "verified", reports }));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
