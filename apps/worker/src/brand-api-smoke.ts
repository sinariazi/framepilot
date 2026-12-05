import assert from "node:assert/strict";
import {
  BrandPresetSchema,
  CreativeBriefSchema,
  StoryboardSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import {
  WorkflowService,
  createPool,
  leaseFor,
  migrate,
} from "@framepilot/storage";
import { createLocalApi } from "../../studio/lib/local-api.ts";
import presetInput from "../../../examples/brand-preset.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import boardInput from "../../../examples/storyboard.json" with { type: "json" };
import themeInput from "../../../examples/theme.json" with { type: "json" };

let stage = "configuration";

async function main() {
  const role = process.env.FP038_TEST_ROLE ?? "";
  const mode = process.env.FP038_TEST_MODE;
  const url = new URL(process.env.FP038_DATABASE_URL ?? "");
  assert.match(role, /^fp038_[a-f0-9]{16}$/);
  assert.ok(mode === "fresh" || mode === "upgrade");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const pool = createPool(url.toString());
  try {
    stage = "database-identity";
    const identity = await pool.query<{ name: string; role: string }>(
      "SELECT current_database() AS name,current_user AS role",
    );
    assert.deepEqual(identity.rows, [{ name: role, role }]);
    stage = "migrate";
    const applied = await migrate(pool);
    assert.deepEqual(
      applied,
      mode === "fresh"
        ? Array.from({ length: 17 }, (_, i) => i + 1)
        : [13, 14, 15, 16, 17],
    );
    assert.deepEqual(await migrate(pool), []);
    if (mode === "upgrade") {
      console.log(
        JSON.stringify({
          status: "verified",
          mode,
          applied,
          repeatMigration: [],
        }),
      );
      return;
    }
    const svc = new WorkflowService(pool);
    const handler = createLocalApi(
      () => pool,
      () => {
        throw new Error("Unexpected media access");
      },
    );
    async function call(path: string, status: number, body?: unknown) {
      const request = new Request(
        "http://127.0.0.1:3000/api/v1/" + path,
        body === undefined
          ? undefined
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      const response = await handler(request, path.split("?")[0]!.split("/"));
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return response.json();
    }
    const preset = BrandPresetSchema.parse(presetInput);
    const id = preset.theme.id;
    const urlPath = "brand-presets/" + id;
    stage = "preset-create";
    assert.deepEqual(await call("brand-presets", 200), {
      presets: [],
      nextCursor: null,
    });
    const first = await call("brand-presets", 201, { preset });
    assert.deepEqual(first.preset, preset);
    await call("brand-presets", 409, { preset });
    const next = { ...preset, revision: 2, character: "person" as const };
    const second = await call(urlPath + "/versions", 201, {
      expectedVersion: 1,
      preset: next,
    });
    await call(urlPath + "/versions", 409, {
      expectedVersion: 1,
      preset: next,
    });
    stage = "preset-history";
    assert.deepEqual(await call(urlPath, 200), second);
    assert.deepEqual(await call(urlPath + "/versions/1", 200), first);
    await call(urlPath + "/versions/3", 404);
    assert.deepEqual(await call(urlPath + "/versions?limit=1", 200), {
      versions: [second],
      nextBefore: 2,
    });
    assert.deepEqual(await call(urlPath + "/versions?limit=1&before=2", 200), {
      versions: [first],
      nextBefore: null,
    });
    const other = await call("brand-presets", 201, {
      preset: { ...preset, theme: { ...preset.theme, id: "zz-fixture" } },
    });
    assert.deepEqual(await call("brand-presets?limit=1", 200), {
      presets: [second],
      nextCursor: id,
    });
    assert.deepEqual(await call("brand-presets?limit=1&after=" + id, 200), {
      presets: [other],
      nextCursor: null,
    });
    stage = "draft-binding";
    const { projectId, revisionId } = await svc.create(
      "Brand API fixture",
      CreativeBriefSchema.parse(briefInput),
      ThemeSchema.parse(themeInput),
    );
    const path = "revisions/" + revisionId + "/brand-preset";
    assert.equal(await call(path, 200), null);
    const selection = { expectedVersion: 2, presetId: id, presetVersion: 1 };
    await call(path, 409, selection);
    await svc.submit(revisionId, "generate-storyboard", 1);
    const generation = await svc.queue.claim({
      workerId: "fixture-generation",
      projectId,
      kinds: ["generate-storyboard"],
      workflowOnly: true,
    });
    assert(generation);
    await svc.queue.complete(
      leaseFor(generation),
      svc.generationCompletion(
        generation,
        StoryboardSchema.parse(boardInput),
        { model: "fixture", promptVersion: "fixture" },
        { fixture: true },
      ),
    );
    await call(path, 404, { ...selection, presetVersion: 3 });
    const bound = await call(path, 200, selection);
    assert.deepEqual(bound.binding, first);
    assert.equal(bound.editVersion, 3);
    await call(path, 409, selection);
    assert.deepEqual(await call(path, 200), first);
    await svc.approve(revisionId, 3);
    await call(path, 409, {
      ...selection,
      expectedVersion: 3,
      presetVersion: 2,
    });
    assert.deepEqual(await call(path, 200), first);
    assert.deepEqual(await call(urlPath, 200), second);
    await call("revisions/missing-fixture/brand-preset", 404);
    stage = "result";
    console.log(
      JSON.stringify({
        status: "verified",
        mode,
        applied,
        repeatMigration: [],
        versionedCreation: true,
        duplicateAndStaleRejected: true,
        exactHistoricalRead: true,
        boundedHistory: true,
        boundedListing: true,
        draftOnlyBinding: true,
        staleDraftRejected: true,
        approvedBindingPreserved: true,
        missingResourcesRejected: true,
      }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  const sourceLocation = /brand-api-smoke\.ts:(\d{1,5}):(\d{1,4})/;
  const location =
    error instanceof Error ? sourceLocation.exec(error.stack ?? "") : null;
  console.error(
    "FP038_DIAGNOSTIC " +
      JSON.stringify({
        stage,
        code: /^[A-Z0-9_]{1,20}$/.test(code) ? code : "UNKNOWN",
        line: location ? Number(location[1]) : null,
        column: location ? Number(location[2]) : null,
      }),
  );
  process.exitCode = 1;
});
