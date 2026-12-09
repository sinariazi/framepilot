import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { LocalAssetStore, verifyChannelSceneAudio } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  ChannelDirectorReceiptV1Schema,
  ChannelNarrationReceiptV1Schema,
  compileChannelSemanticChoreographyV1,
  compileChannelSemanticPlanV1,
  narratedRenderDeadlines,
  type VideoFormat,
} from "@framepilot/schemas";
import { artifactHash } from "@framepilot/storage";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "../../../packages/schemas/src/channel-semantic-plan.fixture.ts";
import { semanticChoreography } from "../../../packages/schemas/src/channel-semantic-choreography.fixture.ts";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import {
  openDirectorJournal,
  openNarrationJournal,
} from "./channel-narration-journal.ts";
import { runSupervised } from "./process-supervisor.ts";

const narrationSha =
  "5c17aaacb133daddb8e116ce904f6a5f85cf4a9eb146c2994094a7c82f0d6f35";
const directorSha =
  "ccf2119560cdd335521f1538fd8db281066d4dc78ca146aca41f1a1ec0534a9c";
const sceneSha =
  "c9a570f12060f6fd4056b388228aa391c6780fffc3d503a580ac2999b5105c25";
const wavSha =
  "da63ea0d148c64f919a1e9bb2bc5167aaa19bcdbd83fd903c02974562dfa543d";
const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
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

async function privateKey(path: string) {
  const stat = await lstat(path);
  assert(stat.isFile() && stat.nlink === 1 && stat.size === 32);
  assert.equal(stat.mode & 0o077, 0);
  assert.equal(await realpath(path), path);
  return readFile(path);
}

