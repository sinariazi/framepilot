// Private one-scene review of an existing measured manifest. No DB writes,
// speech synthesis, hosted requests, downloads or production activation.
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  access,
  lstat,
  mkdir,
  readFile,
  statfs,
  writeFile,
} from "node:fs/promises";
import { constants } from "node:fs";
import { resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { stageStandardArchitecture } from "./stage-standard-architecture.ts";
import {
  bindArchitectureArtwork,
  bindChoreography,
  VideoManifestSchema,
} from "@framepilot/schemas";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { inspectPcmWav } from "@framepilot/media";
import {
  COMPOSITION_ID,
  narrationFileName,
  previewNarrationPath,
  validateNarratedManifest,
} from "@framepilot/video/contracts";
import { verifyNarratedProbe, videoCaptions } from "./narrated-render.ts";

const digest = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");
function require(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}
async function json(path: string, value: unknown) {
  await writeFile(path, JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
}
async function disk(path: string, reserve: number) {
  const info = await statfs(path);
  const bytes = info.bavail * info.bsize;
  require(bytes >= (20 + reserve) * 1024 ** 3, "Physical free-space HOLD: " +
    path);
  return bytes;
}
function checkedRun(
  command: string,
  args: string[],
  cwd: string,
  capture = false,
) {
  const r = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: capture ? "pipe" : "inherit",
    timeout: 600_000,
    maxBuffer: 2 * 1024 * 1024,
  });
  require(!r.error && r.status === 0, "Command failed: " + command);
  return r.stdout;
}

