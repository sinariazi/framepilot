import type { Pool, PoolClient } from "pg";
import { IdSchema } from "@framepilot/schemas";
import { transaction } from "./database.ts";
import { artifactHash } from "./cache.ts";
import { lockWorkloadDecision, nativeWorkloadReserved } from "./native-workload.ts";
import { ProjectLibraryConflict } from "./repositories.ts";
import { cleanPurgeExport, inspectPurgeExport, purgeRoot, type PurgeFile } from "./project-purge-files.ts";

type Bundle = { exportId: string; files: PurgeFile[] };
type Receipt = { project_id: string; title: string; data_root: string; files: Bundle[]; cleaned_at: Date | null };
const conflict = (message: string): never => { throw new ProjectLibraryConflict(message); };

async function lockIdle(client: PoolClient) {
  if ((await client.query("SELECT 1 FROM framepilot_migrations WHERE version=28")).rowCount !== 1)
    return conflict("Permanent deletion requires the qualified storage migration.");
  await lockWorkloadDecision(client);
  // Match the worker's existing render-attempt reconciler. Never race it.
  await client.query("SELECT pg_advisory_xact_lock(741056021)");
  if (await nativeWorkloadReserved(client) || (await client.query(
    "SELECT 1 FROM jobs WHERE status IN ('queued','running') LIMIT 1",
  )).rowCount) conflict("Finish or cancel all active jobs and native work before permanent deletion.");
}

// Brand/channel-bound and hosted/modular histories have additional immutable
// provenance and cost evidence. Fail closed rather than widening this slice.
async function verifyOrdinary(client: PoolClient, projectId: string) {
  const blocked = await client.query(`SELECT 1 WHERE
    EXISTS (SELECT 1 FROM revision_brand_presets b JOIN revisions r ON r.id=b.revision_id WHERE r.project_id=$1)
    OR EXISTS (SELECT 1 FROM modular_generation_records WHERE project_id=$1)
    OR EXISTS (SELECT 1 FROM modular_recovery_claims WHERE project_id=$1)
    OR EXISTS (SELECT 1 FROM jobs WHERE project_id=$1 AND (
      kind IN ('render-brand','prepare-brand-media') OR input->'generationSelection'->>'provider'='vercel-ai-gateway'
    ))`, [projectId]);
  if (blocked.rowCount) conflict("This video has protected brand, modular or hosted-generation history. Keep it in Trash pending a dedicated retention workflow.");
  const pending = await client.query(`SELECT 1 FROM render_attempts a JOIN jobs j ON j.id=a.job_id
    WHERE j.project_id=$1 AND a.cleaned_at IS NULL LIMIT 1`, [projectId]);
  if (pending.rowCount) conflict("Wait for the render worker to finish its registered staging cleanup, then retry.");
}

