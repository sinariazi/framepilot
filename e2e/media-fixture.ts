import { createHash } from "node:crypto";
import type { Route } from "@playwright/test";
import {
  AssetSchema,
  FrozenManifestResponseSchema,
  VideoManifestSchema,
  type RevisionDetailResponse,
  type VideoManifest,
} from "../packages/schemas/src/index";

export function sha256(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

// Real PCM WAV bytes, but deliberately silent. These are not synthesized speech.
function silence(durationMs: number) {
  const sampleRate = 16000;
  const dataSize = Math.round((durationMs * sampleRate) / 1000) * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataSize, 40);
  return wav;
}

export function preparedFixture(
  state: RevisionDetailResponse,
  id: string,
  timestamp: string,
) {
  const board = state.revision.storyboard;
  if (state.revision.status !== "approved" || !board)
    throw Error("Approved storyboard required");
  const audio = new Map<string, Buffer>();
  const assets: unknown[] = [];
  let startFrame = 0;
  const scenes = board.scenes.map((scene, index) => {
    const durationInFrames = Math.ceil(
      scene.estimatedDurationSec * board.format.fps,
    );
    const durationMs = Math.floor((durationInFrames * 1000) / board.format.fps);
    const audioDurationMs = Math.max(1, durationMs - 500 + index);
    const audioAssetId = id + "-audio-" + index;
    const bytes = silence(audioDurationMs);
    audio.set(audioAssetId, bytes);
    assets.push(
      AssetSchema.parse({
        schemaVersion: 1,
        id: audioAssetId,
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: audioDurationMs,
        sha256: sha256(bytes),
        sizeBytes: bytes.length,
        createdAt: timestamp,
        provenance: { source: "built-in", provider: "silent-browser-fixture" },
      }),
    );
    const entry = {
      scene,
      startFrame,
      durationInFrames,
      audioAssetId,
      audioDurationMs,
      assetIds: [],
      captions: [
        {
          id: "cue-1",
          startMs: Math.min(1000, Math.floor(audioDurationMs / 4)),
          endMs: Math.min(5000, audioDurationMs),
          text: "Fixture caption " + (index + 1),
        },
      ],
      transition: { type: "cut" },
    };
    startFrame += durationInFrames;
    return entry;
  });
  const manifest = VideoManifestSchema.parse({
    schemaVersion: 1,
    id,
    projectId: state.revision.projectId,
    revisionId: state.revision.id,
    title: board.title,
    format: board.format,
    theme: state.theme,
    componentVersion: "0.1.0",
    seed: 1,
    durationInFrames: startFrame,
    assets,
    scenes,
  });
  return { manifest, audio };
}

export function frozenFixture(manifest: VideoManifest, timestamp: string) {
  // Fixture checksum identifies the serialized snapshot; the real storage
  // checksum and persistence are covered by the separate API acceptance gate.
  return FrozenManifestResponseSchema.parse({
    manifest,
    sha256: sha256(JSON.stringify(manifest)),
    createdAt: timestamp,
  });
}

// Chromium can request a byte range when loading a media element.
export async function serveFixtureAudio(route: Route, bytes: Buffer) {
  const range = route.request().headers()["range"];
  const headers: Record<string, string> = {
    "Accept-Ranges": "bytes",
    "Content-Type": "audio/wav",
    "Cache-Control": "no-store",
  };
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) {
      await route.fulfill({
        status: 416,
        headers: { ...headers, "Content-Range": "bytes */" + bytes.length },
      });
      return;
    }
    const start = match[1]
      ? Number(match[1])
      : Math.max(0, bytes.length - Number(match[2]));
    const end =
      match[1] && match[2]
        ? Math.min(Number(match[2]), bytes.length - 1)
        : bytes.length - 1;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      start > end ||
      start >= bytes.length
    ) {
      await route.fulfill({
        status: 416,
        headers: { ...headers, "Content-Range": "bytes */" + bytes.length },
      });
      return;
    }
    const body = bytes.subarray(start, end + 1);
    await route.fulfill({
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${bytes.length}`,
        "Content-Length": String(body.length),
      },
      body: route.request().method() === "HEAD" ? undefined : body,
    });
    return;
  }
  await route.fulfill({
    status: 200,
    headers: { ...headers, "Content-Length": String(bytes.length) },
    body: route.request().method() === "HEAD" ? undefined : bytes,
  });
}
