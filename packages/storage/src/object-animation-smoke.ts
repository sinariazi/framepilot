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
  const role = process.env.FP057_TEST_ROLE ?? "";
  const url = new URL(process.env.FP057_DATABASE_URL ?? "");
  assert.match(role, /^fp057_[a-f0-9]{16}$/);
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
      "Animation persistence fixture",
      brief,
      theme,
    );
    await svc.submit(revisionId, "generate-storyboard", 1);
    const generation = await svc.queue.claim({
      workerId: "object-animation-smoke",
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
        scene.type === "diagram"
          ? {
              ...scene,
              props,
              objectAnimation: {
                fps: board.format.fps,
                plan: {
                  animationVersion: 1,
                  durationInFrames: Math.round(
                    scene.estimatedDurationSec * board.format.fps,
                  ),
                  events: [
                    {
                      id: "request",
                      type: "packet",
                      from: "browser",
                      to: "api",
                      startFrame: 10,
                      endFrame: 40,
                    },
                    {
                      id: "response",
                      type: "packet",
                      from: "api",
                      to: "browser",
                      startFrame: 50,
                      endFrame: 80,
                    },
                  ],
                },
              },
            }
          : scene,
      ),
    });
    const animated = updated.scenes.find((scene) => scene.type === "diagram");
    assert.ok(animated?.objectAnimation);
    const invalid = {
      ...updated,
      scenes: updated.scenes.map((scene) =>
        scene.type === "diagram" && scene.objectAnimation
          ? {
              ...scene,
              objectAnimation: {
                ...scene.objectAnimation,
                plan: {
                  ...scene.objectAnimation.plan,
                  events: scene.objectAnimation.plan.events.map((event) => ({
                    ...event,
                    endFrame: 9999,
                  })),
                },
              },
            }
          : scene,
      ),
    };
    await assert.rejects(
      svc.lifecycle.editDraft(projectId, revisionId, 2, brief, invalid),
    );
    assert.equal((await svc.get(revisionId)).editVersion, 2);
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

    await assert.rejects(
      svc.submitSceneProposal(revisionId, {
        expectedVersion: 3,
        sceneId: animated.id,
        instructions: "Replace diagram",
      }),
      /Remove the explicit animation plan/,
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
    assert.deepEqual((await svc.get(revisionId)).revision.storyboard, updated);
    assert.deepEqual(
      (await svc.get(fork.revisionId)).revision.storyboard,
      board,
    );
    console.log("FP-057 POSTGRES PERSISTENCE PASSED");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "Unknown";
  console.error("Animation persistence failed:", name);
  process.exitCode = 1;
});
