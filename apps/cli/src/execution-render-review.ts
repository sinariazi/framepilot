import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  APPROVED_LOCAL_MODEL,
  FLAT_CACHE_DIRECTOR_VERSION,
  VideoManifestSchema,
  compileBoundExecution,
} from "@framepilot/schemas";
import { inspectPcmWav } from "@framepilot/media";
import { narrationFileName } from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { stageStandardArchitecture } from "./stage-standard-architecture.ts";
import { videoCaptions, verifyNarratedProbe } from "./narrated-render.ts";

// Private review only. Use the same composition, staging and probe gate as
// narrated export, without declaring editorial approval or creating a project.
const sha = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
async function main() {
  const root = findWorkspaceRoot();
  assert.equal(
    process.argv.length,
    3,
    "Supply successful measured execution evidence directory.",
  );
  const source = resolve(root, process.argv[2]!);
  const bytes = await readFile(join(source, "prepared-manifest.json"));
  const read = async (name: string) =>
    JSON.parse(await readFile(join(source, name), "utf8"));
  const outcome = await read("outcome.json");
  const receipt = await read("proposal-replay.json");
  const originalBytes = await readFile(join(source, "model-proposal.json"));
  const original = JSON.parse(originalBytes.toString("utf8"));
  const adapted = await read("adapted-proposal.json");
  const prior = VideoManifestSchema.parse(await read("source-manifest.json"));
  const manifest = VideoManifestSchema.parse(
    JSON.parse(bytes.toString("utf8")),
  );
  assert.equal(outcome.passed, true);
  assert.equal(outcome.scope, "isolated-measured-worked-example");
  assert.equal(outcome.proposalReplay, true);
  assert.equal(outcome.inferenceRequests, 0);
  assert.equal(outcome.rendered, false);
  assert.equal(outcome.productionMutation, false);
  assert.equal(receipt.sha256, sha(originalBytes));
  assert.equal(receipt.compiledContract, FLAT_CACHE_DIRECTOR_VERSION);
  assert.equal(receipt.newInference, false);
  assert.equal(receipt.manualCreativeEdits, false);
  assert.equal(original.model, APPROVED_LOCAL_MODEL);
  const { requests, ...header } = original.data;
  assert.ok(Array.isArray(requests));
  assert.deepEqual(adapted, {
    ...header,
    steps: requests.flatMap((group: { steps: unknown[] }) => group.steps),
  });
  assert.equal(manifest.scenes.length, 1);
  assert.equal(manifest.durationInFrames, 519);
  assert.deepEqual(manifest.format, { width: 1920, height: 1080, fps: 30 });
  const entry = manifest.scenes[0]!;
  assert.equal(entry.scene.id, "worked_example");
  assert.ok(entry.executionBinding);
  assert.equal(
    entry.executionBinding.promptVersion,
    FLAT_CACHE_DIRECTOR_VERSION,
  );
  const { executionBinding, architectureArtwork, ...unchanged } = entry;
  assert.ok(architectureArtwork);
  assert.deepEqual({ ...manifest, scenes: [unchanged] }, prior);
  // All non-mechanical milestones and anchors must be the same as the
  // retained model proposal. Only the documented expansions may differ.
  const explicit = adapted.steps as {
    action: string;
    captionId: string;
    readCaptionId?: string;
  }[];
  const actual = executionBinding.plan.events;
  const expected = explicit.flatMap((step, index) => {
    const event = { action: step.action, captionId: step.captionId };
    if (step.action === "send")
      return [event, { action: "accept", captionId: step.captionId }];
    if (step.action === "database-result")
      return [
        { action: "call", captionId: step.readCaptionId ?? step.captionId },
        event,
      ];
    if (
      (step.action === "cache-hit" || step.action === "cache-miss") &&
      explicit[index - 1]?.action !== "cache-lookup"
    )
      return [{ action: "cache-lookup", captionId: step.captionId }, event];
    return [event];
  });
  assert.deepEqual(
    actual.map(({ action, captionId }) => ({ action, captionId })),
    expected,
  );
  const compiled = compileBoundExecution(
    manifest,
    entry,
    executionBinding,
  ).compiled;
  const final = compiled.at(518);
  assert.equal(final.counts.completed, 2);
  assert.equal(final.counts.failed, 0);
  assert.deepEqual(final.dataStore?.cachedKeys, ["profile"]);
  assert.deepEqual(
    final.items.map((item) => item.client),
    ["succeeded", "succeeded"],
  );
  const asset = manifest.assets.find((item) => item.id === entry.audioAssetId);
  assert.ok(asset?.kind === "audio" && asset.mimeType === "audio/wav");
  const wav = await readFile(join(source, "narration.wav"));
  assert.equal(
    sha(wav),
    "d038d41334868283a945d46c8e307493a2e06c0b23a246c9964e205cee835d66",
  );
  assert.equal(sha(wav), asset.sha256);
  assert.equal(wav.byteLength, asset.sizeBytes);
  const pcm = inspectPcmWav(wav);
  assert.equal(pcm.durationMs, 17278);
  assert.equal(pcm.durationMs, asset.durationMs);
  assert.equal(pcm.sampleRate, 24000);
  assert.ok(pcm.peak > 0);
  const captionMode = "burned-in" as const;
  const selection = selectNarratedRender(manifest, captionMode);
  assert.equal(selection.compositionId, "FramePilot");
  assert.ok(isDeepStrictEqual(selection.manifest, manifest));
  // Explicit local browser prevents an implicit browser installation.
  const browser = process.env.REMOTION_BROWSER_EXECUTABLE;
  assert.ok(
    browser,
    "Set REMOTION_BROWSER_EXECUTABLE to an installed browser.",
  );
  await access(browser, constants.X_OK);
  await mkdir(join(root, "tmp"), { recursive: true });
  const target = await mkdtemp(
    join(root, "tmp", "fp060-execution-render-review-"),
  );
  const save = async (name: string, data: unknown) =>
    writeFile(join(target, name), JSON.stringify(data, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  console.log("Evidence: " + target);
  let phase = "staging";
  try {
    await writeFile(join(target, "prepared-manifest.json"), bytes, {
      flag: "wx",
      mode: 0o600,
    });
    const staging = join(target, "public");
    const audioPath = join(staging, narrationFileName(asset.id));
    await mkdir(dirname(audioPath), { recursive: true, mode: 0o700 });
    await writeFile(audioPath, wav, { flag: "wx", mode: 0o600 });
    const artwork = await stageStandardArchitecture(root, manifest, staging);
    assert.ok(artwork);
    await save("artwork-receipt.json", artwork);
    const props = { manifest: selection.manifest, captionMode };
    await save("render-props.json", props);
    const captions = videoCaptions(manifest);
    await writeFile(join(target, "captions.srt"), captions.srt, {
      flag: "wx",
      mode: 0o600,
    });
    await writeFile(join(target, "captions.vtt"), captions.vtt, {
      flag: "wx",
      mode: 0o600,
    });
    const run = (command: string, args: string[], timeout: number) => {
      const result = spawnSync(command, args, {
        cwd: root,
        encoding: "utf8",
        timeout,
        maxBuffer: 4 * 1024 * 1024,
        killSignal: "SIGKILL",
      });
      if (result.error || result.status !== 0)
        throw Error(
          command +
            " failed: " +
            (result.error?.message ?? result.stderr.slice(-1000)),
        );
      return result.stdout;
    };
    phase = "render";
    const output = join(target, "scene.mp4");
    console.log(
      "Rendering exact retained execution binding with original measured audio",
    );
    const render = spawnSync(
      "pnpm",
      [
        "--filter",
        "@framepilot/video",
        "exec",
        "remotion",
        "render",
        "src/entry.ts",
        selection.compositionId,
        output,
        "--props=" + join(target, "render-props.json"),
        "--public-dir=" + staging,
        "--browser-executable=" + browser,
        "--codec=h264",
        "--audio-codec=aac",
        "--pixel-format=yuv420p",
        "--concurrency=1",
        "--disallow-parallel-encoding",
      ],
      { cwd: root, stdio: "inherit", timeout: 600000, killSignal: "SIGKILL" },
    );
    if (render.error || render.status !== 0)
      throw Error(
        "Remotion render failed: " + (render.error?.message ?? render.status),
      );
    phase = "verification";
    const probe = JSON.parse(
      run(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
          "-of",
          "json",
          output,
        ],
        15000,
      ),
    );
    await save("ffprobe.json", probe);
    const verified = verifyNarratedProbe(probe, manifest);
    run(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-i",
        output,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-f",
        "null",
        "-",
      ],
      120000,
    );
    const peakResult = spawnSync(
      "ffmpeg",
      [
        "-nostdin",
        "-hide_banner",
        "-v",
        "info",
        "-xerror",
        "-i",
        output,
        "-map",
        "0:a:0",
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
      ],
      { encoding: "utf8", timeout: 120000, maxBuffer: 1024 * 1024 },
    );
    const peak = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(
      peakResult.stderr ?? "",
    );
    assert.ok(
      !peakResult.error &&
        peakResult.status === 0 &&
        peak &&
        Number(peak[1]) > -60,
      "Rendered narration silent or invalid.",
    );
    await save("verification.json", {
      passed: true,
      scope: "retained-ai-execution-render",
      source,
      sourceManifestSha256: sha(bytes),
      originalProposalSha256: sha(originalBytes),
      audioSha256: sha(wav),
      videoSha256: sha(await readFile(output)),
      ...verified,
      decodedPeakDbfs: Number(peak[1]),
      freshSelection: false,
      newInference: 0,
      newSpeech: 0,
      newCaptionAlignment: 0,
      manualCreativeEdits: false,
      productionMutation: false,
      editorialApproval: false,
      publicationAllowed: false,
      captionAccuracy: "HOLD",
    });
    console.log(
      "RETAINED AI EXECUTION RENDER VERIFIED; editorial and fresh generation HOLD",
    );
  } catch (error) {
    await save("outcome.json", {
      passed: false,
      phase,
      detail: error instanceof Error ? error.message : "Unknown review failure",
      productionMutation: false,
      editorialApproval: false,
    });
    throw error;
  } finally {
    console.log("Evidence: " + target);
  }
}
void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Render review failed",
  );
  process.exitCode = 1;
});
