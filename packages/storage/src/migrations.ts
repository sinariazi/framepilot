import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Pool } from "pg";
import { transaction } from "./database.ts";

const migrations = [
  {
    version: 1,
    file: new URL("../migrations/001_initial.sql", import.meta.url),
  },
  {
    version: 2,
    file: new URL("../migrations/002_revision_lifecycle.sql", import.meta.url),
  },
  {
    version: 3,
    file: new URL("../migrations/003_durable_queue.sql", import.meta.url),
  },
  {
    version: 4,
    file: new URL("../migrations/004_workflow.sql", import.meta.url),
  },
  {
    version: 5,
    file: new URL("../migrations/005_artifact_cache.sql", import.meta.url),
  },
  {
    version: 6,
    file: new URL("../migrations/006_job_cancellation.sql", import.meta.url),
  },
  {
    version: 7,
    file: new URL("../migrations/007_render_attempts.sql", import.meta.url),
  },
  {
    version: 8,
    file: new URL("../migrations/008_scene_proposals.sql", import.meta.url),
  },
  {
    version: 9,
    file: new URL("../migrations/009_voice_previews.sql", import.meta.url),
  },
  {
    version: 10,
    file: new URL("../migrations/010_voice_preview_cache.sql", import.meta.url),
  },
  {
    version: 11,
    file: new URL("../migrations/011_media_regeneration.sql", import.meta.url),
  },
  {
    version: 12,
    file: new URL(
      "../migrations/012_native_workload_reservation.sql",
      import.meta.url,
    ),
  },
  {
    version: 13,
    file: new URL(
      "../migrations/013_brand_preset_versions.sql",
      import.meta.url,
    ),
  },
  {
    version: 14,
    file: new URL(
      "../migrations/014_revision_brand_presets.sql",
      import.meta.url,
    ),
  },
  {
    version: 15,
    file: new URL("../migrations/015_frozen_brand_plans.sql", import.meta.url),
  },
  {
    version: 16,
    file: new URL("../migrations/016_brand_render_queue.sql", import.meta.url),
  },
  {
    version: 17,
    file: new URL("../migrations/017_brand_media_results.sql", import.meta.url),
  },
  {
    version: 18,
    file: new URL(
      "../migrations/018_modular_generation_records.sql",
      import.meta.url,
    ),
  },
  {
    version: 19,
    file: new URL(
      "../migrations/019_modular_recovery_claims.sql",
      import.meta.url,
    ),
  },
  {
    version: 20,
    file: new URL(
      "../migrations/020_channel_draft_bindings.sql",
      import.meta.url,
    ),
  },
  {
    version: 21,
    file: new URL(
      "../migrations/021_channel_scene_artifacts.sql",
      import.meta.url,
    ),
  },
  {
    version: 22,
    file: new URL(
      "../migrations/022_channel_narration_bindings.sql",
      import.meta.url,
    ),
  },
  {
    version: 23,
    file: new URL(
      "../migrations/023_modular_recovery_budget_range.sql",
      import.meta.url,
    ),
  },
  {
    version: 24,
    file: new URL("../migrations/024_creator_channels.sql", import.meta.url),
  },
  {
    version: 25,
    file: new URL(
      "../migrations/025_creator_native_themes.sql",
      import.meta.url,
    ),
  },
  {
    version: 26,
    file: new URL(
      "../migrations/026_channel_editorial_styles.sql",
      import.meta.url,
    ),
  },
  {
    version: 27,
    file: new URL("../migrations/027_project_trash.sql", import.meta.url),
  },
  {
    version: 28,
    file: new URL("../migrations/028_project_purge.sql", import.meta.url),
  },
  {
    version: 29,
    file: new URL(
      "../migrations/029_qwen_job_diagnostics.sql",
      import.meta.url,
    ),
  },
];
export async function migrate(pool: Pool): Promise<number[]> {
  const files = await Promise.all(
    migrations.map(async (entry) => {
      const sql = await readFile(entry.file, "utf8");
      return {
        ...entry,
        sql,
        hash: createHash("sha256").update(sql).digest("hex"),
      };
    }),
  );
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(741056016)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS framepilot_migrations (version integer PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const existing = await client.query<{ version: number; sha256: string }>(
      "SELECT version,sha256 FROM framepilot_migrations ORDER BY version",
    );
    for (const row of existing.rows) {
      if (
        files.find((file) => file.version === row.version)?.hash !== row.sha256
      )
        throw new Error("Unknown or changed database migration.");
    }
    const applied: number[] = [];
    for (const file of files) {
      if (existing.rows.some((row) => row.version === file.version)) continue;
      await client.query(file.sql);
      await client.query(
        "INSERT INTO framepilot_migrations(version,sha256) VALUES ($1,$2)",
        [file.version, file.hash],
      );
      applied.push(file.version);
    }
    return applied;
  });
}
