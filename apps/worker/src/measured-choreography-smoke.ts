import assert from "node:assert/strict";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { LocalAssetStore } from "@framepilot/media";
import {
  WorkflowService,
  createPool,
  leaseFor,
  migrate,
} from "@framepilot/storage";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import themeInput from "../../../examples/theme.json" with { type: "json" };

let stage = "configuration";

async function main() {
  const role = process.env.FP058_TEST_ROLE ?? "";
  const url = new URL(process.env.FP058_DATABASE_URL ?? "");
  assert.match(role, /^fp058_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const root = findWorkspaceRoot();
  const out = await realpath(process.env.FP058_TARGET ?? "");
  assert.equal(dirname(out), await realpath(resolve(root, "tmp")));
  assert.match(basename(out), /^fp058-integration-[a-zA-Z0-9_-]+$/);
  const data = join(out, "data");
  const config = loadRuntimeConfig();
  assert.equal(config.dataDir, data);
  assert.equal(config.databaseUrl, url.toString());
  assert.equal(config.ollamaModel, "qwen3:4b");
  assert.equal(
    config.ollamaBaseUrl.replace(/\/$/, ""),
    "http://127.0.0.1:11434",
  );
  const pool = createPool(url.toString());
  const save = (name: string, value: unknown) =>
    writeFile(join(out, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const read = async (path: string) => JSON.parse(await readFile(path, "utf8"));
  try {
    const identity = await pool.query<{ name: string; role: string }>(
      "SELECT current_database() AS name,current_user AS role",
    );
    assert.deepEqual(identity.rows, [{ name: role, role }]);
    const svc = new WorkflowService(pool);
    const handlers = productionHandlers(svc);
    const signal = new AbortController().signal;
    const cases = ["agent", "distributed"] as const;
    const mode = process.argv[2];
    if (mode === "prepare") {
      assert.deepEqual(
        await migrate(pool),
        Array.from({ length: 17 }, (_, i) => i + 1),
      );
      assert.deepEqual(await migrate(pool), []);
      const result = [];
      for (const name of cases) {
        stage = name + "-approval";
        const original = StoryboardSchema.parse(
          await read(
            join(root, "tmp/fp058-live-9_ayshmr", name, "storyboard.json"),
          ),
        );
        const board = StoryboardSchema.parse({
          ...original,
          scenes: [
            ...original.scenes,
            {
              id: "summary",
              type: "typography",
              narration: "This completes the example.",
              estimatedDurationSec: 2,
              props: { headline: "Summary", animation: "fade-up" },
            },
          ],
        });
        const brief = CreativeBriefSchema.parse({
          ...briefInput,
          format: board.format,
        });
        const theme = ThemeSchema.parse(themeInput);
        const { projectId, revisionId } = await svc.create(
          "FP-058 " + name,
          brief,
          theme,
        );
        await svc.submit(revisionId, "generate-storyboard", 1);
        const generation = await svc.queue.claim({
          workerId: "fp058-seed",
          projectId,
          kinds: ["generate-storyboard"],
          workflowOnly: true,
        });
        assert(generation);
        await svc.queue.complete(
          leaseFor(generation),
          svc.generationCompletion(
            generation,
            board,
            {
              model: "fixture",
              promptVersion: "fixture",
            },
            { fixture: true },
          ),
        );
        const approved = await svc.approve(revisionId, 2);
        const options = {
          workerId: "fp058-worker",
          projectId,
          workflowOnly: true,
          once: true,
          signal,
        };
        stage = name + "-actual-worker";
        const media = await svc.submit(revisionId, "prepare-media", 1);
        await runWorker(
          svc.queue,
          { "prepare-media": handlers["prepare-media"] },
          options,
        );
        assert.equal((await svc.queue.get(media.jobId))?.status, "completed");
        const state = await svc.get(revisionId);
        assert(state.manifestId);
        const frozen = await svc.lifecycle.getFrozen(state.manifestId);
        assert(frozen);
        const manifest = frozen.manifest;
        assert.deepEqual(
          manifest.scenes.map((entry) => entry.scene),
          approved.revision.storyboard!.scenes,
        );
        assert.equal(manifest.scenes.length, 2);
        const entry = manifest.scenes[0]!;
        assert(entry.choreography && entry.captions.length >= 2);
        assert.equal(entry.choreography.origin, "ai");
        assert.equal(entry.choreography.model, "qwen3:4b");
        assert.equal(manifest.scenes[1]!.choreography, undefined);
        const expected =
          name === "agent"
            ? ["browser:api", "api:agent", "agent:api", "api:browser"]
            : ["gateway:queue", "queue:worker", "worker:database"];
        const edges = entry.choreography.objectAnimation.plan.events.map(
          (event) =>
            "from" in event ? event.from + ":" + event.to : event.type,
        );
        assert.deepEqual(edges, expected);
        await save(name + "-initial.json", frozen);

        // Cancel a claimed regeneration and exercise the real publication fence.
        stage = name + "-cancel-fence";
        const request = {
          expectedManifestId: manifest.id,
          sceneId: entry.scene.id,
          mode: "narration" as const,
        };
        const cancelled = await svc.submitMediaRegeneration(
          revisionId,
          request,
        );
        const job = await svc.queue.claim({
          workerId: "fp058-cancel",
          projectId,
          kinds: ["regenerate-media"],
          workflowOnly: true,
        });
        assert(job && job.id === cancelled.jobId);
        await svc.queue.requestCancel(job.id);
        let published = false;
        await assert.rejects(
          svc.queue.complete(leaseFor(job), async () => {
            published = true;
          }),
        );
        assert.equal(published, false);
        assert.equal(
          (await svc.queue.acknowledgeCancellation(leaseFor(job)))?.status,
          "cancelled",
        );
        assert.equal((await svc.get(revisionId)).manifestId, manifest.id);
        let current = frozen;
        if (name === "agent") {
          stage = name + "-real-regeneration";
          const regen = await svc.submitMediaRegeneration(revisionId, request);
          await runWorker(
            svc.queue,
            { "regenerate-media": handlers["regenerate-media"] },
            options,
          );
          assert.equal((await svc.queue.get(regen.jobId))?.status, "completed");
          const next = await svc.get(revisionId);
          assert(next.manifestId && next.manifestId !== manifest.id);
          const regenerated = await svc.lifecycle.getFrozen(next.manifestId);
          assert(regenerated);
          const changed = regenerated.manifest.scenes[0]!;
          assert(changed.choreography);
          assert.notEqual(changed.audioAssetId, entry.audioAssetId);
          assert.equal(
            changed.choreography.source.audioAssetId,
            changed.audioAssetId,
          );
          assert.deepEqual(regenerated.manifest.scenes[1], {
            ...manifest.scenes[1],
            startFrame: changed.durationInFrames,
          });
          assert.deepEqual(await svc.lifecycle.getFrozen(manifest.id), frozen);
          current = regenerated;
        }
        await save(name + "-before-browser.json", current);
        result.push({
          name,
          projectId,
          revisionId,
          manifestId: current.manifest.id,
          sceneId: entry.scene.id,
        });
      }
      await save("cases.json", result);
    } else if (mode === "verify") {
      const records = (await read(join(out, "cases.json"))) as {
        name: string;
        projectId: string;
        revisionId: string;
        manifestId: string;
        sceneId: string;
      }[];
      const results = [];
      const store = await LocalAssetStore.create(data);
      for (const record of records) {
        stage = record.name + "-browser-persistence";
        const before = await svc.lifecycle.getFrozen(record.manifestId);
        assert(before);
        const state = await svc.get(record.revisionId);
        assert(state.manifestId && state.manifestId !== record.manifestId);
        const saved = await svc.lifecycle.getFrozen(state.manifestId);
        assert(saved);
        const manifest = saved.manifest;
        const entry = manifest.scenes[0]!;
        const old = before.manifest.scenes[0]!;
        assert(entry.choreography && old.choreography);
        assert.equal(entry.choreography.origin, "creator");
        assert.equal(
          entry.choreography.cues.length,
          old.choreography.cues.length + 1,
        );
        assert.equal(entry.choreography.cues.at(-1)?.type, "highlight");
        assert.deepEqual(manifest.assets, before.manifest.assets);
        assert.deepEqual(manifest.scenes[1], before.manifest.scenes[1]);
        assert.deepEqual(
          manifest.scenes.map((item) => item.scene),
          state.revision.storyboard!.scenes,
        );
        assert.deepEqual(
          await svc.lifecycle.getFrozen(before.manifest.id),
          before,
        );
        await assert.rejects(
          svc.editCaptions(record.revisionId, {
            expectedManifestId: before.manifest.id,
            sceneId: record.sceneId,
            captions: old.captions,
          }),
        );
        const selected = selectNarratedRender(manifest, "burned-in");
        assert.equal(selected.compositionId, "FramePilot");
        const dir = join(out, record.name);
        await mkdir(join(dir, "public", "narration"), {
          recursive: true,
          mode: 0o700,
        });
        for (const asset of manifest.assets) {
          const loaded = await store.read(asset.id);
          assert.deepEqual(loaded.asset, asset);
          await writeFile(
            join(dir, "public", "narration", asset.id + ".wav"),
            loaded.bytes,
            { flag: "wx", mode: 0o600 },
          );
        }
        await save(record.name + "/render-props.json", {
          manifest: selected.manifest,
          captionMode: "burned-in",
        });
        await save(record.name + "/frozen.json", saved);
        results.push({
          name: record.name,
          manifestId: manifest.id,
          frames: manifest.durationInFrames,
          events: entry.choreography.objectAnimation.plan.events.length,
        });
      }
      await save("database-report.json", {
        passed: true,
        results,
        actualWorker: true,
        browserEditsPersisted: true,
        cancelledPublicationFenced: true,
      });
    } else throw Error("Unknown qualification phase.");
    console.log("FP-058 " + mode + " PASSED");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  // Avoid logging DB connection strings or untrusted provider output.
  console.error(
    "FP-058 stage failed:",
    stage,
    error instanceof Error ? error.name : "Unknown",
  );
  process.exitCode = 1;
});