async function main() {
  const mode = process.argv[2];
  assert.deepEqual(process.argv.slice(2), [mode]);
  assert(
    mode === "--private-semantic-reference" ||
      mode === "--private-semantic-choreography" ||
      mode === "--private-semantic-editorial",
  );
  const editorial = mode === "--private-semantic-editorial";
  const motion = editorial || mode === "--private-semantic-choreography";
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(process.env.FP060_SEMANTIC_TARGET ?? "");
  assert.equal(dirname(out), tmp);
  assert.match(
    basename(out),
    editorial
      ? /^fp060-semantic-editorial-[A-Za-z0-9_-]+$/
      : motion
        ? /^fp060-semantic-motion-[A-Za-z0-9_-]+$/
        : /^fp060-semantic-reference-[A-Za-z0-9_-]+$/,
  );
  assert.equal((await lstat(out)).mode & 0o077, 0);
  assert.deepEqual(await readdir(out), []);
  const prior = await realpath(
    join(tmp, "fp060-channel-local-narration-BNkgvtjM"),
  );
  const oldDirector = await realpath(
    join(tmp, "fp060-channel-director-real-SLlJvJSN"),
  );
  const narrationKey = await privateKey(join(prior, "private-receipt.key"));
  const directorKey = await privateKey(
    join(oldDirector, "private-director.key"),
  );
  const narrationJournal = await openNarrationJournal(
    join(prior, "receipts"),
    narrationKey,
  );
  const directorJournal = await openDirectorJournal(
    join(oldDirector, "director-receipts"),
    directorKey,
  );
  narrationKey.fill(0);
  directorKey.fill(0);
  const receipt = ChannelNarrationReceiptV1Schema.parse(
    await narrationJournal.read(narrationSha),
  );
  const director = ChannelDirectorReceiptV1Schema.parse(
    await directorJournal.read(directorSha),
  );
  const artifact = director.artifact;
  assert.equal(director.sceneSha256, sceneSha);
  assert.equal(artifactHash(artifact), sceneSha);
  assert.equal(director.narrationReceiptSha256, narrationSha);
  assert.equal(director.revisionSha256, receipt.revisionSha256);
  assert.deepEqual(artifact.source, receipt.source);
  assert.deepEqual(artifact.audioAsset, receipt.audioAsset);
  assert.deepEqual(artifact.reference, receipt.reference);
  assert.equal(artifact.profileSha256, receipt.profileSha256);
  assert.equal(artifactHash(artifact.profileSnapshot), receipt.profileSha256);
  assert.equal(artifactHash(receipt.source.captions), artifact.captionSha256);
  assert.deepEqual(artifact.profileSnapshot, semanticProfile);
  assert.deepEqual(artifact.reference, semanticReference);
  assert.deepEqual(receipt.source.captions, semanticSource.captions);
  assert.equal(receipt.source.audioSha256, wavSha);
  assert.equal(receipt.source.durationInFrames, 768);
  assert.equal(receipt.source.audioDurationMs, 25598);
  const store = await LocalAssetStore.create(join(prior, "isolated-store"));
  const audio = await verifyChannelSceneAudio(store, artifact);
  assert.equal(hash(audio.bytes), wavSha);
  assert.equal(audio.measured.sampleRate, 24000);
  assert.equal(audio.measured.frames, 614352);

  const source = receipt.source;
  const profile = artifact.profileSnapshot;
  const reference = artifact.reference;
  const compiled = compileChannelSemanticPlanV1(
    profile,
    reference,
    source,
    semanticPlan,
  );
  const choreography = motion
    ? compileChannelSemanticChoreographyV1(compiled, semanticChoreography).track
    : undefined;
  const wav = join(out, "original.wav");
  const encoded = join(out, "narration.m4a");
  await writeFile(wav, audio.bytes, { flag: "wx", mode: 0o600 });
  const samples = (source.durationInFrames * 24000) / source.fps;
  assert.equal(samples - audio.measured.frames, 48);
  run("ffmpeg", [
    "-nostdin",
    "-v",
    "error",
    "-n",
    "-i",
    wav,
    "-af",
    "apad=pad_len=48",
    "-c:a",
    "aac",
    "-b:a",
    "96k",
    "-ar",
    "24000",
    "-ac",
    "1",
    encoded,
  ]);
  const decoded = audioHash(encoded);
  const reports = [];
  const formats: { name: string; format: VideoFormat }[] = [
    { name: "landscape", format: { width: 1920, height: 1080, fps: 30 } },
    { name: "portrait", format: { width: 1080, height: 1920, fps: 30 } },
  ];
  for (const { name, format } of formats) {
    const props = join(out, name + "-props.json");
    await save(props, {
      profile,
      reference,
      source,
      plan: compiled.plan,
      ...(choreography ? { choreography } : {}),
      ...(editorial ? { presentation: "editorial-v1" } : {}),
      format,
    });
    const silent = join(out, name + "-silent.mp4");
    const final = join(out, name + ".mp4");
    const durationInFrames = source.durationInFrames;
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
      "-n",
      "-i",
      silent,
      "-i",
      encoded,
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
    const verified = verifyNarratedProbe(probe, { format, durationInFrames });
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
    await save(join(out, name + "-ffprobe.json"), probe);
    reports.push({
      name,
      ...verified,
      propsSha256: hash(await readFile(props)),
      videoSha256: hash(await readFile(final)),
      decodedAudioHash: decoded,
    });
  }
  assert.equal(hash(await readFile(wav)), wavSha);
  const original = await verifyChannelSceneAudio(store, artifact);
  assert.deepEqual(original.bytes, audio.bytes);
  assert.deepEqual(await narrationJournal.read(narrationSha), receipt);
  assert.deepEqual(await directorJournal.read(directorSha), director);
  await save(join(out, "qualification-report.json"), {
    scope: editorial
      ? "private hand-authored semantic editorial reference"
      : motion
        ? "private hand-authored semantic choreography reference"
        : "private hand-authored semantic reference",
    narrationSha,
    directorSha,
    sceneSha,
    wavSha,
    planSha256: artifactHash(compiled.plan),
    ...(editorial ? { presentation: "editorial-v1" } : {}),
    ...(choreography ? { choreographySha256: artifactHash(choreography) } : {}),
    originalSamples: audio.measured.frames,
    paddingSamples: 48,
    durationInFrames: source.durationInFrames,
    newInference: false,
    newSpeech: false,
    databasePublication: false,
    editorialApproval: false,
    reports,
  });
  console.log(JSON.stringify({ status: "verified", reports }));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
