import assert from "node:assert/strict";
import { writeFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  ScriptSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { generateStoryboard, OllamaProvider, PROMPT_VERSION } from "./index.ts";

async function main() {
  const root = findWorkspaceRoot();
  const out = realpathSync(process.env.FP056_OUTPUT ?? "");
  assert.equal(dirname(out), realpathSync(resolve(root, "tmp")));
  assert.match(basename(out), /^fp056-slice5b-[a-zA-Z0-9_-]+$/);
  let fixtureName = "";
  let attempt = 0;
  // Only synthetic fixture inference is recorded. No production prompts,
  // credentials, reasoning, HTTP headers or unrelated responses are retained.
  const diagnosticFetch: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    if (
      String(input) !== "http://127.0.0.1:11434/api/chat" ||
      !response.ok ||
      !response.body
    )
      return response;
    const reader = response.clone().body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 2 * 1024 * 1024) {
          void reader.cancel().catch(() => undefined);
          return response;
        }
        chunks.push(chunk.value);
      }
      const raw = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const content = raw.message?.content;
      if (typeof content === "string") {
        const path = join(out, fixtureName + "-attempt-" + ++attempt + ".json");
        writeFileSync(
          path,
          JSON.stringify(
            {
              fixture: fixtureName,
              model: raw.model,
              done: raw.done,
              doneReason: raw.done_reason,
              content,
            },
            null,
            2,
          ) + "\n",
          { flag: "wx" },
        );
      }
    } catch {
      // Preserve the adapter's normal error classification.
    } finally {
      reader.releaseLock();
    }
    return response;
  };
  const provider = new OllamaProvider({
    baseUrl: "http://127.0.0.1:11434",
    model: "qwen3:4b",
    timeoutMs: 180_000,
    fetchImpl: diagnosticFetch,
  });
  const models = await provider.listModels();
  const installed = models.find((model) => model.name === "qwen3:4b");
  assert.ok(installed?.digest, "Expected installed local Qwen model");
  const landscape: VideoFormat = { width: 1920, height: 1080, fps: 30 };
  const portrait: VideoFormat = { width: 1080, height: 1920, fps: 30 };
  const cases = [
    {
      name: "agent",
      format: landscape,
      title: "How an AI agent uses tools",
      segments: [
        {
          id: "request",
          heading: "Agent and tool",
          narration:
            "A browser sends a request to an AI agent. The agent calls a tool and stores the result in memory.",
        },
        {
          id: "response",
          heading: "Return the result",
          narration:
            "The agent uses that result to return a useful response to the browser.",
        },
      ],
    },
    {
      name: "distributed",
      format: portrait,
      title: "How an asynchronous system works",
      segments: [
        {
          id: "request",
          heading: "Queue and worker",
          narration:
            "An API puts a request into a queue. A server consumes the queued request and writes the result to a database.",
        },
        {
          id: "response",
          heading: "Decouple the work",
          narration:
            "The queue lets the API accept requests without waiting for the server to finish each task.",
        },
      ],
    },
  ];
  const outcomes = [];
  for (const item of cases) {
    fixtureName = item.name;
    attempt = 0;
    const brief = CreativeBriefSchema.parse({
      schemaVersion: 1,
      topic: item.title,
      audience: "Software engineering beginners",
      tone: "educational",
      language: "en",
      targetDurationSec: 15,
      format: item.format,
      themeId: "minimal-ink",
      instructions:
        "Use a semantic object diagram with objectVersion 1 for the request segment. Show the actual objects and directed relationships in the narration. Keep the second segment simple.",
    });
    const script = ScriptSchema.parse({
      schemaVersion: 1,
      title: item.title,
      language: "en",
      segments: item.segments,
    });
    try {
      console.error("Generating semantic plan:", item.name);
      const result = await generateStoryboard(provider, brief, script);
      assert.equal(result.model, "qwen3:4b");
      assert.deepEqual(
        result.data.scenes.map((scene) => [scene.id, scene.narration]),
        script.segments.map((segment) => [segment.id, segment.narration]),
      );
      const scene = result.data.scenes.find((entry) => entry.id === "request");
      const props =
        scene?.type === "diagram" && "objectVersion" in scene.props
          ? scene.props
          : undefined;
      const kinds = [...new Set(props?.nodes.map((node) => node.kind) ?? [])];
      const required =
        item.name === "agent"
          ? ["ai-agent", "tool"]
          : ["api", "queue", "database"];
      const passed =
        !!props &&
        required.every((kind) => kinds.some((value) => value === kind)) &&
        props.edges.length >= 1;
      const record = {
        name: item.name,
        passed,
        model: result.model,
        attempts: result.attempts,
        metrics: result.metrics,
        kinds,
        nodes: props?.nodes.length ?? 0,
        edges: props?.edges.length ?? 0,
      };
      outcomes.push(record);
      writeFileSync(
        join(out, "ai-" + item.name + ".json"),
        JSON.stringify({ brief, script, result, record }, null, 2) + "\n",
      );
      console.log(JSON.stringify(record));
    } catch (error) {
      const record = {
        name: item.name,
        passed: false,
        error: error instanceof Error ? error.message : "Unknown failure",
      };
      outcomes.push(record);
      console.log(JSON.stringify(record));
    }
  }
  writeFileSync(
    join(out, "ai-report.json"),
    JSON.stringify(
      {
        promptVersion: PROMPT_VERSION,
        installed,
        reviewedScriptInput: true,
        actualProvider: true,
        outcomes,
      },
      null,
      2,
    ) + "\n",
  );
  assert.ok(
    outcomes.every((item) => item.passed),
    "Semantic generation gate failed",
  );
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Qualification failed",
  );
  process.exitCode = 1;
});
