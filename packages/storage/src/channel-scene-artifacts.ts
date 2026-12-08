import type { Pool, PoolClient } from "pg";
import {
  AssetSchema,
  ChannelScenePlanInputV1Schema,
  compileChannelSceneArtifactV1,
  IdSchema,
  type ChannelSceneArtifactV1,
} from "@framepilot/schemas";
import { artifactHash } from "./cache.ts";
import { readChannelBinding } from "./channel-profiles.ts";
import { transaction } from "./database.ts";
import { repositories } from "./repositories.ts";

export type ChannelSceneRow = {
  id: string;
  project_id: string;
  revision_id: string;
  scene_id: string;
  preset_id: string;
  version: number;
  audio_asset_id: string;
  artifact: unknown;
  sha256: string;
  created_at: Date;
};

function normalize(input: unknown): ChannelSceneArtifactV1 {
  const { artifact } = compileChannelSceneArtifactV1(input);
  const normalized = compileChannelSceneArtifactV1(
    JSON.parse(JSON.stringify(artifact)),
  ).artifact;
  if (
    artifactHash(normalized.profileSnapshot) !== normalized.profileSha256 ||
    artifactHash(normalized.source.captions) !== normalized.captionSha256
  )
    throw new Error("Scene profile or caption fingerprint mismatch.");
  return normalized;
}

export function decodeChannelSceneRow(row: ChannelSceneRow) {
  const artifact = normalize(row.artifact);
  if (
    artifact.id !== row.id ||
    artifact.projectId !== row.project_id ||
    artifact.source.revisionId !== row.revision_id ||
    artifact.source.sceneId !== row.scene_id ||
    artifact.reference.presetId !== row.preset_id ||
    artifact.reference.presetVersion !== row.version ||
    artifact.source.audioAssetId !== row.audio_asset_id ||
    artifactHash(artifact) !== row.sha256
  )
    throw new Error(
      "Stored channel scene artifact identity or digest mismatch.",
    );
  return {
    artifact,
    sha256: row.sha256,
    createdAt: row.created_at.toISOString(),
  };
}

async function resolveArtifact(client: PoolClient, input: unknown) {
  const candidate = ChannelScenePlanInputV1Schema.parse(input);
  if (candidate.origin === "replayed-qualification")
    throw new Error(
      "Historical preview replay is not a persisted channel scene.",
    );
  const revision = await repositories(client).revisions.get(
    candidate.source.revisionId,
  );
  const binding = await readChannelBinding(client, candidate.source.revisionId);
  if (
    !revision ||
    revision.status !== "draft" ||
    revision.projectId !== candidate.projectId ||
    !binding ||
    binding.sha256 !== candidate.profileSha256
  )
    throw new Error("Exact channel draft binding required.");
  const result = await client.query<{ metadata: unknown }>(
    "SELECT metadata FROM assets WHERE id=$1 AND kind='audio' FOR SHARE",
    [candidate.source.audioAssetId],
  );
  if (!result.rows[0]) throw new Error("Registered scene audio required.");
  return normalize({
    ...candidate,
    profileSnapshot: binding.profile,
    audioAsset: AssetSchema.parse(result.rows[0].metadata),
    format: revision.brief.format,
    captionSha256: artifactHash(candidate.source.captions),
  });
}

async function readRow(client: PoolClient, id: string, revisionId: string) {
  const result = await client.query<ChannelSceneRow>(
    "SELECT * FROM channel_scene_artifacts WHERE id=$1 AND revision_id=$2",
    [IdSchema.parse(id), IdSchema.parse(revisionId)],
  );
  return result.rows[0];
}

// Internal persistence only. An artifact cannot be submitted as a legacy
// job or interpreted as an approved storyboard or render manifest.
export class ChannelSceneArtifactRepository {
  constructor(private readonly pool: Pool) {}

  async freeze(input: unknown) {
    return transaction(this.pool, async (client) => {
      const artifact = await resolveArtifact(client, input);
      const digest = artifactHash(artifact);
      const inserted = await client.query<ChannelSceneRow>(
        `INSERT INTO channel_scene_artifacts
         (id,project_id,revision_id,scene_id,preset_id,version,audio_asset_id,artifact,sha256)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT(id) DO NOTHING RETURNING *`,
        [
          artifact.id,
          artifact.projectId,
          artifact.source.revisionId,
          artifact.source.sceneId,
          artifact.reference.presetId,
          artifact.reference.presetVersion,
          artifact.source.audioAssetId,
          JSON.stringify(artifact),
          digest,
        ],
      );
      const row =
        inserted.rows[0] ??
        (await readRow(client, artifact.id, artifact.source.revisionId));
      if (!row)
        throw new Error("Scene artifact ID belongs to another revision.");
      const saved = decodeChannelSceneRow(row);
      if (saved.sha256 !== digest)
        throw new Error(
          "Scene artifact ID already belongs to different content.",
        );
      return saved;
    });
  }

  async get(id: string, revisionId: string) {
    return transaction(this.pool, async (client) => {
      const row = await readRow(client, id, revisionId);
      if (!row) return undefined;
      const saved = decodeChannelSceneRow(row);
      const { profileSnapshot, audioAsset, format, captionSha256, ...input } =
        saved.artifact;
      const current = await resolveArtifact(client, input);
      if (
        artifactHash(current.profileSnapshot) !==
          artifactHash(profileSnapshot) ||
        artifactHash(current.audioAsset) !== artifactHash(audioAsset) ||
        artifactHash(current.format) !== artifactHash(format) ||
        current.captionSha256 !== captionSha256 ||
        artifactHash(current) !== saved.sha256
      )
        throw new Error("Stored scene artifact binding or metadata changed.");
      return saved;
    });
  }
}
