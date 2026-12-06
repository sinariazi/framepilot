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

const script = {
  schemaVersion: 1,
  title: "HTTP requests",
  language: "en",
  segments: [
    {
      id: "request",
      heading: "HTTP request",
      narration:
        "The browser prepares an HTTP request to ask the server for a resource, using a method and a target path.",
    },
    {
      id: "methods",
      heading: "GET versus POST",
      narration:
        "GET usually retrieves a representation, whereas POST submits data for processing; the server decides what each resource supports.",
    },
    {
      id: "response",
      heading: "Server response",
      narration:
        "The server processes the request and returns an HTTP response containing a status code, headers, and sometimes a body.",
    },
  ],
};

async function main() {
  const role = process.env.FP061_TEST_ROLE ?? "";
  const url = new URL(process.env.FP061_DATABASE_URL ?? "");
  assert.match(role, /^fp061_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const root = findWorkspaceRoot();
  const out = await realpath(process.env.FP061_TARGET ?? "");
  assert.equal(dirname(out), await realpath(resolve(root, "tmp")));
  assert.match(basename(out), /^fp061-integration-[a-zA-Z0-9_-]+$/);
  const config = loadRuntimeConfig();
  assert.equal(config.databaseUrl, url.toString());
  assert.equal(config.dataDir, join(out, "data"));
  assert.equal(process.env.AI_GATEWAY_API_KEY, "test-key-not-real");
  assert.equal(process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION, "1");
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
        "FP-061 hosted Studio fixture",
        CreativeBriefSchema.parse({
          schemaVersion: 1,
          topic: "HTTP requests and responses",
          audience: "Beginner software engineers",
          tone: "educational",
          language: "en",
          targetDurationSec: 30,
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
    assert.equal(before.generation.maxAttempts, 1);
    assert.equal(before.generationSelection?.provider, "vercel-ai-gateway");
    assert.equal(before.revision.storyboard, undefined);
    const queued = await service.getWorkflowJob(before.generation.id);
    assert(queued && queued.input.kind === "generate-storyboard");
    assert.deepEqual(
      queued.input.generationSelection,
      before.generationSelection,
    );
    assert.deepEqual(queued.input.generationSelection, {
      provider: "vercel-ai-gateway",
      model: "alibaba/qwen4-35b-a3b",
      upstream: "alibaba",
      authorized: true,
      budgetNanoUsd: 100_000_000,
      rates: {
        inputNanoUsd: 100,
        outputNanoUsd: 360,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
    });
    const journal = join(
      config.dataDir,
      "hosted-generation",
      queued.id + ".jsonl",
    );
    const events = async () =>
      (await readFile(journal, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    const calls: string[] = [];
    // Never delegate to global fetch: even an unexpected URL fails closed.
    globalThis.fetch = async (input, init) => {
      assert.equal(
        String(input),
        "https://ai-gateway.vercel.sh/v1/chat/completions",
      );
      assert.equal(
        new Headers(init?.headers).get("authorization"),
        "Bearer test-key-not-real",
      );
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, "alibaba/qwen4-35b-a3b");
      assert.deepEqual(body.providerOptions.gateway.only, ["alibaba"]);
      const reservation = (await events()).at(-1);
      assert.equal(reservation.event, "reserved");
      assert.equal(reservation.request, calls.length + 1);
      const system = body.messages[0].content as string;
      calls.push(
        system.startsWith("Create the properties of one ")
          ? "visual"
          : "script",
      );
      let data: unknown;
      if (calls.length === 1) {
        data = script;
      } else if (system.startsWith("Create the properties of one diagram")) {
        const selected = JSON.parse(body.messages[1].content).selected;
        const response = selected.id === "response";
        data = {
          objectVersion: 1,
          title: selected.heading,
          layout: "horizontal",
          nodes: [
            { id: "browser", label: "Browser", kind: "browser" },
            { id: "server", label: "Server", kind: "server" },
          ],
          groups: [],
          edges: [
            {
              from: response ? "server" : "browser",
              to: response ? "browser" : "server",
            },
          ],
          animation: "flow",
        };
      } else if (system.startsWith("Create the properties of one comparison")) {
        data = {
          title: "HTTP methods",
          left: {
            label: "GET",
            detail: "Retrieve a representation",
            symbol: "hub",
          },
          right: {
            label: "POST",
            detail: "Submit data for processing",
            symbol: "sequence",
          },
          animation: "reveal",
        };
      } else {
        throw new Error("Unexpected simulated request.");
      }
      return new Response(
        JSON.stringify({
          model: body.model,
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: JSON.stringify(data) },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 50 },
        }),
      );
    };
    const handlers = productionHandlers(service);
    await runWorker(
      service.queue,
      { "generate-storyboard": handlers["generate-storyboard"] },
      {
        workerId: "fp061-private-worker",
        projectId: project.projectId,
        workflowOnly: true,
        once: true,
        signal: new AbortController().signal,
      },
    );
    const after = await service.get(project.revisionId);
    assert.equal(after.generation?.status, "completed");
    assert.equal(after.generation?.attempt, 1);
    assert.deepEqual(after.generationSelection, before.generationSelection);
    assert.equal(after.provenance.model, "alibaba/qwen4-35b-a3b");
    assert.equal(after.revision.status, "draft");
    const board = StoryboardSchema.parse(after.revision.storyboard);
    assert.deepEqual(
      board.scenes.map(({ id, narration }) => ({ id, narration })),
      script.segments.map(({ id, narration }) => ({ id, narration })),
    );
    assert.deepEqual(
      board.scenes.map((scene) => scene.type),
      ["diagram", "comparison", "diagram"],
    );
    assert.deepEqual(calls, ["script", "visual", "visual", "visual"]);
    const journalEvents = await events();
    assert.equal(
      journalEvents.filter((event) => event.event === "reserved").length,
      4,
    );
    assert.equal(
      journalEvents.filter((event) => event.event === "settled").length,
      4,
    );
    assert.equal(
      journalEvents.filter((event) => event.event === "unknown").length,
      0,
    );
    assert.equal(journalEvents.at(-1).event, "generation-ready");
    assert(!JSON.stringify(journalEvents).includes("test-key-not-real"));
    await save("storyboard.json", board);
    await save("report.json", {
      passed: true,
      simulatedRequests: calls.length,
      realHostedRequests: 0,
      scenes: board.scenes.length,
      selection: after.generationSelection,
      usage: journalEvents.at(-1).usage,
      job: after.generation,
      editorialApproval: false,
    });
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  // Avoid printing connection strings or credential-bearing request headers.
  console.error(
    "FP-061 private worker failure:",
    error instanceof Error ? error.name : "Unknown",
  );
  process.exitCode = 1;
});
