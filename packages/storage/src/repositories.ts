import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Pool, PoolClient } from "pg";
import {
  AssetSchema,
  StoredIllustrationSchema,
  IllustrationAssetListResponseSchema,
  type StoredIllustrationReceipt,
  IdSchema,
  JobInputSchema,
  ProjectSchema,
  RenameVideoRequestSchema,
  DeleteVideoRequestSchema,
  ListRequestSchema,
  RevisionSummarySchema,
  ProjectRevisionSchema,
  VideoManifestSchema,
  type Project,
  type ProjectRevision,
  type Asset,
  type JobInput,
  type VideoManifest,
} from "@framepilot/schemas";

type DB = Pool | PoolClient;
export class ProjectLibraryConflict extends Error {}
type ProjectRow = {
  id: string;
  title: string;
  created_at: Date;
  updated_at: Date;
  current_draft_revision_id: string | null;
};
type RevisionRow = {
  id: string;
  project_id: string;
  revision_number: number;
  status: string;
  brief: unknown;
  storyboard: unknown;
  created_at: Date;
  approved_at: Date | null;
};
type JobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
type JobRow = {
  id: string;
  input: unknown;
  status: JobStatus;
  created_at: Date;
  updated_at: Date;
};
type ExportRow = {
  id: string;
  job_id: string;
  manifest: unknown;
  manifest_sha256: string;
  relative_path: string;
  created_at: Date;
};
const project = (row: ProjectRow): Project =>
  ProjectSchema.parse({
    schemaVersion: 1,
    id: row.id,
    title: row.title,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    currentDraftRevisionId: row.current_draft_revision_id ?? undefined,
  });
const revision = (row: RevisionRow): ProjectRevision =>
  ProjectRevisionSchema.parse({
    schemaVersion: 1,
    id: row.id,
    projectId: row.project_id,
    revisionNumber: row.revision_number,
    status: row.status,
    brief: row.brief,
    storyboard: row.storyboard ?? undefined,
    createdAt: row.created_at.toISOString(),
    approvedAt: row.approved_at?.toISOString(),
  });
const job = (row: JobRow) => ({
  id: IdSchema.parse(row.id),
  input: JobInputSchema.parse(row.input),
  status: row.status,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});
const hash = (content: string) =>
  createHash("sha256").update(content).digest("hex");
export const manifestHash = (value: VideoManifest) =>
  hash(JSON.stringify(VideoManifestSchema.parse(value)));
const exported = (row: ExportRow) => {
  const manifest = VideoManifestSchema.parse(row.manifest);
  if (manifestHash(manifest) !== row.manifest_sha256)
    throw new Error("Stored export manifest integrity failure.");
  return {
    id: IdSchema.parse(row.id),
    jobId: IdSchema.parse(row.job_id),
    manifest,
    manifestSha256: row.manifest_sha256,
    relativePath: row.relative_path,
    createdAt: row.created_at.toISOString(),
  };
};
function title(value: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 160)
    throw new Error("Invalid project title.");
  return value.trim();
}
function required<T>(value: T | undefined): T {
  if (value === undefined)
    throw new Error("Record missing or update conflict.");
  return value;
}

