import assert from "node:assert/strict";
import {
  CreativeBriefSchema,
  ObjectDiagramPropsSchema,
  StoryboardSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import boardInput from "../../../examples/storyboard.json" with { type: "json" };
import themeInput from "../../../examples/theme.json" with { type: "json" };
import agentInput from "../../../examples/object-diagram-agent.json" with { type: "json" };
import { WorkflowService, createPool, leaseFor, migrate } from "./index.ts";

async function main() {
  const role = process.env.FP056_TEST_ROLE ?? "";
  const url = new URL(process.env.FP056_DATABASE_URL ?? "");
  assert.match(role, /^fp056_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const pool = createPool(url.toString());
  try {
    const identity = await pool.query<{ name: string; role: string }>(
      "SELECT current_database() AS name,current_user AS role",
    );
    assert.deepEqual(identity.rows, [{ name: role, role }]);
    assert.deepEqual(
      await migrate(pool),
      Array.from({ length: 17 }, (_, i) => i + 1),
    );
    assert.deepEqual(await migrate(pool), []);
    const svc = new WorkflowService(pool);
    const brief = CreativeBriefSchema.parse(briefInput);
    const theme = ThemeSchema.parse(themeInput);
    const board = StoryboardSchema.parse(boardInput);
    const props = ObjectDiagramPropsSchema.parse(agentInput);
    const { projectId, revisionId } = await svc.create(
      "Semantic persistence fixture",
      brief,
      theme,
    );
    await svc.submit(revisionId, "generate-storyboard", 1);
    const generation = await svc.queue.claim({
      workerId: "semantic-diagram-smoke",
      projectId,
      kinds: ["generate-storyboard"],
      workflowOnly: true,
    });
    assert.ok(generation);
    await svc.queue.complete(
      leaseFor(generation),
      svc.generationCompletion(
        generation,
        board,
        { model: "fixture", promptVersion: "fixture" },
        { fixture: true },
      ),
    );
    const initial = await svc.get(revisionId);
    assert.equal(initial.editVersion, 2);
    const updated = StoryboardSchema.parse({
      ...board,
      scenes: board.scenes.map((scene) =>
        scene.type === "diagram" ? { ...scene, props } : scene,
      ),
    });
    const saved = await svc.lifecycle.editDraft(
      projectId,
      revisionId,
      2,
      brief,
      updated,
    );
    assert.equal(saved.editVersion, 3);
    assert.deepEqual(saved.revision.storyboard, updated);
    await assert.rejects(
      svc.lifecycle.editDraft(projectId, revisionId, 2, brief, board),
    );

    const reader = createPool(url.toString());
    try {
      const reloaded = await new WorkflowService(reader).get(revisionId);
      assert.equal(reloaded.editVersion, 3);
      assert.deepEqual(reloaded.revision.storyboard, updated);
    } finally {
      await reader.end();
    }

    const approved = await svc.approve(revisionId, 3);
    assert.equal(approved.revision.status, "approved");
    assert.deepEqual(approved.revision.storyboard, updated);
    await assert.rejects(
      svc.lifecycle.editDraft(
        projectId,
        revisionId,
        approved.editVersion,
        brief,
        board,
      ),
    );
    const fork = await svc.fork(revisionId);
    const draft = await svc.get(fork.revisionId);
    assert.deepEqual(draft.revision.storyboard, updated);
    assert.equal(draft.editVersion, 1);
    await svc.lifecycle.editDraft(projectId, fork.revisionId, 1, brief, board);
    assert.deepEqual(
      (await svc.get(revisionId)).revision.storyboard,
      updated,
    );
    assert.deepEqual(
      (await svc.get(fork.revisionId)).revision.storyboard,
      board,
    );
    console.log("FP-056 POSTGRES PERSISTENCE PASSED");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "Unknown";
  console.error("Semantic persistence failed:", name);
  process.exitCode = 1;
});
