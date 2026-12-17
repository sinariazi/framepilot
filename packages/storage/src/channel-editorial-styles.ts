import type { Pool, PoolClient } from "pg";
import {
  ChannelEditorialStyleV1Schema,
  StoredChannelEditorialStyleV1Schema,
  StoredCreatorChannelV1Schema,
  editorialStyleMatchesChannel,
  IdSchema,
} from "@framepilot/schemas";
import { artifactHash } from "./cache.ts";
import { transaction } from "./database.ts";
import { versionNumber } from "./brand-presets.ts";

type DB = Pool | PoolClient;
type StyleRow = {
  channel_id: string;
  version: number;
  style: unknown;
  sha256: string;
  created_at: Date;
};
const columns = "channel_id,version,style,sha256,created_at";

export function decodeEditorialStyleRow(row: StyleRow) {
  const style = ChannelEditorialStyleV1Schema.parse(row.style);
  if (style.channelId !== row.channel_id || style.version !== row.version ||
      artifactHash(style) !== row.sha256)
    throw Error("Stored editorial style identity or digest mismatch.");
  return StoredChannelEditorialStyleV1Schema.parse({
    style,
    sha256: row.sha256,
    createdAt: row.created_at.toISOString(),
  });
}

export async function readEditorialStyle(db: DB, id: string, version?: number) {
  const result = await db.query<StyleRow>(
    `SELECT ${columns} FROM creator_channel_editorial_styles
      WHERE channel_id=$1 AND ($2::integer IS NULL OR version=$2)
      ORDER BY version DESC LIMIT 1`,
    [IdSchema.parse(id), version === undefined ? null : versionNumber(version)],
  );
  return result.rows[0] ? decodeEditorialStyleRow(result.rows[0]) : undefined;
}

export class ChannelEditorialStyleRepository {
  constructor(private readonly pool: Pool) {}

  async get(id: string, version?: number) {
    return readEditorialStyle(this.pool, id, version);
  }

  async append(input: unknown, expectedVersion: number) {
    const style = ChannelEditorialStyleV1Schema.parse(input);
    versionNumber(expectedVersion, 0);
    if (style.version !== expectedVersion + 1) throw Error("Editorial style version conflict.");
    return transaction(this.pool, async (client) => {
      const row = (await client.query<{
        id: string; name: string; default_preset_id: string; edit_version: number;
      }>("SELECT id,name,default_preset_id,edit_version FROM creator_channels WHERE id=$1 FOR UPDATE",
        [style.channelId])).rows[0];
      if (!row) throw Error("Creator channel not found.");
      const themes = (await client.query(
        'SELECT preset_id AS "presetId",version AS "presetVersion",sha256 FROM creator_channel_themes WHERE channel_id=$1 ORDER BY position',
        [row.id])).rows;
      const channel = StoredCreatorChannelV1Schema.parse({
        channel: { schemaVersion: 1, id: row.id, name: row.name,
          defaultPresetId: row.default_preset_id, themes },
        editVersion: row.edit_version,
      });
      if (!editorialStyleMatchesChannel(style, channel))
        throw Error("Editorial style channel roster changed.");
      const head = await readEditorialStyle(client, row.id);
      if ((head?.style.version ?? 0) !== expectedVersion)
        throw Error("Editorial style version conflict.");
      const result = await client.query<StyleRow>(
        `INSERT INTO creator_channel_editorial_styles(channel_id,version,style,sha256)
          VALUES ($1,$2,$3,$4) RETURNING ${columns}`,
        [style.channelId, style.version, JSON.stringify(style), artifactHash(style)],
      );
      return decodeEditorialStyleRow(result.rows[0]!);
    });
  }
}
