import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  ChannelNarrationReceiptV1Schema,
  IdSchema,
  ProjectRevisionSchema,
  StoryboardSchema,
  validateVisualPlanningSourceV1,
  type ChannelProfileV1,
  type ProjectRevision,
} from "@framepilot/schemas";
import { artifactHash, checkedCacheKey } from "./cache.ts";
import { readChannelBinding } from "./channel-profiles.ts";
import { transaction } from "./database.ts";
import { repositories } from "./repositories.ts";

const jsonHash = (input: unknown) =>
  artifactHash(JSON.parse(JSON.stringify(input)));

type Scope = { projectId: string; revisionId: string };
type SceneScope = Scope & { sceneId: string };
type Snapshot = {
  revision: ProjectRevision;
  profile: ChannelProfileV1;
  profileSha256: string;
  revisionSha256: string;
  editVersion: number;
};
type Authenticate = (snapshot: Snapshot, sha256: string) => Promise<unknown>;
type BoardRow = {
  revision_id: string;
  project_id: string;
  edit_version: number;
  profile_sha256: string;
  revision_sha256: string;
  storyboard: unknown;
};
type NarrationRow = {
  revision_id: string;
  scene_id: string;
  receipt_sha256: string;
  audio_asset_id: string;
  receipt: unknown;
};

async function base(client: PoolClient, scope: Scope) {
  const result = await client.query<{ edit_version: number }>(
    `SELECT r.edit_version FROM revisions r JOIN projects p
     ON p.id=r.project_id AND p.current_draft_revision_id=r.id
     WHERE r.project_id=$1 AND r.id=$2 AND r.status='draft'
     AND r.storyboard IS NULL FOR SHARE OF r`,
    [IdSchema.parse(scope.projectId), IdSchema.parse(scope.revisionId)],
  );
  const version = result.rows[0]?.edit_version;
  const revision = await repositories(client).revisions.get(scope.revisionId);
  const binding = await readChannelBinding(client, scope.revisionId);
  if (!version || !revision || !binding || revision.storyboard)
    throw new Error("Exact pristine channel draft required.");
  return {
    revision,
    profile: binding.profile,
    profileSha256: binding.sha256,
    editVersion: version,
  };
}

// PostgreSQL readback uses UTC ISO timestamps with milliseconds, even
// when the instant falls on a whole second. Channel storyboard projections
// use the whole-second spelling consistently. Preserve nonzero milliseconds;
// never normalize narration, profile content or any other receipt field.
// Producers must issue receipts from this exact projected revision.
export function projectChannelStoryboardRevision(
  revision: ProjectRevision,
  storyboard: unknown,
): ProjectRevision {
  if (revision.status !== "draft" || revision.storyboard)
    throw new Error("Exact pristine channel draft required.");
  return ProjectRevisionSchema.parse({
    ...revision,
    createdAt: revision.createdAt.replace(/\.000Z$/, "Z"),
    storyboard: StoryboardSchema.parse(storyboard),
  });
}

function snapshot(
  selected: Awaited<ReturnType<typeof base>>,
  storyboard: unknown,
): Snapshot {
  const revision = projectChannelStoryboardRevision(
    selected.revision,
    storyboard,
  );
  return { ...selected, revision, revisionSha256: jsonHash(revision) };
}

async function boardRow(client: PoolClient, scope: Scope) {
  return (
    await client.query<BoardRow>(
      "SELECT * FROM channel_storyboards WHERE revision_id=$1 AND project_id=$2",
      [IdSchema.parse(scope.revisionId), IdSchema.parse(scope.projectId)],
    )
  ).rows[0];
}

function decodeBoard(
  row: BoardRow,
  selected: Awaited<ReturnType<typeof base>>,
) {
  const value = snapshot(selected, row.storyboard);
  if (
    row.project_id !== value.revision.projectId ||
    row.revision_id !== value.revision.id ||
    row.edit_version !== value.editVersion ||
    row.profile_sha256 !== value.profileSha256 ||
    row.revision_sha256 !== value.revisionSha256
  )
    throw new Error("Channel storyboard snapshot identity mismatch.");
  return value;
}

// A database row or a recomputed hash is never authentication. The Worker
// must authenticate the private journal and local WAV before this check.
export function validateChannelNarrationBinding(
  input: unknown,
  expectedSha256: string,
  selected: Snapshot,
  sceneId: string,
) {
  const receipt = ChannelNarrationReceiptV1Schema.parse(input);
  const { source } = validateVisualPlanningSourceV1(receipt.source);
  const { revision, profile } = selected;
  const scene = revision.storyboard?.scenes.find(
    (entry) => entry.id === IdSchema.parse(sceneId),
  );
  const asset = receipt.audioAsset;
  if (
    artifactHash(receipt) !== checkedCacheKey(expectedSha256) ||
    !scene?.narration.trim() ||
    receipt.projectId !== revision.projectId ||
    receipt.revisionSha256 !== selected.revisionSha256 ||
    receipt.profileSha256 !== selected.profileSha256 ||
    jsonHash(revision) !== selected.revisionSha256 ||
    jsonHash(profile) !== selected.profileSha256 ||
    receipt.reference.presetId !== profile.theme.id ||
    receipt.reference.presetVersion !== profile.revision ||
    receipt.language !== profile.channel.language ||
    jsonHash(receipt.settings) !== jsonHash(profile.channel.narration) ||
    jsonHash(receipt.format) !== jsonHash(revision.brief.format) ||
    receipt.narrationSha256 !==
      createHash("sha256").update(scene.narration).digest("hex") ||
    source.revisionId !== revision.id ||
    source.sceneId !== scene.id ||
    source.fps !== revision.brief.format.fps ||
    source.durationInFrames !==
      Math.ceil((source.audioDurationMs * source.fps) / 1000) ||
    asset.kind !== "audio" ||
    asset.mimeType !== "audio/wav" ||
    asset.provenance.source !== "generated" ||
    asset.provenance.provider !== "kokoro-onnx-v1.0" ||
    asset.id !== source.audioAssetId ||
    asset.sha256 !== source.audioSha256 ||
    asset.durationMs !== source.audioDurationMs
  )
    throw new Error("Narration receipt differs from channel storyboard.");
  return receipt;
}

