import type { Pool } from "pg";
import { isDeepStrictEqual } from "node:util";
import {
  BrandRenderPlanSchema,
  IdSchema,
  type BrandRenderPlan,
  type ProjectRevision,
} from "@framepilot/schemas";
import { readBrandBinding, type StoredBrandPreset } from "./brand-presets.ts";
import { artifactHash } from "./cache.ts";
import { transaction } from "./database.ts";
import { matchApprovedManifest } from "./lifecycle.ts";
import { repositories } from "./repositories.ts";

type FrozenBrandRow = {
  id: string;
  project_id: string;
  revision_id: string;
  preset_id: string;
  version: number;
  plan: unknown;
  sha256: string;
  created_at: Date;
};

function normalized(input: unknown): BrandRenderPlan {
  return BrandRenderPlanSchema.parse(
    JSON.parse(JSON.stringify(BrandRenderPlanSchema.parse(input))),
  );
}

export function matchApprovedBrandPlan(
  input: unknown,
  revision: ProjectRevision,
  binding: StoredBrandPreset,
): BrandRenderPlan {
  const plan = normalized(input);
  matchApprovedManifest(plan.content, revision);
  if (!isDeepStrictEqual(plan.preset, binding.preset))
    throw new Error("Brand plan differs from approved preset binding.");
  return plan;
}

export function decodeFrozenBrandPlan(row: FrozenBrandRow) {
  const plan = normalized(row.plan);
  if (
    plan.content.id !== row.id ||
    plan.content.projectId !== row.project_id ||
    plan.content.revisionId !== row.revision_id ||
    plan.preset.theme.id !== row.preset_id ||
    plan.preset.revision !== row.version ||
    artifactHash(plan) !== row.sha256
  )
    throw new Error("Frozen brand plan identity or digest mismatch.");
  return {
    plan,
    sha256: row.sha256,
    createdAt: row.created_at.toISOString(),
  };
}

// Separate immutable namespace. Never enqueue a legacy render job with a
// brand plan ID. Worker capability and byte verification are later gates.
export class FrozenBrandPlanRepository {
  constructor(private readonly pool: Pool) {}

  async freeze(input: unknown) {
    const candidate = normalized(input);
    return transaction(this.pool, async (client) => {
      const repo = repositories(client);
      const revision = await repo.revisions.get(candidate.content.revisionId);
      const binding = await readBrandBinding(
        client,
        candidate.content.revisionId,
      );
      if (!revision || !binding)
        throw new Error("Approved brand binding required.");
      const plan = matchApprovedBrandPlan(candidate, revision, binding);
      for (const asset of plan.content.assets) {
        const saved = await repo.assets.get(asset.id);
        if (!isDeepStrictEqual(saved, asset))
          throw new Error("Brand plan asset metadata missing or different.");
      }
      const result = await client.query<FrozenBrandRow>(
        `INSERT INTO frozen_brand_plans
         (id,project_id,revision_id,preset_id,version,plan,sha256)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT(id) DO NOTHING RETURNING *`,
        [
          plan.content.id,
          plan.content.projectId,
          plan.content.revisionId,
          plan.preset.theme.id,
          plan.preset.revision,
          JSON.stringify(plan),
          artifactHash(plan),
        ],
      );
      const row =
        result.rows[0] ??
        (
          await client.query<FrozenBrandRow>(
            "SELECT * FROM frozen_brand_plans WHERE id=$1",
            [plan.content.id],
          )
        ).rows[0];
      if (!row) throw new Error("Frozen brand plan missing.");
      const saved = decodeFrozenBrandPlan(row);
      if (!isDeepStrictEqual(saved.plan, plan))
        throw new Error("Brand plan ID already belongs to different content.");
      return saved;
    });
  }

  async get(id: string) {
    const result = await this.pool.query<FrozenBrandRow>(
      "SELECT * FROM frozen_brand_plans WHERE id=$1",
      [IdSchema.parse(id)],
    );
    return result.rows[0] ? decodeFrozenBrandPlan(result.rows[0]) : undefined;
  }
}
