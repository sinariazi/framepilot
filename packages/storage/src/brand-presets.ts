import type { Pool, PoolClient } from "pg";
import {
  BrandPresetSchema,
  ListRequestSchema,
  IdSchema,
  type BrandPreset,
} from "@framepilot/schemas";
import { artifactHash } from "./cache.ts";
import { transaction } from "./database.ts";

export type PresetRow = {
  preset_id: string;
  version: number;
  preset: unknown;
  sha256: string;
  created_at: Date;
};

export type StoredBrandPreset = {
  preset: BrandPreset;
  sha256: string;
  createdAt: string;
};

export const presetColumns = "preset_id,version,preset,sha256,created_at";

export function versionNumber(value: number, minimum = 1): number {
  if (!Number.isInteger(value) || value < minimum || value > 2147483647)
    throw new Error("Invalid brand preset version.");
  return value;
}

export function decodeBrandPresetRow(row: PresetRow): StoredBrandPreset {
  const preset = BrandPresetSchema.parse(row.preset);
  if (
    preset.theme.id !== row.preset_id ||
    preset.revision !== row.version ||
    artifactHash(preset) !== row.sha256
  )
    throw new Error("Stored brand preset identity or digest mismatch.");
  return {
    preset,
    sha256: row.sha256,
    createdAt: row.created_at.toISOString(),
  };
}

export class BrandPresetConflict extends Error {
  constructor() {
    super("Brand preset version conflict.");
    this.name = "BrandPresetConflict";
  }
}

// One namespace, transaction and advisory lock for both authoring profiles
// and legacy presets. Validate the existing head with the same decoder to
// forbid changing the record kind midway through a version history.
export async function appendPresetVersion<
  T extends { theme: { id: string }; revision: number },
  R,
>(
  pool: Pool,
  preset: T,
  expectedVersion: number,
  decode: (row: PresetRow) => R,
): Promise<R> {
  versionNumber(expectedVersion, 0);
  if (preset.revision !== expectedVersion + 1) throw new BrandPresetConflict();
  return transaction(pool, async (client) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(741056038, hashtext($1))",
      [preset.theme.id],
    );
    const current = await client.query<PresetRow>(
      `SELECT ${presetColumns} FROM brand_preset_versions
       WHERE preset_id=$1 ORDER BY version DESC LIMIT 1`,
      [preset.theme.id],
    );
    const head = current.rows[0];
    if ((head?.version ?? 0) !== expectedVersion)
      throw new BrandPresetConflict();
    if (head) {
      // Reject a cross-kind append before invoking a decoder intended for
      // another immutable record family.
      const kind = (value: unknown) =>
        typeof value === "object" && value !== null
          ? "channel" in value
            ? "channel"
            : "nativeWorkflow" in value
              ? "native"
              : "brand"
          : "invalid";
      if (kind(head.preset) !== kind(preset)) throw new BrandPresetConflict();
      decode(head);
    }
    const result = await client.query<PresetRow>(
      `INSERT INTO brand_preset_versions(preset_id,version,preset,sha256)
       VALUES ($1,$2,$3,$4) RETURNING ${presetColumns}`,
      [
        preset.theme.id,
        preset.revision,
        JSON.stringify(preset),
        artifactHash(preset),
      ],
    );
    return decode(result.rows[0]!);
  });
}

// Append-only version history. The caller must explicitly supply the version
// it reviewed. Never resolve a historical selection through latest().
export class BrandPresetRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: unknown): Promise<StoredBrandPreset> {
    return this.append(input, 0);
  }

  async append(
    input: unknown,
    expectedVersion: number,
  ): Promise<StoredBrandPreset> {
    const preset = BrandPresetSchema.parse(input);
    return appendPresetVersion(
      this.pool,
      preset,
      expectedVersion,
      decodeBrandPresetRow,
    );
  }

  async get(
    idInput: string,
    version: number,
  ): Promise<StoredBrandPreset | undefined> {
    return readExactBrandPreset(this.pool, idInput, version);
  }

  async latest(idInput: string): Promise<StoredBrandPreset | undefined> {
    const id = IdSchema.parse(idInput);
    const result = await this.pool.query<PresetRow>(
      `SELECT ${presetColumns} FROM brand_preset_versions WHERE preset_id=$1 AND NOT (preset ? 'nativeWorkflow') ORDER BY version DESC LIMIT 1`,
      [id],
    );
    return result.rows[0] ? decodeBrandPresetRow(result.rows[0]) : undefined;
  }

  async list(limit = 50, after?: string) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.pool.query<PresetRow>(
      `SELECT DISTINCT ON (preset_id COLLATE "C") ${presetColumns}
       FROM brand_preset_versions
       WHERE NOT (preset ? 'channel') AND NOT (preset ? 'nativeWorkflow')
       AND ($1::text IS NULL OR preset_id COLLATE "C" > $1::text COLLATE "C")
       ORDER BY preset_id COLLATE "C",version DESC LIMIT $2`,
      [page.after ?? null, page.limit + 1],
    );
    const presets = result.rows.slice(0, page.limit).map(decodeBrandPresetRow);
    return {
      presets,
      nextCursor:
        result.rows.length > page.limit
          ? presets.at(-1)!.preset.theme.id
          : null,
    };
  }

  async versions(
    idInput: string,
    limit = 50,
    before?: number,
  ): Promise<StoredBrandPreset[]> {
    const id = IdSchema.parse(idInput);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error("Invalid brand preset page limit.");
    const result = await this.pool.query<PresetRow>(
      `SELECT ${presetColumns} FROM brand_preset_versions
       WHERE preset_id=$1 AND NOT (preset ? 'nativeWorkflow') AND ($2::integer IS NULL OR version<$2)
       ORDER BY version DESC LIMIT $3`,
      [id, before === undefined ? null : versionNumber(before), limit],
    );
    return result.rows.map(decodeBrandPresetRow);
  }
}

export async function readBrandBinding(
  db: Pool | PoolClient,
  revisionId: string,
): Promise<StoredBrandPreset | undefined> {
  const result = await db.query<PresetRow>(
    `SELECT p.preset_id,p.version,p.preset,p.sha256,p.created_at
     FROM revision_brand_presets b JOIN brand_preset_versions p
     ON p.preset_id=b.preset_id AND p.version=b.version
     WHERE b.revision_id=$1`,
    [IdSchema.parse(revisionId)],
  );
  return result.rows[0] ? decodeBrandPresetRow(result.rows[0]) : undefined;
}

export async function readExactBrandPreset(
  db: Pool | PoolClient,
  idInput: string,
  version: number,
): Promise<StoredBrandPreset | undefined> {
  const result = await db.query<PresetRow>(
    `SELECT ${presetColumns} FROM brand_preset_versions WHERE preset_id=$1 AND version=$2 AND NOT (preset ? 'nativeWorkflow')`,
    [IdSchema.parse(idInput), versionNumber(version)],
  );
  return result.rows[0] ? decodeBrandPresetRow(result.rows[0]) : undefined;
}
