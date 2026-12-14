import type { Pool, PoolClient } from "pg";
import {
  CreatorChannelV1Schema,
  CreatorThemeReferenceV1Schema,
  IdSchema,
  ListRequestSchema,
  StoredCreatorChannelV1Schema,
  resolveCreatorChannelThemeV1,
  type CreatorChannelV1,
  type CreatorThemeReferenceV1,
} from "@framepilot/schemas";
import {
  decodeBrandPresetRow,
  presetColumns,
  versionNumber,
  type PresetRow,
} from "./brand-presets.ts";
import { decodeChannelProfileRow } from "./channel-profiles.ts";
import { decodeNativeThemeRow } from "./creator-native-themes.ts";
import { transaction } from "./database.ts";

type DB = Pool | PoolClient;
type ChannelRow = {
  id: string;
  name: string;
  default_preset_id: string;
  edit_version: number;
  themes: unknown;
};

const selectChannel = `SELECT c.id,c.name,c.default_preset_id,c.edit_version,
  (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'presetId',t.preset_id,'presetVersion',t.version,'sha256',t.sha256
  ) ORDER BY t.position),'[]'::jsonb)
   FROM creator_channel_themes t WHERE t.channel_id=c.id) AS themes
  FROM creator_channels c`;

function decode(row: ChannelRow) {
  return StoredCreatorChannelV1Schema.parse({
    channel: {
      schemaVersion: 1,
      id: row.id,
      name: row.name,
      defaultPresetId: row.default_preset_id,
      themes: row.themes,
    },
    editVersion: row.edit_version,
  });
}

async function readChannel(db: DB, id: string) {
  const result = await db.query<ChannelRow>(selectChannel + " WHERE c.id=$1", [
    IdSchema.parse(id),
  ]);
  return result.rows[0] ? decode(result.rows[0]) : undefined;
}

async function verifyTheme(db: DB, reference: CreatorThemeReferenceV1) {
  const result = await db.query<PresetRow>(
    `SELECT ${presetColumns} FROM brand_preset_versions WHERE preset_id=$1 AND version=$2`,
    [reference.presetId, reference.presetVersion],
  );
  const row = result.rows[0];
  if (!row || row.sha256 !== reference.sha256)
    throw new Error("Creator theme version or digest mismatch.");
  // All preset kinds are permitted as library references; do not strip a
  // profile to a legacy brand or interpret this as production compatibility.
  if (
    typeof row.preset === "object" &&
    row.preset !== null &&
    "channel" in row.preset
  )
    decodeChannelProfileRow(row);
  else if (
    typeof row.preset === "object" &&
    row.preset !== null &&
    "nativeWorkflow" in row.preset
  )
    decodeNativeThemeRow(row);
  else decodeBrandPresetRow(row);
}

async function writeThemes(client: PoolClient, channel: CreatorChannelV1) {
  for (const [index, reference] of channel.themes.entries()) {
    await verifyTheme(client, reference);
    await client.query(
      "INSERT INTO creator_channel_themes(channel_id,preset_id,version,sha256,position) VALUES ($1,$2,$3,$4,$5)",
      [
        channel.id,
        reference.presetId,
        reference.presetVersion,
        reference.sha256,
        index + 1,
      ],
    );
  }
}

export class CreatorChannelConflict extends Error {
  constructor() {
    super("Creator channel edit version conflict.");
    this.name = "CreatorChannelConflict";
  }
}

export class CreatorChannelRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: unknown) {
    const channel = CreatorChannelV1Schema.parse(input);
    return transaction(this.pool, async (client) => {
      const result = await client.query(
        "INSERT INTO creator_channels(id,name,default_preset_id) VALUES ($1,$2,$3) ON CONFLICT(id) DO NOTHING",
        [channel.id, channel.name, channel.defaultPresetId],
      );
      if (result.rowCount !== 1) throw new CreatorChannelConflict();
      await writeThemes(client, channel);
      return (await readChannel(client, channel.id))!;
    });
  }

  async replace(input: unknown, expectedEditVersion: number) {
    const channel = CreatorChannelV1Schema.parse(input);
    versionNumber(expectedEditVersion);
    return transaction(this.pool, async (client) => {
      const result = await client.query(
        "UPDATE creator_channels SET name=$2,default_preset_id=$3,edit_version=edit_version+1 WHERE id=$1 AND edit_version=$4 AND edit_version<2147483647",
        [
          channel.id,
          channel.name,
          channel.defaultPresetId,
          expectedEditVersion,
        ],
      );
      if (result.rowCount !== 1) throw new CreatorChannelConflict();
      await client.query(
        "DELETE FROM creator_channel_themes WHERE channel_id=$1",
        [channel.id],
      );
      await writeThemes(client, channel);
      return (await readChannel(client, channel.id))!;
    });
  }

  async get(id: string) {
    return readChannel(this.pool, id);
  }

  async list(limit = 50, after?: string) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.pool.query<ChannelRow>(
      selectChannel +
        ' WHERE ($1::text IS NULL OR c.id COLLATE "C" > $1::text COLLATE "C") ORDER BY c.id COLLATE "C" LIMIT $2',
      [page.after ?? null, page.limit + 1],
    );
    const channels = result.rows.slice(0, page.limit).map(decode);
    return {
      channels,
      nextCursor:
        result.rows.length > page.limit ? channels.at(-1)!.channel.id : null,
    };
  }
}

// Called inside the existing project creation transaction, before creating
// the draft. The header lock serializes selection with roster replacement.
// Standalone reuse never calls this function or inserts membership.
export async function lockCreatorChannelSelection(
  client: PoolClient,
  idInput: string,
  referenceInput: unknown,
) {
  const id = IdSchema.parse(idInput);
  const reference = CreatorThemeReferenceV1Schema.parse(referenceInput);
  const lock = await client.query(
    "SELECT id FROM creator_channels WHERE id=$1 FOR SHARE",
    [id],
  );
  if (lock.rowCount !== 1) throw new Error("Creator channel not found.");
  const stored = await readChannel(client, id);
  if (!stored) throw new Error("Creator channel not found.");
  const selected = resolveCreatorChannelThemeV1(stored.channel, reference);
  await verifyTheme(client, selected);
  return selected;
}