async function plan(client: PoolClient, dataDir: string, projectId: string) {
  const p = (await client.query<{ title: string; deletion: string }>(
    `SELECT p.title,t.deleted_at::text AS deletion FROM projects p JOIN project_trash t ON t.project_id=p.id
    WHERE p.id=$1 FOR UPDATE OF p,t`, [projectId],
  )).rows[0];
  if (!p) return conflict("Video is no longer in Trash. Refresh the library.");
  await verifyOrdinary(client, projectId);
  const dataRoot = await purgeRoot(dataDir);
  const exports = (await client.query<{ id: string; relative_path: string; metadata: {files?: Record<string, {sizeBytes: number; sha256: string}>} | null }>(
    `SELECT e.id,e.relative_path,a.metadata FROM exports e LEFT JOIN export_artifacts a ON a.export_id=e.id
    WHERE e.project_id=$1 ORDER BY e.id LIMIT 101`, [projectId],
  )).rows;
  if (exports.length > 100) return conflict("Too many exports for one bounded purge. Operator review required.");
  const bundles: Bundle[] = [];
  try {
    for (const entry of exports) {
      if (entry.relative_path !== `exports/${entry.id}/video.mp4`) throw new Error("Unverified export path.");
      const files = await inspectPurgeExport(dataRoot, entry.id);
      // A known receipt must agree with the bytes. Older exports lacking a
      // receipt are still bound by their registered path and measured digest.
      if (entry.metadata && files.some((file) => {
        const registered = entry.metadata?.files?.[file.name];
        return !registered || registered.sizeBytes !== file.sizeBytes || registered.sha256 !== file.sha256;
      })) throw new Error("Export fingerprint differs.");
      bundles.push({ exportId: entry.id, files });
    }
  } catch {
    return conflict("An export has unsafe paths, unknown files or inconsistent bytes. No deletion performed.");
  }
  const reclaimableBytes = bundles.flatMap((bundle) => bundle.files).reduce((sum, file) => sum + file.sizeBytes, 0);
  if (!Number.isSafeInteger(reclaimableBytes)) return conflict("Export size exceeds supported limits.");
  // Preserve candidate references before their project rows are erased. This
  // broad exact-JSON-string inventory is intentionally not an ownership proof
  // or permission to delete registered assets in a future cleanup.
  const retainedAssetIds = (await client.query<{ id: string }>(`WITH project_documents AS (
    SELECT to_jsonb(r)::text AS doc FROM revisions r WHERE project_id=$1
    UNION ALL SELECT to_jsonb(j)::text FROM jobs j WHERE project_id=$1
    UNION ALL SELECT to_jsonb(w)::text FROM workflow_runs w WHERE project_id=$1
    UNION ALL SELECT to_jsonb(m)::text FROM workflow_scene_media m JOIN revisions r ON r.id=m.revision_id WHERE r.project_id=$1
    UNION ALL SELECT to_jsonb(f)::text FROM frozen_manifests f WHERE project_id=$1
    UNION ALL SELECT to_jsonb(e)::text FROM exports e WHERE project_id=$1
    UNION ALL SELECT to_jsonb(c)::text FROM artifact_cache c WHERE project_id=$1
    UNION ALL SELECT to_jsonb(c)::text FROM voice_preview_cache c WHERE project_id=$1
    UNION ALL SELECT to_jsonb(v)::text FROM voice_previews v JOIN jobs j ON j.id=v.job_id WHERE j.project_id=$1
    UNION ALL SELECT to_jsonb(s)::text FROM scene_proposals s WHERE project_id=$1
  ) SELECT a.id FROM assets a WHERE EXISTS (SELECT 1 FROM project_documents d WHERE strpos(d.doc,to_jsonb(a.id)::text)>0) ORDER BY a.id`, [projectId])).rows.map((row) => row.id);
  const digest = artifactHash({ projectId, title: p.title, deletion: p.deletion, dataRoot, bundles, retainedAssetIds });
  return { dataRoot, bundles, retainedAssetIds, preview: { projectId, title: p.title, digest, exportCount: bundles.length, reclaimableBytes, retainedAssetCount: retainedAssetIds.length } };
}

async function planAll(client: PoolClient, dataDir: string) {
  // Freeze the exact Trash roster for both preview and confirmation. A newly
  // trashed or restored project changes the digest, never the consent scope.
  await client.query("LOCK TABLE project_trash IN SHARE ROW EXCLUSIVE MODE");
  const ids = (await client.query<{ project_id: string }>(
    "SELECT project_id FROM project_trash ORDER BY project_id LIMIT 51",
  )).rows;
  if (!ids.length || ids.length > 50) return conflict("Empty Trash supports 1–50 videos at once. Delete individual videos if the list is larger.");
  const plans: Awaited<ReturnType<typeof plan>>[] = [];
  for (const row of ids) plans.push(await plan(client, dataDir, row.project_id));
  const previews = plans.map((item) => item.preview);
  const reclaimableBytes = previews.reduce((sum, item) => sum + item.reclaimableBytes, 0);
  if (!Number.isSafeInteger(reclaimableBytes)) return conflict("Export size exceeds supported limits.");
  return { plans, preview: { digest: artifactHash(previews), projects: previews, reclaimableBytes } };
}

// The only mutable database records removed are the confirmed project's own
// rows. Foreign keys are deliberately left enabled; a new/unknown reference
// aborts the whole transaction. Shared assets and versioned presets stay put.
async function deleteProject(client: PoolClient, projectId: string) {
  const queries = [
    "DELETE FROM voice_previews WHERE job_id IN (SELECT id FROM jobs WHERE project_id=$1)",
    "DELETE FROM voice_preview_cache WHERE project_id=$1",
    "DELETE FROM scene_proposals WHERE project_id=$1",
    "DELETE FROM workflow_jobs WHERE revision_id IN (SELECT id FROM revisions WHERE project_id=$1)",
    "DELETE FROM workflow_scene_media WHERE revision_id IN (SELECT id FROM revisions WHERE project_id=$1)",
    "DELETE FROM artifact_cache WHERE project_id=$1",
    "DELETE FROM workflow_runs WHERE project_id=$1",
    "DELETE FROM export_artifacts WHERE export_id IN (SELECT id FROM exports WHERE project_id=$1)",
    "DELETE FROM exports WHERE project_id=$1",
    "DELETE FROM frozen_manifests WHERE project_id=$1",
    "DELETE FROM render_attempts WHERE job_id IN (SELECT id FROM jobs WHERE project_id=$1)",
    "DELETE FROM jobs WHERE project_id=$1",
    "DELETE FROM creator_native_project_themes WHERE project_id=$1",
    "DELETE FROM creator_channel_projects WHERE project_id=$1",
    "UPDATE projects SET current_draft_revision_id=NULL WHERE id=$1",
    "DELETE FROM revisions WHERE project_id=$1",
    "DELETE FROM project_trash WHERE project_id=$1",
    "DELETE FROM projects WHERE id=$1",
  ];
  for (const query of queries) {
    const result = await client.query(query, [projectId]);
    if (query === "DELETE FROM projects WHERE id=$1" && result.rowCount !== 1)
      return conflict("Project changed during deletion. No files removed.");
  }
}