export class ProjectRepository {
  constructor(private readonly db: DB) {}
  async create(name: string, id = randomUUID() as string) {
    const result = await this.db.query<ProjectRow>(
      "INSERT INTO projects(id,title) VALUES ($1,$2) RETURNING *",
      [IdSchema.parse(id), title(name)],
    );
    return project(required(result.rows[0]));
  }
  async get(id: string) {
    const r = await this.db.query<ProjectRow>(
      "SELECT * FROM projects p WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM project_trash t WHERE t.project_id=p.id)",
      [IdSchema.parse(id)],
    );
    return r.rows[0] ? project(r.rows[0]) : undefined;
  }
  async list(limit = 50, after?: string) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.db.query<ProjectRow>(
      'SELECT * FROM projects p WHERE NOT EXISTS (SELECT 1 FROM project_trash t WHERE t.project_id=p.id) AND ($1::text IS NULL OR id COLLATE "C" > $1::text COLLATE "C") ORDER BY id COLLATE "C" LIMIT $2',
      [page.after ?? null, page.limit + 1],
    );
    const projects = result.rows.slice(0, page.limit).map(project);
    return {
      projects,
      nextCursor: result.rows.length > page.limit ? projects.at(-1)!.id : null,
    };
  }
  // New creator libraries only. Keep the existing unfiltered list contract.
  async listByCreatorChannel(
    channelId: string | null,
    limit = 50,
    after?: string,
  ) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.db.query<ProjectRow>(
      'SELECT p.* FROM projects p LEFT JOIN creator_channel_projects m ON m.project_id=p.id WHERE NOT EXISTS (SELECT 1 FROM project_trash t WHERE t.project_id=p.id) AND m.channel_id IS NOT DISTINCT FROM $1::text AND ($2::text IS NULL OR p.id COLLATE "C" > $2::text COLLATE "C") ORDER BY p.id COLLATE "C" LIMIT $3',
      [
        channelId === null ? null : IdSchema.parse(channelId),
        page.after ?? null,
        page.limit + 1,
      ],
    );
    const projects = result.rows.slice(0, page.limit).map(project);
    return {
      projects,
      nextCursor: result.rows.length > page.limit ? projects.at(-1)!.id : null,
    };
  }
  async listTrash(limit = 50, after?: string) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.db.query<ProjectRow>(
      'SELECT p.* FROM projects p JOIN project_trash t ON t.project_id=p.id WHERE ($1::text IS NULL OR p.id COLLATE "C" > $1::text COLLATE "C") ORDER BY p.id COLLATE "C" LIMIT $2',
      [page.after ?? null, page.limit + 1],
    );
    const projects = result.rows.slice(0,page.limit).map(project);
    return { projects, nextCursor: result.rows.length > page.limit ? projects.at(-1)!.id : null };
  }
  async renameVideo(id: string, input: unknown) {
    const { title: name, expectedTitle } = RenameVideoRequestSchema.parse(input);
    const result = await this.db.query<ProjectRow>(
      "UPDATE projects p SET title=$2,updated_at=now() WHERE id=$1 AND title=$3 AND NOT EXISTS (SELECT 1 FROM project_trash t WHERE t.project_id=p.id) RETURNING p.*",
      [IdSchema.parse(id),name,expectedTitle],
    );
    if (!result.rows[0]) throw new ProjectLibraryConflict("Video changed or was deleted. Refresh the library.");
    return project(result.rows[0]);
  }
  async trashVideo(id: string, input: unknown) {
    const { expectedTitle } = DeleteVideoRequestSchema.parse(input);
    const projectId = IdSchema.parse(id);
    // The trigger locks the project and rejects active jobs. A concurrent rename
    // must not delete a newly named video using an outdated confirmation.
    const result = await this.db.query(
      "WITH selected AS (SELECT id FROM projects WHERE id=$1 AND title=$2 FOR UPDATE) INSERT INTO project_trash(project_id) SELECT id FROM selected ON CONFLICT DO NOTHING RETURNING project_id",
      [projectId,expectedTitle],
    );
    if (result.rowCount !== 1) throw new ProjectLibraryConflict("Video changed or was already deleted. Refresh the library.");
    return { projectId, trashed: true };
  }
  async restoreVideo(id: string) {
    const projectId = IdSchema.parse(id);
    const result = await this.db.query(
      "DELETE FROM project_trash WHERE project_id=$1 RETURNING project_id", [projectId],
    );
    if (result.rowCount !== 1) throw new ProjectLibraryConflict("Video is no longer in Trash. Refresh the library.");
    return { projectId, trashed: false };
  }
  async updateTitle(id: string, name: string) {
    const r = await this.db.query<ProjectRow>(
      "UPDATE projects SET title=$2,updated_at=now() WHERE id=$1 RETURNING *",
      [IdSchema.parse(id), title(name)],
    );
    return project(required(r.rows[0]));
  }
}
export class RevisionRepository {
  constructor(private readonly db: DB) {}
  async create(input: ProjectRevision) {
    const v = ProjectRevisionSchema.parse(input);
    const r = await this.db.query<RevisionRow>(
      "INSERT INTO revisions(id,project_id,revision_number,status,brief,storyboard,created_at,approved_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
      [
        v.id,
        v.projectId,
        v.revisionNumber,
        v.status,
        JSON.stringify(v.brief),
        v.storyboard ? JSON.stringify(v.storyboard) : null,
        v.createdAt,
        v.approvedAt ?? null,
      ],
    );
    return revision(required(r.rows[0]));
  }
  async get(id: string) {
    const r = await this.db.query<RevisionRow>(
      "SELECT * FROM revisions WHERE id=$1",
      [IdSchema.parse(id)],
    );
    return r.rows[0] ? revision(r.rows[0]) : undefined;
  }
  async listForProject(projectId: string, limit = 50, after?: string) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.db.query<{
      id: string;
      revision_number: number;
      status: string;
    }>(
      'SELECT id,revision_number,status FROM revisions WHERE project_id=$1 AND ($2::text IS NULL OR id COLLATE "C" > $2::text COLLATE "C") ORDER BY id COLLATE "C" LIMIT $3',
      [IdSchema.parse(projectId), page.after ?? null, page.limit + 1],
    );
    const revisions = result.rows.slice(0, page.limit).map((row) =>
      RevisionSummarySchema.parse({
        id: row.id,
        revisionNumber: row.revision_number,
        status: row.status,
      }),
    );
    return {
      revisions,
      nextCursor: result.rows.length > page.limit ? revisions.at(-1)!.id : null,
    };
  }
  async updateDraft(input: ProjectRevision, expectedVersion: number) {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
      throw new Error("Invalid draft version.");
    const v = ProjectRevisionSchema.parse(input);
    if (v.status !== "draft")
      throw new Error("Only draft content can be updated.");
    const r = await this.db.query<RevisionRow>(
      "UPDATE revisions SET brief=$4,storyboard=$5,updated_at=now() WHERE id=$1 AND project_id=$2 AND revision_number=$3 AND status='draft' AND edit_version=$6 RETURNING *",
      [
        v.id,
        v.projectId,
        v.revisionNumber,
        JSON.stringify(v.brief),
        v.storyboard ? JSON.stringify(v.storyboard) : null,
        expectedVersion,
      ],
    );
    return revision(required(r.rows[0]));
  }
}
export class AssetRepository {
  constructor(private readonly db: DB) {}
  async create(input: Asset) {
    const v = AssetSchema.parse(input);
    const r = await this.db.query<{ metadata: unknown }>(
      "INSERT INTO assets(id,sha256,kind,metadata,created_at) VALUES ($1,$2,$3,$4,$5) RETURNING metadata",
      [v.id, v.sha256, v.kind, JSON.stringify(v), v.createdAt],
    );
    return AssetSchema.parse(required(r.rows[0]).metadata);
  }
  // Trusted caller has verified the local receipt and actual PNG bytes.
  // Never update a registered identity, even after a retry or concurrent insert.
  async registerIllustration(input: StoredIllustrationReceipt): Promise<Asset> {
    const { asset } = StoredIllustrationSchema.parse(input);
    const r = await this.db.query<{ metadata: unknown }>(
      "INSERT INTO assets(id,sha256,kind,metadata,created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING RETURNING metadata",
      [
        asset.id,
        asset.sha256,
        asset.kind,
        JSON.stringify(asset),
        asset.createdAt,
      ],
    );
    const registered = r.rows[0]
      ? AssetSchema.parse(r.rows[0].metadata)
      : await this.get(asset.id);
    if (!isDeepStrictEqual(registered, asset))
      throw new Error("Illustration registration identity conflict.");
    return asset;
  }
  // Metadata discovery is not byte or receipt verification. The existing
  // digest-bound preview and publication paths verify storage independently.
  async listIllustrations(limit = 50, after?: string) {
    const page = ListRequestSchema.parse({ limit, after });
    const result = await this.db.query<{
      id: string;
      sha256: string;
      metadata: unknown;
    }>(
      `SELECT id,sha256,metadata FROM assets
      WHERE kind='image'
      AND metadata->>'mimeType'='image/png'
      AND metadata->'provenance'->>'source'='generated'
      AND metadata->'provenance'->>'provider'='comfyui'
      AND coalesce(metadata->'provenance'->>'license','')<>''
      AND ($1::text IS NULL OR id COLLATE "C" > $1::text COLLATE "C")
      ORDER BY id COLLATE "C" LIMIT $2`,
      [page.after ?? null, page.limit + 1],
    );
    const assets = result.rows.slice(0, page.limit).map((row) => {
      const asset = AssetSchema.parse(row.metadata);
      if (asset.id !== row.id || asset.sha256 !== row.sha256)
        throw new Error("Illustration registration identity mismatch.");
      return asset;
    });
    return IllustrationAssetListResponseSchema.parse({
      assets,
      nextCursor: result.rows.length > page.limit ? assets.at(-1)!.id : null,
    });
  }
  async get(id: string) {
    const r = await this.db.query<{ metadata: unknown }>(
      "SELECT metadata FROM assets WHERE id=$1",
      [IdSchema.parse(id)],
    );
    return r.rows[0] ? AssetSchema.parse(r.rows[0].metadata) : undefined;
  }
}
export class JobRepository {
  constructor(private readonly db: DB) {}
  async create(input: JobInput, id = randomUUID() as string) {
    const v = JobInputSchema.parse(input);
    const r = await this.db.query<JobRow>(
      "INSERT INTO jobs(id,project_id,revision_id,kind,input) VALUES ($1,$2,$3,$4,$5) RETURNING *",
      [
        IdSchema.parse(id),
        v.projectId,
        v.revisionId,
        v.kind,
        JSON.stringify(v),
      ],
    );
    return job(required(r.rows[0]));
  }
  async get(id: string) {
    const r = await this.db.query<JobRow>("SELECT * FROM jobs WHERE id=$1", [
      IdSchema.parse(id),
    ]);
    return r.rows[0] ? job(r.rows[0]) : undefined;
  }
  async updateStatus(id: string, expected: JobStatus, next: JobStatus) {
    const allowed: Record<JobStatus, JobStatus[]> = {
      queued: ["running", "cancelled"],
      running: ["completed", "failed", "cancelled"],
      completed: [],
      failed: [],
      cancelled: [],
    };
    if (!allowed[expected]?.includes(next))
      throw new Error("Invalid job status transition.");
    const r = await this.db.query<JobRow>(
      "UPDATE jobs SET status=$3,updated_at=now() WHERE id=$1 AND status=$2 AND NOT queue_managed RETURNING *",
      [IdSchema.parse(id), expected, next],
    );
    return job(required(r.rows[0]));
  }
}
export class ExportRepository {
  constructor(private readonly db: DB) {}
  async create(
    jobId: string,
    input: VideoManifest,
    id = randomUUID() as string,
  ) {
    const manifest = VideoManifestSchema.parse(input);
    const exportId = IdSchema.parse(id);
    const r = await this.db.query<ExportRow>(
      "INSERT INTO exports(id,project_id,revision_id,job_id,manifest,manifest_sha256,relative_path) SELECT $1,$2,$3,j.id,$5,$6,$7 FROM jobs j WHERE j.id=$4 AND j.project_id=$2 AND j.revision_id=$3 AND j.kind='render' AND j.status='completed' AND j.input->>'manifestId'=$8 RETURNING *",
      [
        exportId,
        manifest.projectId,
        manifest.revisionId,
        IdSchema.parse(jobId),
        JSON.stringify(manifest),
        manifestHash(manifest),
        "exports/" + exportId + "/video.mp4",
        manifest.id,
      ],
    );
    return exported(required(r.rows[0]));
  }
  async get(id: string) {
    const r = await this.db.query<ExportRow>(
      "SELECT * FROM exports WHERE id=$1",
      [IdSchema.parse(id)],
    );
    return r.rows[0] ? exported(r.rows[0]) : undefined;
  }
}
export function repositories(db: DB) {
  return {
    projects: new ProjectRepository(db),
    revisions: new RevisionRepository(db),
    assets: new AssetRepository(db),
    jobs: new JobRepository(db),
    exports: new ExportRepository(db),
  };
}
