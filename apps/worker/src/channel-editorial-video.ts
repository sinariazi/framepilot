import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { open, lstat, readdir, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  inspectPcmWav,
  serializeSrt,
  serializeVtt,
  type LocalAssetStore,
} from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  IdSchema,
  LIMITS,
  narratedRenderDeadlines,
  type Caption,
} from "@framepilot/schemas";
import {
  artifactHash,
  type ChannelNarrationBindingRepository,
} from "@framepilot/storage";
import { scenePcm } from "../../cli/src/modular-render.ts";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { recoverChannelEditorialScene } from "./channel-quality-director.ts";
import { recoverRejectedSceneDiagnostic } from "./channel-rejected-scene-diagnostic.ts";
import { runSupervised } from "./process-supervisor.ts";

type Recovery = Parameters<typeof recoverChannelEditorialScene>[0];
type SceneReference = Pick<
  Recovery,
  "directory" | "runSha256" | "narrationReceiptSha256"
> & {
  sceneId: string;
};
type Scope = Pick<Recovery["scope"], "projectId" | "revisionId">;
type ReviewInput = Pick<Recovery, "narration" | "key" | "signal"> & {
  boards: Pick<ChannelNarrationBindingRepository, "getStoryboard">;
  scope: Scope;
  scenes: readonly SceneReference[];
  captionMode: "burned-in" | "sidecar";
  orientation?: "landscape" | "portrait";
};
const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const hash = (value: unknown) =>
  artifactHash(JSON.parse(JSON.stringify(value)));

// No inference, approval or writes to project history. Only accepted runs
// for the same frozen storyboard may supply review render instructions.
export async function prepareChannelEditorialVideo(input: ReviewInput) {
  return prepareEditorialReview(input, false);
}

// A private preview is never a complete-video approval or export.
async function prepareEditorialReview(
  input: ReviewInput,
  preview: boolean,
  diagnosticIndex?: 0 | 1,
) {
  const projectId = IdSchema.parse(input.scope.projectId);
  const revisionId = IdSchema.parse(input.scope.revisionId);
  const scope = { projectId, revisionId };
  const { boards, signal, captionMode } = input;
  if (captionMode !== "burned-in" && captionMode !== "sidecar")
    throw new Error("Explicit caption mode required.");
  signal?.throwIfAborted();
  const board = await boards.getStoryboard(scope);
  const storyboard = board?.revision.storyboard;
  if (
    !board ||
    !storyboard ||
    board.revision.status !== "draft" ||
    board.revision.id !== revisionId ||
    board.revision.projectId !== projectId ||
    hash(board.revision) !== board.revisionSha256 ||
    hash(board.profile) !== board.profileSha256
  )
    throw new Error("Exact frozen channel storyboard required.");
  const references = input.scenes.map((item) => ({ ...item }));
  if (preview) {
    if (
      references.length !== 1 ||
      !storyboard.scenes.some(({ id }) => id === references[0]!.sceneId)
    )
      throw new Error(
        "One exact frozen storyboard scene required for a private preview.",
      );
  } else if (
    references.length === 0 ||
    references.length !== storyboard.scenes.length ||
    references.some(({ sceneId }, i) => sceneId !== storyboard.scenes[i]!.id)
  )
    throw new Error("Complete ordered editorial scene references required.");

  const format = board.revision.brief.format;
  const items = [];
  const captions: Caption[] = [];
  let startFrame = 0;
  for (const reference of references) {
    const recovery = {
      ...reference,
      scope: { ...scope, sceneId: reference.sceneId },
      narration: input.narration,
      key: input.key,
      signal,
    };
    const { props, receipt, candidateSha256 } =
      diagnosticIndex === undefined
        ? await recoverChannelEditorialScene(recovery)
        : await recoverRejectedSceneDiagnostic(recovery, diagnosticIndex);
    if (
      receipt.revisionSha256 !== board.revisionSha256 ||
      receipt.profileSha256 !== board.profileSha256 ||
      hash(receipt.format) !== hash(format)
    )
      throw new Error("Editorial scene differs from frozen video identity.");
    if (
      captionMode === "burned-in" &&
      props.source.captions.some(({ text }) => text.length > 120)
    )
      throw new Error("Burned-in caption exceeds 120 characters.");
    const durationInFrames = props.source.durationInFrames;
    for (const [cueIndex, cue] of props.source.captions.entries()) {
      // Round the combined offset once. Do not accumulate per-scene rounding.
      captions.push({
        ...cue,
        id: `scene-${items.length + 1}-cue-${cueIndex + 1}`,
        startMs: Math.ceil((startFrame * 1000) / format.fps + cue.startMs),
        endMs: Math.ceil((startFrame * 1000) / format.fps + cue.endMs),
      });
    }
    items.push({
      sceneId: reference.sceneId,
      runSha256: reference.runSha256,
      narrationReceiptSha256: reference.narrationReceiptSha256,
      candidateSha256,
      startFrame,
      durationInFrames,
      audio: receipt.audioAsset,
      props,
    });
    startFrame += durationInFrames;
    if (startFrame > LIMITS.maxVideoSeconds * format.fps)
      throw new Error("Editorial video exceeds duration limit.");
  }
  if (hash((await boards.getStoryboard(scope)) ?? null) !== hash(board))
    throw new Error("Channel storyboard changed during editorial assembly.");
  signal?.throwIfAborted();
  return {
    ...scope,
    format,
    captionMode,
    revisionSha256: board.revisionSha256,
    profileSha256: board.profileSha256,
    editVersion: board.editVersion,
    snapshotSha256: hash(board),
    durationInFrames: startFrame,
    captions,
    items,
  };
}