async function commitPurge(client: PoolClient, item: Awaited<ReturnType<typeof plan>>) {
  await client.query(`INSERT INTO project_purge_receipts(project_id,purge_xid,title,data_root,files,retained_asset_ids)
    VALUES ($1,pg_current_xact_id()::text,$2,$3,$4,$5)`, [item.preview.projectId, item.preview.title, item.dataRoot, JSON.stringify(item.bundles), JSON.stringify(item.retainedAssetIds)]);
  await deleteProject(client, item.preview.projectId);
}

export class ProjectPurgeService {
  constructor(private readonly pool: Pool, private readonly dataDir: string) {}
  async previewAll() {
    return transaction(this.pool, async (client) => {
      await lockIdle(client);
      return (await planAll(client, this.dataDir)).preview;
    });
  }
  async purgeAll(digest: string) {
    const projectIds = await transaction(this.pool, async (client) => {
      await lockIdle(client);
      const fresh = await planAll(client, this.dataDir);
      if (fresh.preview.digest !== digest) return conflict("Trash contents or deletion plan changed. Review again before confirming.");
      for (const item of fresh.plans) await commitPurge(client, item);
      return fresh.plans.map((item) => item.preview.projectId);
    });
    const pendingIds: string[] = [];
    for (const id of projectIds) {
      try { if (!(await this.cleanup(id)).cleanupComplete) pendingIds.push(id); }
      catch { pendingIds.push(id); }
    }
    return { projectIds, pendingIds };
  }
  async preview(id: string) {
    const projectId = IdSchema.parse(id);
    return transaction(this.pool, async (client) => {
      await lockIdle(client);
      return (await plan(client, this.dataDir, projectId)).preview;
    });
  }
  async purge(id: string, digest: string) {
    const projectId = IdSchema.parse(id);
    await transaction(this.pool, async (client) => {
      await lockIdle(client);
      const fresh = await plan(client, this.dataDir, projectId);
      if (fresh.preview.digest !== digest) return conflict("Deletion plan changed. Review the new estimate before confirming.");
      await commitPurge(client, fresh);
    });
    // Never unlink before the database transaction has committed. If cleanup
    // fails or the process crashes, the receipt remains pending for retry.
    return this.cleanup(projectId);
  }
  async pending() {
    const result = await this.pool.query<Pick<Receipt, "project_id" | "title">>(
      "SELECT project_id,title FROM project_purge_receipts WHERE cleaned_at IS NULL ORDER BY created_at,project_id LIMIT 100",
    );
    return { pending: result.rows.map((row) => ({ projectId: row.project_id, title: row.title })) };
  }
  async cleanup(id: string) {
    const projectId = IdSchema.parse(id);
    let cleanupComplete = false;
    try {
      cleanupComplete = await transaction(this.pool, async (client) => {
        await lockIdle(client);
        const receipt = (await client.query<Receipt>(
          "SELECT * FROM project_purge_receipts WHERE project_id=$1 FOR UPDATE", [projectId],
        )).rows[0];
        if (!receipt) return conflict("No confirmed permanent deletion receipt exists.");
        if (receipt.cleaned_at) return true;
        if ((await purgeRoot(this.dataDir)) !== receipt.data_root || (await client.query(
          "SELECT 1 FROM projects WHERE id=$1", [projectId],
        )).rowCount) return conflict("Storage root or project identity changed. Cleanup requires review.");
        for (const bundle of receipt.files) {
          if ((await client.query("SELECT 1 FROM exports WHERE id=$1", [bundle.exportId])).rowCount)
            return conflict("An export identity is in use. Cleanup requires review.");
          await cleanPurgeExport(receipt.data_root, bundle.exportId, bundle.files);
        }
        await client.query("UPDATE project_purge_receipts SET cleaned_at=clock_timestamp() WHERE project_id=$1", [projectId]);
        return true;
      });
    } catch (error) {
      // Distinguish a known committed purge from a request for a nonexistent
      // receipt. All other failures remain safely retryable, without paths or
      // underlying exceptions being exposed to the UI.
      if (!(await this.pool.query("SELECT 1 FROM project_purge_receipts WHERE project_id=$1", [projectId])).rowCount) throw error;
    }
    return { projectId, cleanupComplete };
  }
}
