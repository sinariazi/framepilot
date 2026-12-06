import assert from "node:assert/strict";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { WorkflowService, createPool, migrate } from "@framepilot/storage";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";
import themeInput from "../../../examples/theme.json" with { type: "json" };

const model = "qwen3:4b";
const digest = "a".repeat(64);
const profileId = "kokoro-af-sarah-en-us-1.0-fp059-v1";

async function main() {
  const role = process.env.FP059_TEST_ROLE ?? "";
  const url = new URL(process.env.FP059_DATABASE_URL ?? "");
  assert.match(role, /^fp059_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "fixture-db");
  assert.equal(url.port, "5432");
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const root = findWorkspaceRoot();
  const out = await realpath(process.env.FP059_TARGET ?? "");
  assert.equal(dirname(out), await realpath(resolve(root, "tmp")));
  assert.match(basename(out), /^fp059-pacing-integration-[a-zA-Z0-9_-]+$/);
  const config = loadRuntimeConfig();
  assert.equal(root, "/app");
  assert.equal(config.databaseUrl, url.toString());
  assert.equal(config.dataDir, join(out, "data"));
  assert.equal(process.env.AI_GATEWAY_API_KEY, "");
  assert.equal(process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION, "0");
  assert.equal(process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING, "1");
  assert.equal(process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA, "0");
  assert.equal(process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA, "0");
  assert.equal(config.ollamaBaseUrl, "http://127.0.0.1:1");
  assert.equal(config.ollamaModel, model);
  const save = (name: string, value: unknown) =>
    writeFile(join(out, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const pool = createPool(url.toString());
  const service = new WorkflowService(pool);
  try {
    assert.deepEqual(
      (
        await pool.query(
          "SELECT current_database() AS name,current_user AS role",
        )
      ).rows,
      [{ name: role, role }],
    );
    if (process.argv[2] === "seed") {
      assert.deepEqual(
        await migrate(pool),
        Array.from({ length: 17 }, (_, i) => i + 1),
      );
      const project = await service.create(
        "FP-059 calibrated documentary fixture",
        CreativeBriefSchema.parse({
          schemaVersion: 1,
          topic: "How computer systems work",
          audience: "Beginner software engineers",
          tone: "educational",
          language: "en",
          targetDurationSec: 900,
          format: { width: 1920, height: 1080, fps: 30 },
          themeId: "minimal-ink",
        }),
        ThemeSchema.parse(themeInput),
      );
      await save("project.json", project);
      return;
    }
    assert.equal(process.argv[2], "verify");
    const project = JSON.parse(
      await readFile(join(out, "project.json"), "utf8"),
    );
    const before = await service.get(project.revisionId);
    assert(before.generation && before.generation.status === "queued");
    assert.equal(before.generationSelection?.provider, "ollama");
    assert.equal(before.pacingProfileId, profileId);
    assert.equal(before.revision.storyboard, undefined);
    const queued = await service.getWorkflowJob(before.generation.id);
    assert(queued && queued.input.kind === "generate-storyboard");
    assert.deepEqual(
      queued.input.generationSelection,
      before.generationSelection,
    );
    assert.deepEqual(queued.input.generationSelection, { provider: "ollama" });
    assert.equal(queued.input.pacingProfileId, profileId);
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM jobs")).rows[0].n,
      1,
    );
    await save("queued-state.json", before);
    const calls: string[] = [];
    const checkpointSectionsObserved: number[] = [];
    let segments: { id: string; heading: string; narration: string }[] = [];
    let tags = 0;
    // Intercept every Worker fetch. No fallback to a real transport, no paid key.
    const simulatedFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "http://127.0.0.1:1/api/tags") {
        assert.equal(init?.method, "GET");
        tags++;
        return Response.json({ models: [{ name: model, digest }] });
      }
      assert.equal(url, "http://127.0.0.1:1/api/chat");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, model);
      assert.equal(body.stream, false);
      const message = String(body.messages.at(-1).content);
      let value: unknown;
      if (message.startsWith("{")) {
        assert.equal(calls.length, 0);
        const outline = JSON.parse(message);
        assert.equal(outline.sectionCount, 8);
        value = {
          title: "Computer systems",
          thesis: "Components cooperate through well-defined boundaries.",
          terminology: ["component", "boundary"],
          sections: Array.from({ length: 8 }, (_, index) => ({
            heading: "Heading " + index,
            objective: "Explain aspect " + index,
          })),
        };
        calls.push("outline");
      } else {
        const context = JSON.parse(
          message.split("Documentary context data: ")[1]!,
        );
        // The wire context uses one-based section numbers; the checkpoint
        // array and accepted request counts use zero-based section indices.
        const sectionNumber: unknown = context.sectionIndex;
        assert(
          typeof sectionNumber === "number" &&
            Number.isInteger(sectionNumber) &&
            sectionNumber >= 1 &&
            sectionNumber <= 8,
          "Fixture section number must be in 1..8",
        );
        const section = sectionNumber - 1;
        assert.equal(context.pacingProfileId, profileId, "Context profile");
        assert.equal(context.sectionCount, 8, "Context section count");
        assert.equal(context.visualPlanningVersion, "fp059-visual-v1");
        if (message.includes("Create exactly ")) {
          assert.equal(calls.length, section * 2 + 1, "Script request order");
          // Read the committed checkpoint through the actual DB, not a mock.
          const persisted = await service.get(project.revisionId);
          const checkpoint = persisted.generationResult as {
            kind: string;
            data: { pacingProfileId: string; sections: unknown[] };
          };
          assert.equal(checkpoint.kind, "documentary-checkpoint");
          assert.equal(checkpoint.data.pacingProfileId, profileId);
          assert.equal(
            checkpoint.data.sections.length,
            section,
            "Persisted checkpoint count",
          );
          checkpointSectionsObserved.push(section);
          segments = Array.from({ length: 8 }, (_, index) => ({
            id: "scene-" + index,
            heading: "Section " + section + " detail " + index,
            narration:
              "Section " +
              section +
              " detail " +
              index +
              " explores a distinct component. A clear interface keeps implementation separate so other parts can rely on predictable behavior over time." +
              " Its contract describes expected inputs, outputs, errors, and the responsibility of each participant.",
          }));
          value = {
            schemaVersion: 1,
            title: "Section " + section,
            language: "en",
            segments,
          };
          calls.push("script");
        } else {
          assert.equal(calls.length, section * 2 + 2, "Visual request order");
          value = {
            scenes: segments.map((segment) => ({
              id: segment.id,
              type: "typography",
              props: { headline: segment.heading, animation: "fade-up" },
            })),
          };
          calls.push("visual");
        }
      }
      return Response.json({
        model,
        done: true,
        done_reason: "stop",
        message: { role: "assistant", content: JSON.stringify(value) },
        prompt_eval_count: 100,
        eval_count: 200,
      });
    };
    globalThis.fetch = async (input, init) => {
      try {
        return await simulatedFetch(input, init);
      } catch (error) {
        // OllamaProvider translates transport exceptions into UNAVAILABLE.
        // Keep a bounded, credential-free diagnostic before that boundary.
        console.error(
          JSON.stringify({
            event: "fp059.fixture.transport.failure",
            requestCount: calls.length,
            discoveryCount: tags,
            observedCheckpointCounts: checkpointSectionsObserved,
            errorType: error instanceof Error ? error.name : "Unknown",
            ...(error instanceof assert.AssertionError
              ? { assertion: (error.stack ?? "").split("\n").slice(1, 4) }
              : {}),
          }),
        );
        throw error;
      }
    };
    const handlers = productionHandlers(service);
    // Inspect the last checkpoint after the real handler returns but before
    // runWorker atomically publishes the result.
    await runWorker(
      service.queue,
      {
        "generate-storyboard": async (context) => {
          const completion = await handlers["generate-storyboard"]!(context);
          const state = await service.get(project.revisionId);
          const checkpoint = state.generationResult as {
            kind: string;
            data: { pacingProfileId: string; sections: unknown[] };
          };
          assert.equal(checkpoint.kind, "documentary-checkpoint");
          assert.equal(checkpoint.data.pacingProfileId, profileId);
          assert.equal(checkpoint.data.sections.length, 8);
          checkpointSectionsObserved.push(8);
          await save("final-checkpoint.json", checkpoint);
          return completion;
        },
      },
      {
        workerId: "fp059-private-worker",
        projectId: project.projectId,
        workflowOnly: true,
        once: true,
        signal: new AbortController().signal,
      },
    );
    const after = await service.get(project.revisionId);
    // Retain the terminal state even if the Worker failed before publication.
    await save("terminal-state.json", after);
    assert.equal(
      after.generation?.status,
      "completed",
      "Worker terminal status",
    );
    assert.equal(after.generation?.attempt, 1);
    assert.equal(after.generation?.progress, 100);
    assert.equal(after.revision.status, "draft");
    assert.equal(after.pacingProfileId, profileId);
    assert.deepEqual(after.generationSelection, before.generationSelection);
    assert.equal(after.provenance.model, model);
    assert(
      after.provenance.promptVersion?.endsWith(
        "/fp059-visual-v1/fp059-pacing-v1",
      ),
    );
    const board = StoryboardSchema.parse(after.revision.storyboard);
    assert.equal(board.scenes.length, 64);
    assert.equal(board.scenes[0]?.id, "section-01-scene-01");
    assert.equal(board.scenes.at(-1)?.id, "section-08-scene-08");
    assert.equal(
      Math.round(
        board.scenes.reduce((n, scene) => n + scene.estimatedDurationSec, 0),
      ),
      900,
    );
    const result = after.generationResult as {
      documentary: {
        pacingProfile: { id: string; wordsPerMinute: number };
        sections: unknown[];
        modelDigest: string;
      };
      storyboard: unknown;
    };
    assert.deepEqual(result.storyboard, board);
    assert.deepEqual(
      (
        result.documentary as unknown as {
          visualPlanning: {
            version: string;
            types: Record<string, number>;
            editorialApproval: boolean;
          };
        }
      ).visualPlanning,
      {
        version: "fp059-visual-v1",
        types: { typography: 64 },
        flowDiagrams: 0,
        longestSameTypeRun: 64,
        semanticEquivalenceVerified: false,
        editorialApproval: false,
      },
    );
    assert.equal(result.documentary.pacingProfile.id, profileId);
    assert.equal(
      result.documentary.pacingProfile.wordsPerMinute,
      162.22523884841604,
    );
    assert.equal(result.documentary.modelDigest, digest);
    assert.equal(result.documentary.sections.length, 8);
    assert.deepEqual(
      checkpointSectionsObserved,
      Array.from({ length: 9 }, (_, i) => i),
    );
    assert.deepEqual(calls, [
      "outline",
      ...Array.from({ length: 8 }, () => ["script", "visual"]).flat(),
    ]);
    assert(tags > 0);
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM jobs")).rows[0].n,
      1,
    );
    await save("report.json", {
      passed: true,
      simulatedChatRequests: calls.length,
      simulatedDiscoveryRequests: tags,
      realHostedRequests: 0,
      realLocalModelRequests: 0,
      scenes: board.scenes.length,
      checkpointSectionsObserved,
      pacingProfileId: profileId,
      plannedDurationSeconds: 900,
      visualPlanningVersion: "fp059-visual-v1",
      editorialApproval: false,
      job: after.generation,
    });
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "FP-059 private worker failure:",
    error instanceof Error ? error.name : "Unknown",
  );
  process.exitCode = 1;
});
