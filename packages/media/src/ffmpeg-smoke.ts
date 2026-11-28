import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { IdSchema } from "@framepilot/schemas";
import {
  audioProbeMime,
  FFmpegMediaProcessor,
  inspectPcmWav,
  LocalAssetStore,
  MAX_ASSET_BYTES,
  MediaProcessError,
} from "./index.ts";
import { fixtureWav } from "./fixture.ts";

async function main() {
  const [first, second, ...extra] = process.argv.slice(2);
  if (
    !IdSchema.safeParse(first).success ||
    !IdSchema.safeParse(second).success ||
    first === second ||
    extra.length
  )
    throw new MediaProcessError(
      "INVALID_INPUT",
      "Usage: media:smoke <first-audio-id> <second-audio-id>",
    );
  const root = findWorkspaceRoot();
  const config = loadRuntimeConfig();
  const store = await LocalAssetStore.create(config.dataDir);
  const processor = new FFmpegMediaProcessor({
    ffmpegPath: config.ffmpegPath,
    ffprobePath: config.ffprobePath,
  });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  const signal = controller.signal;
  try {
    const fixture = fixtureWav();
    const fixtureProbe = await processor.probe(fixture, "audio/wav", signal);
    if (
      fixtureProbe.kind !== "audio" ||
      fixtureProbe.durationMs !== 250 ||
      fixtureProbe.sampleRate !== 16000
    )
      throw new Error("Fixture probe mismatch.");
    const fixtureNormalized = await processor.normalize(
      fixture,
      "audio/wav",
      signal,
    );
    if (inspectPcmWav(fixtureNormalized.bytes).frames !== 6000)
      throw new Error("Fixture resampling mismatch.");
    const videoPath = resolve(root, "data/cli/habits-demo/video.mp4");
    if ((await stat(videoPath)).size > MAX_ASSET_BYTES)
      throw new Error("Video fixture exceeds size limit.");
    const video = await processor.probe(
      await readFile(videoPath),
      "video/mp4",
      signal,
    );
    if (
      video.kind !== "video" ||
      video.codec !== "h264" ||
      video.durationMs !== 30000 ||
      video.width !== 1920 ||
      video.height !== 1080 ||
      video.fps !== 30 ||
      video.audioStreams !== 0
    )
      throw new Error("Video fixture probe mismatch.");
    const normalized = [];
    const results = [];
    for (const id of [first!, second!]) {
      const { asset, bytes } = await store.read(id);
      const mime = audioProbeMime(asset);
      const measured = await processor.probe(bytes, mime, signal);
      const result = await processor.normalize(bytes, mime, signal);
      const stored = await store.put(result.bytes, {
        ...result.description,
        provenance: {
          ...result.description.provenance,
          license: asset.provenance.license,
        },
      });
      const resolved = await store.resolve(stored.id);
      normalized.push(result.bytes);
      results.push({
        sourceId: id,
        measured,
        normalized: inspectPcmWav(result.bytes),
        asset: stored,
        path: resolved.path,
      });
    }
    const joined = await processor.concatenate(normalized, signal);
    const combined = await store.put(joined.bytes, joined.description);
    const combinedPath = (await store.resolve(combined.id)).path;
    let malformedRejected = false;
    const malformed = Buffer.from(fixture.slice(0, 44));
    try {
      await processor.normalize(malformed, "audio/wav", signal);
    } catch (error) {
      if (
        !(error instanceof MediaProcessError) ||
        !["PROCESS_FAILED", "INVALID_OUTPUT"].includes(error.code)
      )
        throw error;
      malformedRejected = true;
    }
    if (!malformedRejected)
      throw new Error("Malformed fixture unexpectedly normalized.");
    let failureRejected = false;
    try {
      await new FFmpegMediaProcessor({
        ffmpegPath: config.ffmpegPath,
        ffprobePath: resolve(root, "nonexistent-framepilot-ffprobe"),
      }).probe(fixture, "audio/wav", signal);
    } catch (error) {
      if (!(error instanceof MediaProcessError) || error.code !== "UNAVAILABLE")
        throw error;
      failureRejected = true;
    }
    if (!failureRejected)
      throw new Error("Missing subprocess unexpectedly succeeded.");
    console.log(
      JSON.stringify(
        {
          status: "verified",
          fixture: fixtureProbe,
          resampledFixture: inspectPcmWav(fixtureNormalized.bytes),
          video,
          scenes: results,
          combined: {
            asset: combined,
            pcm: inspectPcmWav(joined.bytes),
            path: combinedPath,
          },
          malformedRejected,
          failureRejected,
        },
        null,
        2,
      ),
    );
  } finally {
    process.removeListener("SIGINT", cancel);
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Media smoke failed.");
  process.exitCode = 1;
});
