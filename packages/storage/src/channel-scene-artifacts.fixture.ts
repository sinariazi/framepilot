import {
  ChannelProfileV1Schema,
  ChannelSceneArtifactV1Schema,
} from "@framepilot/schemas";
import profileInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import { artifactHash } from "./cache.ts";

export function channelSceneFixture() {
  const profile = ChannelProfileV1Schema.parse(profileInput);
  const captions = [
    { id: "cue-a", startMs: 0, endMs: 1000, text: "A packet is lost." },
    { id: "cue-b", startMs: 1000, endMs: 2000, text: "Wait, then retry." },
  ];
  const artifact = ChannelSceneArtifactV1Schema.parse({
    version: 1,
    id: "scene-artifact-1",
    projectId: "project-fixture",
    reference: { presetId: profile.theme.id, presetVersion: profile.revision },
    profileSha256: artifactHash(profile),
    profileSnapshot: profile,
    source: {
      version: 1,
      revisionId: "revision-fixture",
      sceneId: "scene-fixture",
      audioAssetId: "audio-fixture",
      audioSha256: "a".repeat(64),
      audioDurationMs: 2000,
      captions,
      fps: 30,
      durationInFrames: 60,
    },
    narrationSettings: profile.channel.narration,
    format: { width: 1920, height: 1080, fps: 30 },
    captionSha256: artifactHash(captions),
    audioAsset: {
      schemaVersion: 1,
      id: "audio-fixture",
      sha256: "a".repeat(64),
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 2000,
      sizeBytes: 96044,
      createdAt: "2026-12-08T10:00:00Z",
      provenance: { source: "built-in" },
    },
    plan: {
      version: 2,
      title: "Visual explanation",
      objects: [
        { kind: "browser", label: "Browser" },
        { kind: "server", label: "Server" },
        { kind: "clock", label: "Time" },
      ],
      beats: [
        [{ object: 0, action: "lose", target: 1 }],
        [
          { object: 2, action: "wait", target: null },
          { object: 0, action: "send", target: 1 },
        ],
      ],
    },
    origin: "qualification-fixture",
    director: {
      promptVersion: "illustrated-channel-director-1.0.0",
      model: "qwen3:4b",
      attempts: 3,
      decisions: [
        {
          captionId: "cue-a",
          model: "qwen3:4b",
          choices: ["browser:lose:server"],
          attempt: 2,
          metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
        },
        {
          captionId: "cue-b",
          model: "qwen3:4b",
          choices: ["clock:wait", "browser:send:server"],
          attempt: 1,
          metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
        },
      ],
    },
  });
  const { profileSnapshot, audioAsset, format, captionSha256, ...input } =
    artifact;
  return {
    artifact,
    input,
    profileSnapshot,
    audioAsset,
    format,
    captionSha256,
  };
}