// Render one cut-only master. Remotion renders silent frames; FFmpeg muxes
// one narration track on the same integer-frame PCM timeline. Outputs are
// private review artifacts, not approved renders or production exports.
export async function renderChannelEditorialVideo(
  input: ReviewInput,
  store: Pick<LocalAssetStore, "read">,
  target: string,
  binaries = { ffmpegPath: "ffmpeg", ffprobePath: "ffprobe" },
) {
  return renderEditorialReview(input, store, target, binaries, false);
}

export async function renderChannelEditorialScenePreview(
  input: ReviewInput,
  store: Pick<LocalAssetStore, "read">,
  target: string,
  binaries = { ffmpegPath: "ffmpeg", ffprobePath: "ffprobe" },
) {
  return renderEditorialReview(input, store, target, binaries, true);
}

// Fixed rejected candidate diagnostic. No eligibility or approval receipt is
// produced. A distinct file name and report prevent confusion with review.
export async function renderRejectedSceneDiagnostic(
  input: ReviewInput,
  store: Pick<LocalAssetStore, "read">,
  target: string,
  index: 0 | 1,
  binaries = { ffmpegPath: "ffmpeg", ffprobePath: "ffprobe" },
) {
  if (
    (index !== 0 && index !== 1) ||
    !basename(target).startsWith("fp060-editorial-video-diagnostic-")
  )
    throw new Error("Explicit private diagnostic target required.");
  return renderEditorialReview(input, store, target, binaries, true, index);
}

