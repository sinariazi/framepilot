import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { lstat, mkdir, readdir, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { LocalAssetStore } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { ChannelProfileV1Schema, StoryboardSchema } from "@framepilot/schemas";
import {
  ChannelNarrationBindingRepository,
  ChannelProfileRepository,
  createPool,
  migrate,
  WorkflowService,
} from "@framepilot/storage";
import systemsBase from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanBase from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import systemsCinematic from "../../../examples/channel-systems-of-tomorrow-cinematic.json" with { type: "json" };
import humanCinematic from "../../../examples/channel-the-human-paradox-cinematic.json" with { type: "json" };
import { createLocalChannelNarrationProducer } from "./channel-narration-producer.ts";
import { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";
import { editorialBenchmarkVideos } from "./channel-editorial-benchmark-fixtures.ts";

// The reference uses existing screenplay text for a controlled comparison.
// Deliberately project ONLY text and scene identifiers: no layout, camera,
// roster, action, state, annotation or previous authored plan is consumed.
const screenplays = editorialBenchmarkVideos.map(({ id, title, scenes }) => ({
  id,
  title,
  scenes: scenes.map(({ id, title, cues }) => ({
    id,
    title,
    narration: cues.map(({ text }) => text).join(" "),
  })),
}));

async function main() {
  assert.deepEqual(process.argv.slice(2), ["--prepare-local-narration"]);
  const role = process.env.FP060_TEST_ROLE ?? "";
  const url = new URL(process.env.FP060_TEST_DATABASE_URL ?? "");
  assert.match(role, /^fp060_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(process.env.FP060_REFERENCE_PREP_TARGET ?? "");
  assert.equal(dirname(out), tmp);
  assert.match(basename(out), /^fp060-reference-preparation-[A-Za-z0-9_-]+$/);
  const stat = await lstat(out);
  assert(stat.isDirectory() && (stat.mode & 0o077) === 0);
  assert(!process.getuid || stat.uid === process.getuid());
  assert.deepEqual(await readdir(out), []);
  const key = randomBytes(32);
  const receipts = join(out, "receipts");
  const save = (name: string, value: unknown) =>
    writeFile(join(out, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const pool = createPool(url.toString());
  try {
    assert.deepEqual(
      (
        await pool.query(
          "SELECT current_database() AS name,current_user AS role",
        )
      ).rows,
      [{ name: role, role }],
    );
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1",
        )
      ).rowCount,
      0,
    );
    assert.deepEqual(
      await migrate(pool),
      Array.from({ length: 22 }, (_, i) => i + 1),
    );
    await writeFile(join(out, "private-receipt.key"), key, {
      flag: "wx",
      mode: 0o600,
    });
    await mkdir(receipts, { mode: 0o700 });
    const store = await LocalAssetStore.create(join(out, "isolated-store"));
    const producer = createLocalChannelNarrationProducer(root, store, "ffmpeg");
    const profiles = new ChannelProfileRepository(pool);
    const boards = new ChannelNarrationBindingRepository(pool);
    const workflow = new WorkflowService(pool);
    const narration = createChannelNarrationWorkflow(
      boards,
      producer,
      receipts,
      key,
    );
    const results = [];
    const format = { width: 1920, height: 1080, fps: 30 };
    for (const [i, screenplay] of screenplays.entries()) {
      const first = ChannelProfileV1Schema.parse(
        i === 0 ? systemsBase : humanBase,
      );
      const third = ChannelProfileV1Schema.parse(
        i === 0 ? systemsCinematic : humanCinematic,
      );
      assert.equal(first.theme.id, screenplay.id);
      assert.equal(third.theme.id, screenplay.id);
      // Reconstruct the previously authored version-2 cinematic profile
      // in this fresh isolated database before appending exact version 3.
      const second = ChannelProfileV1Schema.parse({
        ...first,
        revision: 2,
        channel: {
          ...first.channel,
          visual: {
            ...first.channel.visual,
            editorialPack: {
              version: 1,
              allowedAssets:
                i === 0 ? ["ai-agent", "tool"] : ["laptop", "phone"],
              allowedWorlds: [
                i === 0 ? "system-workspace-v1" : "illustrated-study-v1",
              ],
            },
          },
        },
      });
      await profiles.create(first);
      await profiles.append(second, 1);
      const stored = await profiles.append(third, 2);
      const created = await workflow.createChannelDraft(
        screenplay.title,
        {
          profile: { presetId: third.theme.id, presetVersion: third.revision },
          topic: screenplay.title,
          kind: "short",
          format,
          targetDurationSec: 75,
        },
        stored.sha256,
      );
      const scope = {
        projectId: created.projectId,
        revisionId: created.revisionId,
      };
      const storyboard = StoryboardSchema.parse({
        schemaVersion: 1,
        title: screenplay.title,
        themeId: third.theme.id,
        format,
        scenes: screenplay.scenes.map(({ id, title, narration }) => ({
          id,
          type: "typography",
          estimatedDurationSec: 25,
          narration,
          props: { headline: title, animation: "fade-up" },
        })),
      });
      const snapshot = await boards.freezeStoryboard(scope, storyboard);
      const scenes = [];
      let frames = 0;
      for (const scene of storyboard.scenes) {
        const signal = AbortSignal.timeout(600000);
        console.log(
          "Preparing local measured narration:",
          screenplay.id,
          scene.id,
        );
        const issued = await producer.issue(
          snapshot.revision,
          snapshot.profile,
          snapshot.profileSha256,
          scene.id,
          signal,
        );
        const sha256 = await producer.persist(
          issued.handle,
          receipts,
          key,
          signal,
        );
        const bound = await narration.bind(
          { ...scope, sceneId: scene.id },
          sha256,
          signal,
        );
        assert.equal(bound.sha256, sha256);
        assert.deepEqual(
          await narration.get({ ...scope, sceneId: scene.id }, sha256, signal),
          bound,
        );
        const source = bound.receipt.source;
        assert(
          source.captions.length >= 2 && source.captions.length <= 12,
          "Caption count outside director coverage.",
        );
        assert(
          source.captions.every(({ text }) => text.length <= 120),
          "Caption exceeds burned-in readability bound.",
        );
        scenes.push({
          sceneId: scene.id,
          narrationReceiptSha256: sha256,
          frames: source.durationInFrames,
          captions: source.captions.length,
          audioSha256: source.audioSha256,
        });
        frames += source.durationInFrames;
      }
      const seconds = frames / format.fps;
      assert(
        seconds >= 60 && seconds <= 90,
        "Measured duration outside 60–90 seconds.",
      );
      results.push({
        channel: screenplay.id,
        title: screenplay.title,
        scope,
        profileSha256: snapshot.profileSha256,
        revisionSha256: snapshot.revisionSha256,
        frames,
        seconds,
        scenes,
      });
    }
    const counts = (
      await pool.query(
        "SELECT (SELECT count(*)::int FROM channel_storyboards) AS storyboards, (SELECT count(*)::int FROM channel_narration_bindings) AS bindings, (SELECT count(*)::int FROM jobs) AS jobs, (SELECT count(*)::int FROM exports) AS exports",
      )
    ).rows[0];
    assert.deepEqual(counts, {
      storyboards: 2,
      bindings: 6,
      jobs: 0,
      exports: 0,
    });
    const report = {
      status: "narration-prepared",
      source: "existing narration-only screenplay",
      databaseScope: "isolated",
      newHostedRequests: 0,
      productionChanges: false,
      editorialApproval: false,
      results,
      ...counts,
    };
    await save("preparation-report.json", report);
    console.log(JSON.stringify(report));
  } finally {
    key.fill(0);
    await pool.end();
  }
}
main().catch((error: unknown) => {
  // Never emit database connection strings or provider credentials.
  console.error(
    "Reference preparation failed:",
    error instanceof Error ? error.name : "unknown",
    error instanceof assert.AssertionError
      ? error.message
      : "See private host diagnostics.",
  );
  process.exitCode = 1;
});