async function narrationRow(client: PoolClient, scope: SceneScope) {
  return (
    await client.query<NarrationRow>(
      "SELECT * FROM channel_narration_bindings WHERE revision_id=$1 AND scene_id=$2",
      [IdSchema.parse(scope.revisionId), IdSchema.parse(scope.sceneId)],
    )
  ).rows[0];
}

// Internal draft authoring only. The caller supplies a trusted authenticator,
// never a client-supplied receipt or a public signing service.
export class ChannelNarrationBindingRepository {
  constructor(private readonly pool: Pool) {}

  async getStoryboard(scope: Scope) {
    return transaction(this.pool, async (client) => {
      const selected = await base(client, scope);
      const row = await boardRow(client, scope);
      return row ? decodeBoard(row, selected) : undefined;
    });
  }

  async freezeStoryboard(scope: Scope, storyboard: unknown) {
    return transaction(this.pool, async (client) => {
      const selected = await base(client, scope);
      const value = snapshot(selected, storyboard);
      await client.query(
        `INSERT INTO channel_storyboards
         (revision_id,project_id,edit_version,profile_sha256,revision_sha256,storyboard)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(revision_id) DO NOTHING`,
        [
          scope.revisionId,
          scope.projectId,
          value.editVersion,
          value.profileSha256,
          value.revisionSha256,
          JSON.stringify(value.revision.storyboard),
        ],
      );
      const row = await boardRow(client, scope);
      if (!row) throw new Error("Channel storyboard not found.");
      const saved = decodeBoard(row, selected);
      if (saved.revisionSha256 !== value.revisionSha256)
        throw new Error(
          "Channel storyboard already frozen with other content.",
        );
      return saved;
    });
  }

  async bind(scope: SceneScope, sha256: string, authenticate: Authenticate) {
    return transaction(this.pool, async (client) => {
      checkedCacheKey(sha256);
      const selected = await base(client, scope);
      const row = await boardRow(client, scope);
      if (!row) throw new Error("Frozen channel storyboard required.");
      const value = decodeBoard(row, selected);
      const receipt = validateChannelNarrationBinding(
        await authenticate(structuredClone(value), sha256),
        sha256,
        value,
        scope.sceneId,
      );
      const asset = receipt.audioAsset;
      await client.query(
        `INSERT INTO assets(id,sha256,kind,metadata,created_at)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING`,
        [
          asset.id,
          asset.sha256,
          asset.kind,
          JSON.stringify(asset),
          asset.createdAt,
        ],
      );
      const registered = await client.query<{ metadata: unknown }>(
        "SELECT metadata FROM assets WHERE id=$1 FOR SHARE",
        [asset.id],
      );
      if (
        !registered.rows[0] ||
        jsonHash(registered.rows[0].metadata) !== jsonHash(asset)
      )
        throw new Error("Channel narration asset identity conflict.");
      await client.query(
        `INSERT INTO channel_narration_bindings
         (revision_id,scene_id,receipt_sha256,audio_asset_id,receipt)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT(revision_id,scene_id) DO NOTHING`,
        [
          scope.revisionId,
          scope.sceneId,
          sha256,
          asset.id,
          JSON.stringify(receipt),
        ],
      );
      const saved = await narrationRow(client, scope);
      if (
        !saved ||
        saved.receipt_sha256 !== sha256 ||
        saved.audio_asset_id !== asset.id ||
        jsonHash(saved.receipt) !== sha256
      )
        throw new Error("Channel narration binding already has other content.");
      return { snapshot: value, receipt, sha256 };
    });
  }

  async get(
    scope: SceneScope,
    expectedSha256: string,
    authenticate: Authenticate,
  ) {
    return transaction(this.pool, async (client) => {
      checkedCacheKey(expectedSha256);
      const selected = await base(client, scope);
      const board = await boardRow(client, scope);
      if (!board) return undefined;
      const row = await narrationRow(client, scope);
      if (!row) return undefined;
      const value = decodeBoard(board, selected);
      if (
        row.revision_id !== scope.revisionId ||
        row.scene_id !== scope.sceneId ||
        row.receipt_sha256 !== expectedSha256 ||
        jsonHash(row.receipt) !== expectedSha256
      )
        throw new Error("Stored narration binding fingerprint mismatch.");
      const receipt = validateChannelNarrationBinding(
        await authenticate(structuredClone(value), expectedSha256),
        expectedSha256,
        value,
        scope.sceneId,
      );
      const registered = await client.query<{ metadata: unknown }>(
        "SELECT metadata FROM assets WHERE id=$1 FOR SHARE",
        [row.audio_asset_id],
      );
      if (
        row.audio_asset_id !== receipt.audioAsset.id ||
        !registered.rows[0] ||
        jsonHash(registered.rows[0].metadata) !== jsonHash(receipt.audioAsset)
      )
        throw new Error("Stored narration asset identity changed.");
      return { snapshot: value, receipt, sha256: expectedSha256 };
    });
  }
}