async function renderEditorialReview(
  input: ReviewInput,
  store: Pick<LocalAssetStore, "read">,
  target: string,
  binaries: { ffmpegPath: string; ffprobePath: string },
  preview: boolean,
  diagnosticIndex?: 0 | 1,
) {
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(target);
  const stat = await lstat(out);
  if (
    out !== target ||
    dirname(out) !== tmp ||
    !/^fp060-editorial-video-[A-Za-z0-9_-]+$/.test(basename(out)) ||
    !stat.isDirectory() ||
    (stat.mode & 0o077) !== 0 ||
    (process.getuid && stat.uid !== process.getuid()) ||
    (await readdir(out)).length > 0
  )
    throw new Error("An empty private editorial video directory is required.");
  const prepared = await prepareEditorialReview(
    input,
    preview,
    diagnosticIndex,
  );
  const { items, captions, durationInFrames } = prepared;
  if (
    input.orientation &&
    input.orientation !== "landscape" &&
    input.orientation !== "portrait"
  )
    throw new Error("Invalid editorial render orientation.");
  const format =
    input.orientation === "portrait"
      ? {
          width: 1080 as const,
          height: 1920 as const,
          fps: prepared.format.fps,
        }
      : input.orientation === "landscape"
        ? {
            width: 1920 as const,
            height: 1080 as const,
            fps: prepared.format.fps,
          }
        : prepared.format;
  const deadlines = narratedRenderDeadlines(durationInFrames);
  const signal = AbortSignal.any([
    ...(input.signal ? [input.signal] : []),
    AbortSignal.timeout(deadlines.supervisorMs),
  ]);
  const save = (name: string, value: string) =>
    writeFile(join(out, name), value, { flag: "wx", mode: 0o600 });
  const pcm = await open(join(out, "narration.pcm"), "wx", 0o600);
  const narrationHash = createHash("sha256");
  let samples = 0;
  try {
    for (const item of items) {
      signal.throwIfAborted();
      const { audio, durationInFrames } = item;
      if (audio.kind !== "audio" || audio.mimeType !== "audio/wav")
        throw new Error("Editorial narration requires PCM WAV.");
      const media = await store.read(audio.id);
      const wav = Buffer.from(media.bytes);
      if (
        hash(media.asset) !== hash(audio) ||
        wav.length !== audio.sizeBytes ||
        sha(wav) !== audio.sha256
      )
        throw new Error("Frozen editorial WAV fingerprint mismatch.");
      const measured = inspectPcmWav(wav);
      if (
        measured.sampleRate !== 24000 ||
        measured.peak === 0 ||
        measured.durationMs !== audio.durationMs
      )
        throw new Error("Invalid measured editorial narration.");
      const chunk = scenePcm(wav, durationInFrames, format.fps);
      await pcm.writeFile(chunk);
      narrationHash.update(chunk);
      samples += chunk.length / 2;
    }
  } finally {
    await pcm.close();
  }
  if (samples !== durationInFrames * (24000 / format.fps))
    throw new Error("Editorial narration and frame totals differ.");

  const propsForRender = {
    format,
    captionMode: prepared.captionMode,
    scenes: items.map(({ props }) => ({ ...props, format })),
  };
  const propsJson = JSON.stringify(propsForRender);
  await save("render-props.json", propsJson);
  const durationMs = Math.ceil((durationInFrames * 1000) / format.fps);
  const srt = serializeSrt(captions, durationMs);
  const vtt = serializeVtt(captions, durationMs);
  await save("captions.srt", srt);
  await save("captions.vtt", vtt);
  function run(executable: string, args: string[], timeoutMs: number) {
    return runSupervised(executable, args, { cwd: root, signal, timeoutMs });
  }
  const started = performance.now();
  const silent = join(out, "silent.mp4");
  const final = join(
    out,
    diagnosticIndex === undefined ? "video.mp4" : "rejected-diagnostic.mp4",
  );
  await run(
    "pnpm",
    [
      "--filter",
      "@framepilot/video",
      "exec",
      "remotion",
      "render",
      "src/channel-semantic-preview-entry.tsx",
      "FramePilotChannelEditorialReview",
      silent,
      "--props=" + join(out, "render-props.json"),
      "--codec=h264",
      "--pixel-format=yuv420p",
      "--concurrency=1",
      "--disallow-parallel-encoding",
      "--muted",
    ],
    deadlines.renderMs,
  );
  await run(
    binaries.ffmpegPath,
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-n",
      "-i",
      silent,
      "-f",
      "s16le",
      "-ar",
      "24000",
      "-ac",
      "1",
      "-i",
      join(out, "narration.pcm"),
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "96k",
      "-movflags",
      "+faststart",
      final,
    ],
    deadlines.decodeMs,
  );
  signal.throwIfAborted();
  const probe = execFileSync(
    binaries.ffprobePath,
    [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
      "-of",
      "json",
      final,
    ],
    { encoding: "utf8", timeout: 15000, maxBuffer: 1024 * 1024 },
  );
  const verified = verifyNarratedProbe(JSON.parse(probe), {
    format,
    durationInFrames,
  });
  if (verified.audioSampleRate !== 24000 || verified.audioChannels !== 1)
    throw new Error("Unexpected editorial audio stream.");
  await run(
    binaries.ffmpegPath,
    [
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
    ],
    deadlines.decodeMs,
  );
  const current = await input.boards.getStoryboard(input.scope);
  if (!current || hash(current) !== prepared.snapshotSha256)
    throw new Error("Channel storyboard changed during editorial render.");
  const videoHash = createHash("sha256");
  for await (const chunk of createReadStream(final, { signal }))
    videoHash.update(chunk);
  const report = {
    scope:
      diagnosticIndex !== undefined
        ? "private rejected-candidate diagnostic, NOT approved or eligible"
        : preview
          ? "private editorial scene preview, not approved"
          : "private editorial review, not approved",
    ...(diagnosticIndex !== undefined
      ? {
          diagnosticCandidateIndex: diagnosticIndex,
          originalStatus: "rejected",
          newHostedRequests: 0,
        }
      : {}),
    projectId: prepared.projectId,
    revisionId: prepared.revisionId,
    revisionSha256: prepared.revisionSha256,
    profileSha256: prepared.profileSha256,
    captionMode: prepared.captionMode,
    scenes: items.map(({ props, audio, ...scene }, i) => ({
      ...scene,
      scenePropsSha256: hash(props),
      ...(input.orientation
        ? { renderScenePropsSha256: hash(propsForRender.scenes[i]) }
        : {}),
      audioSha256: audio.sha256,
      captionsSha256: hash(props.source.captions),
    })),
    ...verified,
    samples,
    narrationPcmSha256: narrationHash.digest("hex"),
    propsSha256: sha(Buffer.from(propsJson)),
    videoSha256: videoHash.digest("hex"),
    srtSha256: sha(Buffer.from(srt)),
    vttSha256: sha(Buffer.from(vtt)),
    elapsedMs: Math.round(performance.now() - started),
  };
  signal.throwIfAborted();
  await save("verification.json", JSON.stringify(report, null, 2) + "\n");
  return report;
}
