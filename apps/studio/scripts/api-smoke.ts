import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { createPool, migrate, testDatabaseUrl } from "@framepilot/storage";
import {
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
  ProjectDetailResponseSchema,
  ProjectListResponseSchema,
} from "@framepilot/schemas";
import { createLocalApi } from "../lib/local-api.ts";

async function main() {
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("Database configuration missing.");
  const pool = createPool(testDatabaseUrl(url));
  try {
    assert.equal(
      (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
      "framepilot_test",
    );
    const applied = await migrate(pool);
    assert.deepEqual(await migrate(pool), []);
    const root = findWorkspaceRoot();
    const brief = JSON.parse(
      await readFile(resolve(root, "examples/creative-brief.json"), "utf8"),
    );
    const fixture = JSON.parse(
      await readFile(
        resolve(root, "examples/video-fixture-props.json"),
        "utf8",
      ),
    );
    const input = CreateProjectRequestSchema.parse({
      title: "Local API smoke",
      brief,
      theme: { ...fixture.manifest.theme, id: brief.themeId },
    });
    const handle = createLocalApi(() => pool);
    async function call(path: string, status: number, init: RequestInit = {}) {
      const response = await handle(
        new Request("http://127.0.0.1:3000/api/v1/" + path, init),
        path.split("?")[0]!.split("/"),
      );
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return await response.json();
    }
    const post = (
      body: string,
      headers: Record<string, string> = { "content-type": "application/json" },
    ) => ({ method: "POST", headers, body });
    const created = CreateProjectResponseSchema.parse(
      await call("projects", 201, post(JSON.stringify(input))),
    );
    const detail = ProjectDetailResponseSchema.parse(
      await call("projects/" + created.projectId, 200),
    );
    assert.equal(detail.project.currentDraftRevisionId, created.revisionId);
    assert.equal(detail.revisions[0]?.id, created.revisionId);
    const revision = await call("revisions/" + created.revisionId, 200);
    assert.equal(revision.revision.id, created.revisionId);
    assert.equal(revision.editVersion, 1);
    const list = ProjectListResponseSchema.parse(
      await call("projects?limit=1", 200),
    );
    assert.equal(list.projects.length, 1);
    if (list.nextCursor) {
      const next = ProjectListResponseSchema.parse(
        await call("projects?limit=1&after=" + list.nextCursor, 200),
      );
      assert.notEqual(next.projects[0]?.id, list.projects[0]?.id);
    }
    await call("projects?limit=101", 400);
    await call("projects?limit=1&limit=2", 400);
    await call("projects", 400, post("{"));
    await call(
      "projects",
      400,
      post(JSON.stringify({ ...input, extra: true })),
    );
    await call("projects", 413, post("x".repeat(65537)));
    await call("projects", 415, post("{}", { "content-type": "text/plain" }));
    await call(
      "projects",
      403,
      post(JSON.stringify(input), {
        "content-type": "application/json",
        origin: "http://evil.example",
      }),
    );
    await call("projects", 403, { headers: { host: "evil.example" } });
    await call("projects/missing-project", 404);
    await call("revisions/missing-revision", 404);
    await call("projects/" + created.projectId, 405, { method: "DELETE" });
    console.log(
      JSON.stringify(
        {
          status: "verified",
          database: "framepilot_test",
          applied,
          ...created,
          pagination: true,
          validation: true,
          localGuard: true,
          payloadLimit: true,
          missingResources: true,
          methodRestriction: true,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error("Local API smoke failed. Check configuration and assertions.");
  process.exitCode = 1;
});
