import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { illustrationEditFixture } from "../../schemas/src/illustration-edit-fixture.ts";
import brief from "../../../examples/creative-brief.json" with { type: "json" };
import { manifestHash } from "./repositories.ts";
import { WorkflowService } from "./workflow.ts";

function fixture(
  options: {
    activeRegeneration?: boolean;
    renderJob?: boolean;
    exported?: boolean;
    stale?: boolean;
    badHash?: boolean;
    badAudio?: boolean;
    incomplete?: boolean;
    failInsert?: boolean;
  } = {},
) {
  const { manifest, request, image, audio } = illustrationEditFixture();
  const now = new Date("2026-12-03T00:00:00Z");
  const run = {
    project_id: manifest.projectId,
    revision_id: manifest.revisionId,
    manifest_id: options.stale ? "stale" : manifest.id,
    media_job_id: "media-job",
    render_job_id: options.renderJob ? "render-job" : null,
    export_id: options.exported ? "export" : null,
  };
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK")
      return { rows: [] };
    if (sql.startsWith("SELECT * FROM workflow_runs")) return { rows: [run] };
    if (sql.startsWith("SELECT 1 FROM jobs"))
      return { rows: [], rowCount: options.activeRegeneration ? 1 : 0 };
    if (sql.startsWith("SELECT * FROM jobs"))
      return {
        rows: [
          {
            id: "media-job",
            status: options.incomplete ? "running" : "completed",
            input: {
              schemaVersion: 1,
              projectId: manifest.projectId,
              revisionId: manifest.revisionId,
              kind: "prepare-media",
            },
            created_at: now,
            updated_at: now,
          },
        ],
      };
    if (sql.startsWith("SELECT manifest,sha256 FROM frozen_manifests"))
      return {
        rows: [
          {
            manifest,
            sha256: options.badHash ? "wrong" : manifestHash(manifest),
          },
        ],
      };
    if (sql.startsWith("SELECT * FROM revisions"))
      return {
        rows: [
          {
            id: manifest.revisionId,
            project_id: manifest.projectId,
            revision_number: 1,
            status: "approved",
            brief,
            storyboard: {
              schemaVersion: 1,
              title: manifest.title,
              format: manifest.format,
              themeId: manifest.theme.id,
              scenes: manifest.scenes.map((entry) => entry.scene),
            },
            created_at: now,
            approved_at: now,
          },
        ],
      };
    if (sql.startsWith("SELECT metadata FROM assets")) {
      const metadata =
        params[0] === image.id
          ? image
          : params[0] === audio.id
            ? {
                ...audio,
                sha256: options.badAudio ? "f".repeat(64) : audio.sha256,
              }
            : undefined;
      return { rows: metadata ? [{ metadata }] : [] };
    }
    if (sql.startsWith("INSERT INTO frozen_manifests")) {
      if (options.failInsert) throw new Error("Deliberate insert failure");
      return { rows: [{ created_at: now }] };
    }
    if (sql.startsWith("UPDATE workflow_runs SET manifest_id"))
      return { rows: [] };
    throw new Error("Unexpected fixture SQL: " + sql);
  });
  const release = vi.fn();
  const pool = {
    connect: async () => ({ query, release }),
  } as unknown as Pool;
  const service = new WorkflowService(pool);
  const verify = vi.fn(async () => {});
  const writes = () =>
    query.mock.calls.filter(([sql]) => /^(INSERT|UPDATE|DELETE)/.test(sql));
  return { service, manifest, image, request, query, verify, writes, release };
}

describe("internal illustration publication transaction", () => {
  it("checks the verified registered asset and publishes only a successor", async () => {
    const f = fixture();
    const before = structuredClone(f.manifest);
    const result = await f.service.editIllustration(
      f.manifest.revisionId,
      f.request,
      f.verify,
    );
    expect(f.verify).toHaveBeenCalledExactlyOnceWith(f.image);
    expect(f.manifest).toEqual(before);
    expect(result.manifest.id).not.toBe(f.manifest.id);
    expect(result.sha256).toBe(manifestHash(result.manifest));
    expect(f.writes()).toHaveLength(2);
    expect(f.writes()[0]?.[1]).toEqual([
      result.manifest.id,
      f.manifest.projectId,
      f.manifest.revisionId,
      JSON.stringify(result.manifest),
      result.sha256,
    ]);
    expect(f.writes()[1]?.[1]).toEqual([
      f.manifest.revisionId,
      result.manifest.id,
    ]);
    expect(f.query.mock.calls.at(-1)?.[0]).toBe("COMMIT");
    expect(f.release).toHaveBeenCalledWith(false);
  });

  it("publishes explicit motion with the same verification and transaction guards", async () => {
    const f = fixture();
    const result = await f.service.editIllustration(
      f.manifest.revisionId,
      { ...f.request, motion: "pan-right" },
      f.verify,
    );
    expect(f.verify).toHaveBeenCalledExactlyOnceWith(f.image);
    expect(result.manifest.scenes[0]?.illustration).toEqual({
      assetId: f.image.id,
      fit: "contain",
      motion: "pan-right",
    });
    expect(result.manifest.scenes[0]?.captions).toEqual(
      f.manifest.scenes[0]?.captions,
    );
    expect(f.writes()).toHaveLength(2);
  });

  it("rejects stale, rendered, exported, active regeneration and incomplete media", async () => {
    for (const options of [
      { stale: true },
      { renderJob: true },
      { exported: true },
      { activeRegeneration: true },
      { incomplete: true },
    ]) {
      const f = fixture(options);
      await expect(
        f.service.editIllustration(f.manifest.revisionId, f.request, f.verify),
      ).rejects.toThrow();
      expect(f.verify).not.toHaveBeenCalled();
      expect(f.writes()).toHaveLength(0);
      expect(f.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
    }
  });

  it("rejects frozen hash and registered audio metadata mismatches", async () => {
    for (const options of [{ badHash: true }, { badAudio: true }]) {
      const f = fixture(options);
      await expect(
        f.service.editIllustration(f.manifest.revisionId, f.request, f.verify),
      ).rejects.toThrow();
      expect(f.verify).not.toHaveBeenCalled();
      expect(f.writes()).toHaveLength(0);
    }
  });

  it("does not publish when the required durable asset verification fails", async () => {
    const f = fixture();
    f.verify.mockRejectedValueOnce(new Error("Missing generation receipt"));
    await expect(
      f.service.editIllustration(f.manifest.revisionId, f.request, f.verify),
    ).rejects.toThrow("Missing generation receipt");
    expect(f.writes()).toHaveLength(0);
    expect(f.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
  });

  it("rolls back insertion failures without updating the current pointer", async () => {
    const f = fixture({ failInsert: true });
    await expect(
      f.service.editIllustration(f.manifest.revisionId, f.request, f.verify),
    ).rejects.toThrow("Deliberate insert failure");
    expect(f.writes()).toHaveLength(1);
    expect(f.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
  });
});
