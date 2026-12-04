import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  cp,
  lstat,
  readFile,
  realpath,
  readdir,
  writeFile,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  BrandRenderPlanSchema,
  CreativeBriefSchema,
  StoryboardSchema,
} from "@framepilot/schemas";
import {
  BrandPresetRepository,
  BrandRenderQueue,
  WorkflowService,
  createPool,
  leaseFor,
  migrate,
  repositories,
} from "@framepilot/storage";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import {
  brandAttemptPaths,
  brandRenderHandler,
  cleanBrandAttempt,
} from "./brand-publication.ts";
import { fingerprintExport, verifyBrandExport } from "./export-artifacts.ts";
import { runWorker } from "./worker.ts";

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
  const root = findWorkspaceRoot();
  const target = await realpath(process.env.FP038_TARGET ?? "");
  assert.equal(dirname(target), await realpath(resolve(root, "tmp")));
  assert.match(target.split("/").at(-1)!, /^fp038-slice3c2b2b-[a-z0-9_]+$/);
  const data = resolve(target, "data");
  process.env.DATABASE_URL = "";
  process.env.FRAMEPILOT_DATA_DIR = data;
  process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
  const config = loadRuntimeConfig();
  assert.equal(config.databaseUrl, undefined);
  assert.equal(config.dataDir, data);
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
        ? Array.from({ length: 16 }, (_, i) => i + 1)
        : [13, 14, 15, 16],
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
    const previous = resolve(root, "tmp/fp038-slice3c2b1-render-Xm1h0WyD");
    stage = "fixture-assets";
    await assert.rejects(lstat(data), { code: "ENOENT" });
    await cp(resolve(previous, "data"), data, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    const service = new WorkflowService(pool);
    const brand = new BrandRenderQueue(pool);
    const presets = new BrandPresetRepository(pool);
    const signal = new AbortController().signal;
    const handler = brandRenderHandler(brand, () => ({ ...config, root }));
    const cases = [
      ["landscape-burned-in", "burned-in"],
      ["portrait-sidecar", "sidecar"],
    ] as const;
    const results: Record<
      string,
      NonNullable<Awaited<ReturnType<BrandRenderQueue["getExport"]>>>
    > = {};
    let failedAttempt: string | undefined;
    for (const [name, captionMode] of cases) {
      stage = "approved-fixture";
      const plan = BrandRenderPlanSchema.parse(
        JSON.parse(
          await readFile(resolve(previous, name, "manifest.json"), "utf8"),
        ),
      );
      const { content, preset } = plan;
      const savedPreset = await presets.get(preset.theme.id, preset.revision);
      if (savedPreset) assert.deepEqual(savedPreset.preset, preset);
      else await presets.create(preset);
      const brief = CreativeBriefSchema.parse({
        ...briefInput,
        themeId: preset.theme.id,
        format: content.format,
      });
      const board = StoryboardSchema.parse({
        schemaVersion: 1,
        title: content.title,
        format: content.format,
        themeId: preset.theme.id,
        scenes: content.scenes.map((entry) => entry.scene),
      });
      const { projectId, revisionId } = await service.create(
        "Brand publication fixture " + name,
        brief,
        preset.theme,
      );
      await service.submit(revisionId, "generate-storyboard", 1);
      const generation = await service.queue.claim({
        workerId: "fixture-generation",
        projectId,
        kinds: ["generate-storyboard"],
        workflowOnly: true,
      });
      assert(generation);
      await service.queue.complete(
        leaseFor(generation),
        service.generationCompletion(
          generation,
          board,
          { model: "fixture", promptVersion: "fixture" },
          { fixture: true },
        ),
      );
      const binding = await service.applyBrandPreset(
        revisionId,
        2,
        preset.theme.id,
        preset.revision,
      );
      assert.deepEqual(binding.revision.storyboard, board);
      await service.approve(revisionId, binding.editVersion);
      for (const asset of content.assets) {
        const registered = await repositories(pool).assets.get(asset.id);
        if (registered) assert.deepEqual(registered, asset);
        else await repositories(pool).assets.create(asset);
      }
      const snapshot = await brand.plans.freeze({
        ...plan,
        content: { ...content, id: randomUUID(), projectId, revisionId },
      });
      const job = await brand.submit(
        snapshot.plan.content.id,
        snapshot.sha256,
        captionMode,
      );
      const options = {
        workerId: "fixture-brand-worker",
        projectId,
        workflowOnly: true,
        once: true,
        signal,
      };
      if (captionMode === "burned-in") {
        stage = "tampered-publication";
        // Run the real handler and deliberately change a staged artifact
        // after successful rendering, before the queue completion callback.
        await runWorker(
          brand.queue,
          {
            "render-brand": async (context) => {
              const completion = await handler(context);
              assert(completion);
              const row = await pool.query<{ id: string }>(
                "SELECT id FROM brand_render_attempts WHERE job_id=$1 AND attempt=1",
                [context.job.id],
              );
              failedAttempt = row.rows[0]!.id;
              const paths = brandAttemptPaths(data, failedAttempt);
              await writeFile(
                resolve(paths.pending, "captions.srt"),
                "tampered\n",
              );
              return completion;
            },
          },
          options,
        );
        assert(failedAttempt);
        const failed = await brand.queue.get(job.id);
        assert.equal(failed?.status, "queued");
        assert.equal(failed?.errorCode, "HANDLER_FAILED");
        assert.equal(await brand.getExport(job.id), undefined);
        const paths = brandAttemptPaths(data, failedAttempt);
        await assert.rejects(lstat(paths.target), { code: "ENOENT" });
        assert.equal(
          await readFile(resolve(paths.pending, "captions.srt"), "utf8"),
          "tampered\n",
        );
        await pool.query(
          "UPDATE jobs SET available_at=clock_timestamp() WHERE id=$1",
          [job.id],
        );
      }
      stage = "actual-worker-render";
      await runWorker(brand.queue, { "render-brand": handler }, options);
      const completed = await brand.queue.get(job.id);
      assert.equal(completed?.status, "completed");
      assert.equal(completed?.attempt, captionMode === "burned-in" ? 2 : 1);
      stage = "actual-publication";
      const record = await brand.getExport(job.id);
      assert(record);
      const paths = brandAttemptPaths(data, record.id);
      await assert.rejects(lstat(paths.pending), { code: "ENOENT" });
      assert.deepEqual(
        await fingerprintExport(paths.target),
        record.metadata.files,
      );
      const verified = await verifyBrandExport(
        paths.target,
        snapshot.plan,
        snapshot.sha256,
        captionMode,
        config,
        signal,
      );
      assert.deepEqual(verified, record.metadata);
      assert.equal(verified.video.frames, 300);
      for (const file of ["captions.srt", "captions.vtt"])
        assert.deepEqual(
          await readFile(resolve(paths.target, file)),
          await readFile(resolve(previous, name, file)),
        );
      const reconnect = createPool(url.toString());
      try {
        assert.deepEqual(
          await new BrandRenderQueue(reconnect).getExport(job.id),
          record,
        );
      } finally {
        await reconnect.end();
      }
      results[name] = record;
    }
    stage = "file-reconciliation";
    // Age only this disposable database's attempts to avoid a 60s sleep.
    await pool.query(
      "UPDATE brand_render_attempts SET retired_at=clock_timestamp()-interval '61 seconds'",
    );
    assert.equal(
      (
        await brand.reconcile((id, published) =>
          cleanBrandAttempt(data, id, published),
        )
      ).cleaned,
      3,
    );
    assert(failedAttempt);
    const failedPaths = brandAttemptPaths(data, failedAttempt);
    await assert.rejects(lstat(failedPaths.pending), { code: "ENOENT" });
    await assert.rejects(lstat(failedPaths.target), { code: "ENOENT" });
    const names = await readdir(resolve(data, "brand-exports"));
    assert.equal(names.length, 2);
    assert(names.every((name) => !name.startsWith(".")));
    for (const entry of Object.values(results)) {
      assert.deepEqual(
        await fingerprintExport(brandAttemptPaths(data, entry.id).target),
        entry.metadata.files,
      );
      assert.deepEqual(await brand.getExport(entry.jobId), entry);
    }
    assert.equal(
      (
        await brand.reconcile((id, published) =>
          cleanBrandAttempt(data, id, published),
        )
      ).cleaned,
      0,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM jobs WHERE status IN ('queued','running')",
        )
      ).rows[0]?.n,
      0,
    );
    stage = "result";
    console.log(
      JSON.stringify({
        status: "verified",
        mode,
        applied,
        repeatMigration: [],
        actualWorkerRouting: true,
        actualPublication: true,
        tamperedPublicationRejected: true,
        retryVerified: true,
        reconnectVerified: true,
        actualFileCleanupVerified: true,
        publishedFilesPreserved: true,
        publishedExports: 2,
        verifiedFrames: 600,
        results,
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
  const sourceLocation = /brand-publication-smoke\.ts:(\d{1,5}):(\d{1,4})/;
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