async function main() {
  const [
    sourcePath,
    hash,
    start,
    output,
    requiredActions,
    retainedReview,
    exactWav,
  ] = process.argv.slice(2);
  require(sourcePath &&
    hash &&
    /^[a-f0-9]{64}$/.test(hash) &&
    start &&
    /^\d+$/.test(start) &&
    output &&
    requiredActions &&
    retainedReview, "Usage: architecture-review <manifest> <sha256> <start-frame> <output> <required-actions> <retained-review-dir> [exact-wav]");
  const root = findWorkspaceRoot();
  const out = resolve(output);
  require(dirname(out) === resolve(root, "tmp") &&
    out.startsWith(
      resolve(root, "tmp/fp060-artwork-review-"),
    ), "Private review output must be a fresh tmp directory");
  const browser = process.env.REMOTION_BROWSER_EXECUTABLE;
  require(browser, "Set REMOTION_BROWSER_EXECUTABLE to the existing installed browser");
  await access(browser, constants.X_OK);
  const freeBefore = await disk(root, 5);
  await disk(tmpdir(), 5);
  const sourceInfo = await lstat(sourcePath);
  require(sourceInfo.isFile() &&
    !sourceInfo.isSymbolicLink() &&
    sourceInfo.size <= 2 * 1024 * 1024, "Invalid source manifest file");
  const raw = await readFile(sourcePath);
  require(digest(raw) ===
    hash, "Original measured manifest fingerprint mismatch");
  const full = VideoManifestSchema.parse(JSON.parse(raw.toString("utf8")));
  const entry = full.scenes.find((item) => item.startFrame === Number(start));
  require(entry &&
    !entry.choreography &&
    !entry.illustration &&
    !entry.assetIds.length, "Select a retained unanimated narrated scene");
  const asset = full.assets.find((item) => item.id === entry.audioAssetId);
  require(asset?.kind === "audio" &&
    asset.mimeType === "audio/wav", "Missing original WAV");
  const source = bindArchitectureArtwork(
    VideoManifestSchema.parse({
      ...full,
      id: randomUUID(),
      durationInFrames: entry.durationInFrames,
      scenes: [{ ...entry, startFrame: 0 }],
      assets: [asset],
    }),
    entry.scene.id,
    2,
  );

  const audit = JSON.parse(
    await readFile(resolve(out, "artwork-audit.json"), "utf8"),
  ) as {
    registrySha256: string;
    assets: { id: string; sha256: string; gitBlobSha: string }[];
    rejectedIds: string[];
  };
  require(/^[a-f0-9]{64}$/.test(audit.registrySha256) &&
    audit.assets.length === 30, "Retained artwork audit required");

  // The retained CLI may have assigned a different asset ID to identical
  // checkpoint bytes. Accept an explicitly supplied local WAV or a verified
  // registered checkpoint identified by the original SHA in its retained receipt.
  const ids = new Set([asset.id]);
  const receiptPath = resolve(
    dirname(dirname(sourcePath)),
    "checkpoint-audio-files.json",
  );
  try {
    const info = await lstat(receiptPath);
    require(info.isFile() &&
      !info.isSymbolicLink() &&
      info.size <= 2 * 1024 * 1024, "Invalid checkpoint receipt");
    const receipt: unknown = JSON.parse(await readFile(receiptPath, "utf8"));
    function collect(value: unknown, relevant = false) {
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) {
        value.forEach((item) => collect(item, relevant));
        return;
      }
      const record = value as Record<string, unknown>;
      const matched =
        relevant ||
        Object.values(record).includes(asset!.sha256) ||
        record.sceneId === entry!.scene.id;
      for (const [key, val] of Object.entries(record)) {
        if (
          matched &&
          [
            "id",
            "assetId",
            "audioAssetId",
            "sourceAssetId",
            "originalAssetId",
            "checkpointAssetId",
          ].includes(key) &&
          typeof val === "string" &&
          /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(val)
        )
          ids.add(val);
        if (val && typeof val === "object")
          collect(val, matched || key === entry!.scene.id);
      }
    }
    collect(receipt);
  } catch (error) {
    if (!(
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ))
      throw error;
  }
  require(ids.size <= 32, "Too many checkpoint asset candidates");
  let wav: Buffer | undefined;
  if (exactWav) {
    const info = await lstat(exactWav);
    require(info.isFile() &&
      !info.isSymbolicLink() &&
      info.size === asset.sizeBytes, "Unexpected local WAV");
    wav = await readFile(exactWav);
  } else {
    for (const id of ids) {
      const response = await fetch(
        "http://127.0.0.1:3000" + previewNarrationPath(id),
        { redirect: "error", signal: AbortSignal.timeout(20_000) },
      );
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        continue;
      }
      const reader = response.body.getReader();
      const parts: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        if (size > asset.sizeBytes) {
          await reader.cancel();
          break;
        }
        parts.push(part.value);
      }
      if (size !== asset.sizeBytes) continue;
      const bytes = Buffer.concat(parts);
      if (digest(bytes) === asset.sha256) {
        wav = bytes;
        break;
      }
    }
  }
  require(wav &&
    wav.length === asset.sizeBytes &&
    digest(wav) ===
      asset.sha256, "Exact registered checkpoint WAV unavailable; use retained checkpoint path, never regenerate speech");
  const pcm = inspectPcmWav(wav);
  require(pcm.sampleRate === 24000 &&
    pcm.peak > 0 &&
    pcm.durationMs === asset.durationMs, "Retained WAV timing mismatch");

  // Reuse the exact compiled AI choreography from the prior review. Its
  // manifest schema validates the original scene, audio, captions and timing.
  const retainedPath = resolve(retainedReview, "render-props.json");
  const saved = VideoManifestSchema.parse(
    JSON.parse(await readFile(retainedPath, "utf8")).manifest,
  );
  const old = saved.scenes[0];
  const binding = old?.choreography;
  require(saved.scenes.length === 1 &&
    binding?.origin === "ai" &&
    binding.model &&
    binding.promptVersion &&
    old?.scene.id === entry.scene.id &&
    JSON.stringify(old.scene) === JSON.stringify(entry.scene) &&
    JSON.stringify(old.captions) === JSON.stringify(entry.captions) &&
    old.audioAssetId === asset.id &&
    old.durationInFrames === entry.durationInFrames &&
    saved.revisionId === full.revisionId &&
    saved.assets.length === 1 &&
    saved.assets[0]?.sha256 ===
      asset.sha256, "Retained choreography does not match the measured source");
  const manifest = bindChoreography(
    source,
    entry.scene.id,
    { cues: binding.cues },
    {
      origin: "ai",
      model: binding.model,
      promptVersion: binding.promptVersion,
    },
  );
  require(JSON.stringify(manifest.scenes[0]!.choreography!.objectAnimation) ===
    JSON.stringify(binding.objectAnimation), "Retained choreography changed");
  const plan = manifest.scenes[0]!.choreography!.objectAnimation.plan;
  await json(resolve(out, "choreography.json"), {
    sourceManifestSha256: hash,
    originalSceneId: entry.scene.id,
    originalStartFrame: entry.startFrame,
    audioSha256: asset.sha256,
    originalCaptions: entry.captions,
    artwork: manifest.scenes[0]!.architectureArtwork,
    reusedChoreography: true,
    retainedPropsSha256: digest(await readFile(retainedPath)),
    newModelRequests: 0,
    model: binding.model,
    promptVersion: binding.promptVersion,
    cues: binding.cues,
    plan,
    publicationAllowed: false,
  });
  require(requiredActions
    .split(",")
    .every((action) =>
      plan.events.some((event) =>
        action.startsWith("state:")
          ? event.type === "state" && event.status === action.slice(6)
          : event.type === action,
      ),
    ), "Creative action HOLD: required event absent; inspect choreography.json");
  if (
    requiredActions.split(",").includes("state:blocked") &&
    requiredActions.split(",").includes("reject")
  ) {
    const ordered = [...plan.events].sort(
      (a, b) => a.startFrame - b.startFrame,
    );
    require(ordered.some((event) => {
      if (event.type !== "reject") return false;
      const prior = ordered
        .filter(
          (item) =>
            item.type === "state" &&
            item.nodeId === event.nodeId &&
            item.startFrame <= event.startFrame,
        )
        .at(-1);
      return prior?.type === "state" && prior.status === "blocked";
    }), "Creative action HOLD: rejection is not bound to a blocked object");
  }
  const checked = validateNarratedManifest(manifest, "burned-in");
  await disk(root, 5);
  await disk(tmpdir(), 5);
  await mkdir(resolve(out, "public/narration"), {
    recursive: true,
    mode: 0o700,
  });
  await writeFile(resolve(out, "public", narrationFileName(asset.id)), wav, {
    flag: "wx",
    mode: 0o600,
  });
  const provenance = await stageStandardArchitecture(
    root,
    checked,
    resolve(out, "public"),
  );
  require(provenance, "Standard source artwork did not stage");
  await json(resolve(out, "architecture-artwork.json"), provenance);
  const props = resolve(out, "render-props.json");
  await json(props, { manifest: checked, captionMode: "burned-in" });
  const captions = videoCaptions(checked);
  await writeFile(resolve(out, "captions.srt"), captions.srt, { flag: "wx" });
  await writeFile(resolve(out, "captions.vtt"), captions.vtt, { flag: "wx" });
  const video = resolve(out, "scene.mp4");
  const renderStarted = performance.now();
  checkedRun(
    "pnpm",
    [
      "--filter",
      "@framepilot/video",
      "exec",
      "remotion",
      "render",
      "src/entry.ts",
      COMPOSITION_ID,
      video,
      "--props=" + props,
      "--public-dir=" + resolve(out, "public"),
      "--browser-executable=" + browser,
      "--codec=h264",
      "--audio-codec=aac",
      "--pixel-format=yuv420p",
      "--concurrency=1",
      "--disallow-parallel-encoding",
    ],
    root,
  );
  const config = loadRuntimeConfig();
  const report: unknown = JSON.parse(
    checkedRun(
      config.ffprobePath,
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
        "-of",
        "json",
        video,
      ],
      root,
      true,
    ),
  );
  const media = verifyNarratedProbe(report, checked);
  checkedRun(
    config.ffmpegPath,
    ["-nostdin", "-v", "error", "-xerror", "-i", video, "-f", "null", "-"],
    root,
  );
  const freeAfter = await disk(root, 0);
  await disk(tmpdir(), 0);
  require(digest(await readFile(sourcePath)) ===
    hash, "Retained source modified");
  await json(resolve(out, "review-report.json"), {
    status: "PRIVATE_VISUAL_REVIEW_HOLD",
    sourceManifestSha256: hash,
    videoSha256: digest(await readFile(video)),
    originalStartFrame: entry.startFrame,
    audioSha256: asset.sha256,
    registrySha256: audit.registrySha256,
    artworkProvenance: provenance,
    reusedChoreography: true,
    newModelRequests: 0,
    media,
    renderElapsedMs: Math.round(performance.now() - renderStarted),
    freeBefore,
    freeAfter,
    newSpeechRequests: 0,
    hostedRequests: 0,
    creativeApproval: false,
    publicationAllowed: false,
  });
  console.log("FP-060 PRIVATE ARCHITECTURE REVIEW:", video);
}

main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Private review failed",
  );
  process.exitCode = 1;
});
