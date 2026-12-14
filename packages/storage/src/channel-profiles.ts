import type { Pool, PoolClient } from "pg";
import {
  ChannelProfileRefV1Schema,
  ChannelProfileV1Schema,
  ChannelVideoRequestV1Schema,
  IdSchema,
  ListRequestSchema,
  resolveChannelVideoV1,
  type ChannelProfileV1,
} from "@framepilot/schemas";
import {
  appendPresetVersion,
  presetColumns,
  versionNumber,
  type PresetRow,
} from "./brand-presets.ts";
import { artifactHash, checkedCacheKey } from "./cache.ts";

export type StoredChannelProfile = {
  profile: ChannelProfileV1;
  sha256: string;
  createdAt: string;
};

export function decodeChannelProfileRow(row: PresetRow): StoredChannelProfile {
  const profile = ChannelProfileV1Schema.parse(row.preset);
  if (
    profile.theme.id !== row.preset_id ||
    profile.revision !== row.version ||
    artifactHash(profile) !== row.sha256
  )
    throw new Error("Stored channel profile identity or digest mismatch.");
  return {
    profile,
    sha256: row.sha256,
    createdAt: row.created_at.toISOString(),
  };
}

export async function readExactChannelProfile(
  db: Pool | PoolClient,
  referenceInput: unknown,
): Promise<StoredChannelProfile | undefined> {
  const reference = ChannelProfileRefV1Schema.parse(referenceInput);
  const result = await db.query<PresetRow>(
    `SELECT ${presetColumns} FROM brand_preset_versions
     WHERE preset_id=$1 AND version=$2 AND NOT (preset ? 'nativeWorkflow')`,
    [reference.presetId, reference.presetVersion],
  );
  return result.rows[0] ? decodeChannelProfileRow(result.rows[0]) : undefined;
}

// An exact revision binding is deliberately distinct from a legacy brand
// read. Never strip the channel policies to make an old consumer accept it.
export async function readChannelBinding(
  db: Pool | PoolClient,
  revisionId: string,
): Promise<StoredChannelProfile | undefined> {
  const result = await db.query<PresetRow>(
    `SELECT p.preset_id,p.version,p.preset,p.sha256,p.created_at
     FROM revision_brand_presets b JOIN brand_preset_versions p
     ON p.preset_id=b.preset_id AND p.version=b.version
     WHERE b.revision_id=$1 AND p.preset ? 'channel'`,
    [IdSchema.parse(revisionId)],
  );
  return result.rows[0] ? decodeChannelProfileRow(result.rows[0]) : undefined;
}

export async function prepareChannelVideo(
  db: Pool | PoolClient,
  requestInput: unknown,
  expectedSha256: string,
) {
  const request = ChannelVideoRequestV1Schema.parse(requestInput);
  const digest = checkedCacheKey(expectedSha256);
  const stored = await readExactChannelProfile(db, request.profile);
  if (!stored || stored.sha256 !== digest)
    throw new Error("Reviewed channel profile version or digest mismatch.");
  return {
    ...resolveChannelVideoV1(stored.profile, request),
    profileSha256: stored.sha256,
    profileCreatedAt: stored.createdAt,
  };
}

// Internal authoring repository over the existing immutable preset table.
// No channel record is projected into the legacy workflow automatically.
export class ChannelProfileRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: unknown): Promise<StoredChannelProfile> {
    return this.append(input, 0);
  }

  async append(
    input: unknown,
    expectedVersion: number,
  ): Promise<StoredChannelProfile> {
    return appendPresetVersion(
      this.pool,
      ChannelProfileV1Schema.parse(input),
      expectedVersion,
      decodeChannelProfileRow,
    );
  }

  async get(id: string, version: number) {
    return readExactChannelProfile(this.pool, {
      presetId: id,
      presetVersion: version,
    });
  }

  async latest(idInput: string): Promise<StoredChannelProfile | undefined> {
    const id = IdSchema.parse(idInput);
    const result = await this.pool.query<PresetRow>(
      `SELECT ${presetColumns} FROM brand_preset_versions
       WHERE preset_id=$1 AND NOT (preset ? 'nativeWorkflow') ORDER BY version DESC LIMIT 1`,
      [id],
    );
    return result.rows[0] ? decodeChannelProfileRow(result.rows[0]) : undefined;
  }

  async list(limit = 50, after?: string) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.pool.query<PresetRow>(
      `SELECT DISTINCT ON (preset_id COLLATE "C") ${presetColumns}
       FROM brand_preset_versions
       WHERE preset ? 'channel'
       AND ($1::text IS NULL OR preset_id COLLATE "C" > $1::text COLLATE "C")
       ORDER BY preset_id COLLATE "C",version DESC LIMIT $2`,
      [page.after ?? null, page.limit + 1],
    );
    const profiles = result.rows
      .slice(0, page.limit)
      .map(decodeChannelProfileRow);
    return {
      profiles,
      nextCursor:
        result.rows.length > page.limit
          ? profiles.at(-1)!.profile.theme.id
          : null,
    };
  }

  async versions(
    idInput: string,
    limit = 50,
    before?: number,
  ): Promise<StoredChannelProfile[]> {
    const id = IdSchema.parse(idInput);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error("Invalid channel profile page limit.");
    const result = await this.pool.query<PresetRow>(
      `SELECT ${presetColumns} FROM brand_preset_versions
       WHERE preset_id=$1 AND NOT (preset ? 'nativeWorkflow') AND ($2::integer IS NULL OR version<$2)
       ORDER BY version DESC LIMIT $3`,
      [id, before === undefined ? null : versionNumber(before), limit],
    );
    return result.rows.map(decodeChannelProfileRow);
  }

  // Read only: verify the caller's reviewed hash, then resolve exactly that
  // immutable version. A later append cannot change this preparation.
  // Never submit generation, create a draft or grant paid consent here.
  async prepareVideo(requestInput: unknown, expectedSha256: string) {
    return prepareChannelVideo(this.pool, requestInput, expectedSha256);
  }
}
