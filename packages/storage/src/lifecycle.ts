import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { isDeepStrictEqual } from "node:util";
import {
  AssetSchema,
  CreativeBriefSchema,
  IdSchema,
  ProjectRevisionSchema,
  StoryboardSchema,
  VideoManifestSchema,
  type CreativeBrief,
  type Storyboard,
  type ProjectRevision,
  type VideoManifest,
} from "@framepilot/schemas";
import { transaction } from "./database.ts";
import { readBrandBinding } from "./brand-presets.ts";
import { manifestHash, repositories } from "./repositories.ts";

type DB = Pool | PoolClient;
export interface GenerationProvenance {
  model?: string;
  promptVersion?: string;
}
export interface RevisionState {
  revision: ProjectRevision;
  editVersion: number;
  provenance: GenerationProvenance;
}
type StateRow = {
  edit_version: number;
  model: string | null;
  prompt_version: string | null;
};
type FrozenRow = { manifest: unknown; sha256: string; created_at: Date };

function version(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error("Invalid draft version.");
  return value;
}
export function validateProvenance(
  input: GenerationProvenance = {},
): GenerationProvenance {
  for (const [key, max] of [
    ["model", 200],
    ["promptVersion", 80],
  ] as const) {
    const value = input[key];
    if (
      value !== undefined &&
      (typeof value !== "string" || !value.trim() || value.length > max)
    )
      throw new Error("Invalid generation provenance.");
  }
  return { model: input.model, promptVersion: input.promptVersion };
}
export function matchApprovedManifest(
  input: VideoManifest,
  revision: ProjectRevision,
): VideoManifest {
  const approved = ProjectRevisionSchema.parse(revision);
  const manifest = VideoManifestSchema.parse(input);
  const storyboard = approved.storyboard;
  if (
    approved.status !== "approved" ||
    !storyboard ||
    manifest.projectId !== approved.projectId ||
    manifest.revisionId !== approved.id ||
    manifest.title !== storyboard.title ||
    manifest.theme.id !== storyboard.themeId ||
    !isDeepStrictEqual(manifest.format, storyboard.format) ||
    !isDeepStrictEqual(
      manifest.scenes.map((entry) => entry.scene),
      storyboard.scenes,
    )
  )
    throw new Error("Manifest differs from approved storyboard.");
  return manifest;
}
async function state(db: DB, id: string): Promise<RevisionState> {
  const revisionId = IdSchema.parse(id);
  // Single query for consistent content/version even while another transaction edits.
  const result = await db.query<
    StateRow & {
      id: string;
      project_id: string;
      revision_number: number;
      status: string;
      brief: unknown;
      storyboard: unknown;
      created_at: Date;
      approved_at: Date | null;
    }
  >("SELECT * FROM revisions WHERE id=$1", [revisionId]);
  const row = result.rows[0];
  if (!row) throw new Error("Revision not found.");
  return {
    revision: ProjectRevisionSchema.parse({
      schemaVersion: 1,
      id: row.id,
      projectId: row.project_id,
      revisionNumber: row.revision_number,
      status: row.status,
      brief: row.brief,
      storyboard: row.storyboard ?? undefined,
      createdAt: row.created_at.toISOString(),
      approvedAt: row.approved_at?.toISOString(),
    }),
    editVersion: version(row.edit_version),
    provenance: validateProvenance({
      model: row.model ?? undefined,
      promptVersion: row.prompt_version ?? undefined,
    }),
  };
}
async function lockProject(client: PoolClient, id: string) {
  const r = await client.query<{ current_draft_revision_id: string | null }>(
    "SELECT current_draft_revision_id FROM projects WHERE id=$1 FOR UPDATE",
    [IdSchema.parse(id)],
  );
  if (!r.rows[0]) throw new Error("Project not found.");
  return r.rows[0].current_draft_revision_id;
}
async function setPointer(
  client: PoolClient,
  projectId: string,
  draftId: string | null,
) {
  await client.query(
    "UPDATE projects SET current_draft_revision_id=$2,updated_at=now() WHERE id=$1",
    [projectId, draftId],
  );
}
async function insertDraft(
  client: PoolClient,
  projectId: string,
  number: number,
  brief: CreativeBrief,
  storyboard?: Storyboard,
  provenance: GenerationProvenance = {},
) {
  const id = randomUUID();
  const value = ProjectRevisionSchema.parse({
    schemaVersion: 1,
    id,
    projectId,
    revisionNumber: number,
    status: "draft",
    brief,
    storyboard,
    createdAt: new Date().toISOString(),
  });
  const source = validateProvenance(provenance);
  await client.query(
    "INSERT INTO revisions(id,project_id,revision_number,status,brief,storyboard,created_at,model,prompt_version) VALUES ($1,$2,$3,'draft',$4,$5,$6,$7,$8)",
    [
      id,
      projectId,
      number,
      JSON.stringify(value.brief),
      value.storyboard ? JSON.stringify(value.storyboard) : null,
      value.createdAt,
      source.model ?? null,
      source.promptVersion ?? null,
    ],
  );
  await setPointer(client, projectId, id);
  return state(client, id);
}
function frozen(row: FrozenRow) {
  const manifest = VideoManifestSchema.parse(row.manifest);
  if (manifestHash(manifest) !== row.sha256)
    throw new Error("Frozen manifest checksum mismatch.");
  return {
    manifest,
    sha256: row.sha256,
    createdAt: row.created_at.toISOString(),
  };
}
export async function forkDraftInTransaction(
  client: PoolClient,
  projectId: string,
  approvedRevisionId: string,
  transform?: (board: Storyboard | undefined) => Storyboard,
) {
  if ((await lockProject(client, projectId)) !== null)
    throw new Error("Project already has a draft.");
  const source = await state(client, approvedRevisionId);
  if (
    source.revision.projectId !== projectId ||
    source.revision.status !== "approved"
  )
    throw new Error("Source must be an approved project revision.");
  const r = await client.query<{ next: number }>(
    "SELECT COALESCE(MAX(revision_number),0)+1 AS next FROM revisions WHERE project_id=$1",
    [projectId],
  );
  return insertDraft(
    client,
    projectId,
    r.rows[0]!.next,
    source.revision.brief,
    transform
      ? transform(source.revision.storyboard)
      : source.revision.storyboard,
    source.provenance,
  );
}
export class ProjectLifecycle {
  constructor(private readonly pool: Pool) {}
  async createProject(title: string, brief: CreativeBrief) {
    const checked = CreativeBriefSchema.parse(brief);
    return transaction(this.pool, async (client) => {
      const repo = repositories(client);
      const project = await repo.projects.create(title);
      const draft = await insertDraft(client, project.id, 1, checked);
      return { project: (await repo.projects.get(project.id))!, draft };
    });
  }
  async getRevision(id: string) {
    return state(this.pool, id);
  }
  async editDraft(
    projectId: string,
    revisionId: string,
    expectedVersion: number,
    brief: CreativeBrief,
    storyboard?: Storyboard,
    provenance?: GenerationProvenance,
  ) {
    version(expectedVersion);
    const checkedBrief = CreativeBriefSchema.parse(brief);
    const checkedBoard =
      storyboard === undefined ? undefined : StoryboardSchema.parse(storyboard);
    return transaction(this.pool, async (client) => {
      if ((await lockProject(client, projectId)) !== IdSchema.parse(revisionId))
        throw new Error("Revision is not the current draft.");
      const old = await state(client, revisionId);
      const value = ProjectRevisionSchema.parse({
        ...old.revision,
        brief: checkedBrief,
        storyboard: checkedBoard,
      });
      const source = validateProvenance(provenance ?? old.provenance);
      const result = await client.query(
        "UPDATE revisions SET brief=$4,storyboard=$5,model=$6,prompt_version=$7 WHERE id=$1 AND project_id=$2 AND edit_version=$3 AND status='draft' RETURNING id",
        [
          revisionId,
          projectId,
          expectedVersion,
          JSON.stringify(value.brief),
          value.storyboard ? JSON.stringify(value.storyboard) : null,
          source.model ?? null,
          source.promptVersion ?? null,
        ],
      );
      if (result.rowCount !== 1) throw new Error("Draft version conflict.");
      await setPointer(client, projectId, revisionId);
      return state(client, revisionId);
    });
  }
  async approve(
    projectId: string,
    revisionId: string,
    expectedVersion: number,
    beforeApprove?: (client: PoolClient) => Promise<void>,
  ) {
    version(expectedVersion);
    return transaction(this.pool, async (client) => {
      if ((await lockProject(client, projectId)) !== IdSchema.parse(revisionId))
        throw new Error("Revision is not the current draft.");
      const old = await state(client, revisionId);
      if (
        old.editVersion !== expectedVersion ||
        old.revision.status !== "draft" ||
        !old.revision.storyboard
      )
        throw new Error(
          "Approval requires current reviewed storyboard and version.",
        );
      await beforeApprove?.(client);
      await setPointer(client, projectId, null);
      const r = await client.query(
        "UPDATE revisions SET status='approved',approved_at=now() WHERE id=$1 AND project_id=$2 AND edit_version=$3 AND status='draft' RETURNING id",
        [revisionId, projectId, expectedVersion],
      );
      if (r.rowCount !== 1) throw new Error("Draft version conflict.");
      return state(client, revisionId);
    });
  }
  async forkDraft(projectId: string, approvedRevisionId: string) {
    return transaction(this.pool, async (client) => {
      if (await readBrandBinding(client, approvedRevisionId))
        throw new Error("Bound brand revisions require a workflow fork.");
      return forkDraftInTransaction(client, projectId, approvedRevisionId);
    });
  }
  async freeze(input: VideoManifest) {
    const parsed = VideoManifestSchema.parse(input);
    return transaction(this.pool, async (client) => {
      const approved = await state(client, parsed.revisionId);
      if (await readBrandBinding(client, parsed.revisionId))
        throw new Error("Branded media requires renderer integration.");
      const manifest = matchApprovedManifest(parsed, approved.revision);
      for (const asset of manifest.assets) {
        const saved = await repositories(client).assets.get(asset.id);
        if (!saved || !isDeepStrictEqual(AssetSchema.parse(saved), asset))
          throw new Error("Manifest asset metadata is missing or different.");
      }
      const result = await client.query<FrozenRow>(
        "INSERT INTO frozen_manifests(id,project_id,revision_id,manifest,sha256) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING RETURNING *",
        [
          manifest.id,
          manifest.projectId,
          manifest.revisionId,
          JSON.stringify(manifest),
          manifestHash(manifest),
        ],
      );
      const row =
        result.rows[0] ??
        (
          await client.query<FrozenRow>(
            "SELECT * FROM frozen_manifests WHERE id=$1",
            [manifest.id],
          )
        ).rows[0];
      if (!row) throw new Error("Frozen manifest not found.");
      const saved = frozen(row);
      if (
        saved.sha256 !== manifestHash(manifest) ||
        !isDeepStrictEqual(saved.manifest, manifest)
      )
        throw new Error("Manifest ID already belongs to different content.");
      return saved;
    });
  }
  async getFrozen(id: string) {
    const result = await this.pool.query<FrozenRow>(
      "SELECT * FROM frozen_manifests WHERE id=$1",
      [IdSchema.parse(id)],
    );
    return result.rows[0] ? frozen(result.rows[0]) : undefined;
  }
  async manifestForJob(id: string) {
    const job = await repositories(this.pool).jobs.get(id);
    if (!job || job.input.kind !== "render")
      throw new Error("Render job not found.");
    const saved = await this.getFrozen(job.input.manifestId);
    if (
      !saved ||
      saved.manifest.projectId !== job.input.projectId ||
      saved.manifest.revisionId !== job.input.revisionId
    )
      throw new Error("Render job snapshot missing or mismatched.");
    return saved;
  }
}
