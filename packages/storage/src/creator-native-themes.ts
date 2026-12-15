import type { Pool, PoolClient } from "pg";
import {
  NativeThemeV1Schema,
  StoredNativeThemeV1Schema,
  CreatorThemeReferenceV1Schema,
  ListRequestSchema,
  IdSchema,
  type StoredNativeThemeV1,
  nativeBrandPresentationFromPreset,
  type Theme,
} from "@framepilot/schemas";
import {
  appendPresetVersion,
  BrandPresetConflict,
  decodeBrandPresetRow,
  presetColumns,
  versionNumber,
  type PresetRow,
} from "./brand-presets.ts";
import { artifactHash } from "./cache.ts";

type DB = Pool | PoolClient;

// Brand rows are immutable. Resolve the exact historical source, not its head.
export async function assertNativeBrandPresentation(db: DB, theme: Theme) {
  const presentation = theme.brandPresentation;
  if (!presentation) return;
  const { source } = presentation;
  const result = await db.query<PresetRow>(
    `SELECT ${presetColumns} FROM brand_preset_versions WHERE preset_id=$1 AND version=$2 AND NOT (preset ? 'channel') AND NOT (preset ? 'nativeWorkflow')`,
    [source.presetId, source.presetVersion],
  );
  const row = result.rows[0];
  if (!row) throw new BrandPresetConflict();
  const stored = decodeBrandPresetRow(row);
  if (
    stored.sha256 !== source.sha256 ||
    artifactHash(
      nativeBrandPresentationFromPreset(stored.preset, stored.sha256),
    ) !== artifactHash(presentation)
  )
    throw new BrandPresetConflict();
}

export function decodeNativeThemeRow(row: PresetRow): StoredNativeThemeV1 {
  const preset = NativeThemeV1Schema.parse(row.preset);
  if (
    preset.theme.id !== row.preset_id ||
    preset.revision !== row.version ||
    artifactHash(preset) !== row.sha256
  )
    throw Error("Stored native theme identity or digest mismatch.");
  return StoredNativeThemeV1Schema.parse({
    preset,
    sha256: row.sha256,
    createdAt: row.created_at.toISOString(),
  });
}
export async function readExactNativeTheme(db: DB, referenceInput: unknown) {
  const reference = CreatorThemeReferenceV1Schema.parse(referenceInput);
  const result = await db.query<PresetRow>(
    `SELECT ${presetColumns} FROM brand_preset_versions WHERE preset_id=$1 AND version=$2 AND preset ? 'nativeWorkflow'`,
    [reference.presetId, reference.presetVersion],
  );
  const stored = result.rows[0]
    ? decodeNativeThemeRow(result.rows[0])
    : undefined;
  if (stored) await assertNativeBrandPresentation(db, stored.preset.theme);
  return stored;
}
export async function readNativeProjectTheme(db: DB, projectId: string) {
  const result = await db.query<PresetRow & { binding_digest: string }>(
    `SELECT p.preset_id,p.version,p.preset,p.sha256,p.created_at,b.sha256 AS binding_digest
      FROM creator_native_project_themes b JOIN brand_preset_versions p
      ON p.preset_id=b.preset_id AND p.version=b.version WHERE b.project_id=$1`,
    [IdSchema.parse(projectId)],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  if (row.binding_digest !== row.sha256)
    throw Error("Native project binding digest mismatch.");
  return decodeNativeThemeRow(row);
}
export class NativeThemeRepository {
  constructor(private readonly pool: Pool) {}
  async create(input: unknown) {
    return this.append(input, 0);
  }
  async append(input: unknown, expectedVersion: number) {
    const preset = NativeThemeV1Schema.parse(input);
    await assertNativeBrandPresentation(this.pool, preset.theme);
    return appendPresetVersion(
      this.pool,
      preset,
      expectedVersion,
      decodeNativeThemeRow,
    );
  }
  async get(id: string, version: number) {
    const result = await this.pool.query<PresetRow>(
      `SELECT ${presetColumns} FROM brand_preset_versions WHERE preset_id=$1 AND version=$2 AND preset ? 'nativeWorkflow'`,
      [IdSchema.parse(id), versionNumber(version)],
    );
    return result.rows[0] ? decodeNativeThemeRow(result.rows[0]) : undefined;
  }
  async list(limit = 50, after?: string) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.pool.query<PresetRow>(
      `SELECT DISTINCT ON (preset_id COLLATE "C") ${presetColumns}
       FROM brand_preset_versions WHERE preset ? 'nativeWorkflow'
       AND ($1::text IS NULL OR preset_id COLLATE "C" > $1::text COLLATE "C")
       ORDER BY preset_id COLLATE "C",version DESC LIMIT $2`,
      [page.after ?? null, page.limit + 1],
    );
    const presets = result.rows.slice(0, page.limit).map(decodeNativeThemeRow);
    return {
      presets,
      nextCursor:
        result.rows.length > page.limit
          ? presets.at(-1)!.preset.theme.id
          : null,
    };
  }
}
