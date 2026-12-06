import assert from "node:assert/strict";
import { realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { StoryboardSchema, type VideoFormat } from "@framepilot/schemas";
import agent from "../../../examples/object-diagram-agent.json" with { type: "json" };
import distributed from "../../../examples/object-diagram-distributed.json" with { type: "json" };
import {
  AiError,
  applyObjectAnimationProposal,
  OBJECT_ANIMATION_PROMPT_VERSION,
  OllamaProvider,
  proposeObjectAnimation,
} from "./index.ts";

async function main() {
  const root = findWorkspaceRoot();
  const out = realpathSync(process.env.FP057_OUTPUT ?? "");
  assert.equal(dirname(out), realpathSync(resolve(root, "tmp")));
  assert.match(basename(out), /^fp057-slice6b-[a-zA-Z0-9_-]+$/);
  const save = (name: string, value: unknown) =>
    writeFileSync(
      join(out, name + ".json"),
      JSON.stringify(value, null, 2) + "\n",
      { flag: "wx" },
    );
  const provider = new OllamaProvider({
    baseUrl: "http://127.0.0.1:11434",
    model: "qwen3:4b",
    timeoutMs: 180_000,
  });
  const installed = (await provider.listModels()).find(
    (model) => model.name === "qwen3:4b",
  );
  assert.ok(installed?.digest, "Expected installed Qwen model digest");
  const landscape: VideoFormat = { width: 1920, height: 1080, fps: 30 };
  const portrait: VideoFormat = { width: 1080, height: 1920, fps: 30 };
  const cases = [
    {
      name: "agent",
      diagram: agent,
      format: landscape,
      narration:
        "The browser sends a request to the API gateway. The gateway forwards it to the agent. The agent returns its answer to the gateway, which sends the response back to the browser. Show each transfer in that order.",
      required: ["browser:api", "api:agent", "agent:api", "api:browser"],
    },
    {
      name: "distributed",
      diagram: distributed,
      format: portrait,
      narration:
        "The API gateway publishes an event to the queue. The queue delivers it to the worker. The worker writes the result to the database. Show each transfer in that order.",
      required: ["gateway:queue", "queue:worker", "worker:database"],
    },
  ];
  const outcomes = [];
  for (const item of cases) {
    const storyboard = StoryboardSchema.parse({
      schemaVersion: 1,
      title: item.diagram.title,
      themeId: "minimal-ink",
      format: item.format,
      scenes: [
        {
          id: "architecture",
          type: "diagram",
          narration: item.narration,
          estimatedDurationSec: 15,
          props: item.diagram,
        },
      ],
    });
    const durationInFrames = 450;
    const before = structuredClone(storyboard);
    console.error("Planning object animation:", item.name);
    try {
      const result = await proposeObjectAnimation(provider, {
        storyboard,
        sceneId: "architecture",
        durationInFrames,
      });
      assert.equal(result.model, "qwen3:4b");
      const applied = applyObjectAnimationProposal(
        storyboard,
        result.original,
        result.objectAnimation,
        durationInFrames,
      );
      assert.deepEqual(storyboard, before);
      assert.deepEqual(applied.scenes[0], {
        ...before.scenes[0],
        objectAnimation: result.objectAnimation,
      });
      const events = result.objectAnimation.plan.events;
      const packets = events
        .filter((event) => event.type === "packet")
        .sort((a, b) => a.startFrame - b.startFrame);
      const packetEdges = packets.map((event) => event.from + ":" + event.to);
      // A structurally valid but unrelated or unordered flow is not sufficient.
      let cursor = 0;
      let previousEnd = 0;
      for (const packet of packets) {
        if (
          packet.from + ":" + packet.to === item.required[cursor] &&
          packet.startFrame >= previousEnd
        ) {
          cursor++;
          previousEnd = packet.endFrame;
        }
      }
      const orderedCoverage = cursor === item.required.length;
      const relevantPackets = packetEdges.every((edge) =>
        item.required.includes(edge),
      );
      const record = {
        name: item.name,
        passed: orderedCoverage && relevantPackets,
        model: result.model,
        attempts: result.attempts,
        metrics: result.metrics,
        eventCount: events.length,
        packetEdges,
        requiredEdges: item.required,
        orderedCoverage,
        relevantPackets,
      };
      save("ai-" + item.name, { storyboard, result, applied, record });
      outcomes.push(record);
      console.log(JSON.stringify(record));
    } catch (error) {
      const record = {
        name: item.name,
        passed: false,
        code: error instanceof AiError ? error.code : "QUALIFICATION_ERROR",
        error: error instanceof Error ? error.message : "Unknown failure",
      };
      outcomes.push(record);
      console.log(JSON.stringify(record));
    }
  }
  const after = (await provider.listModels()).find(
    (model) => model.name === "qwen3:4b",
  );
  assert.equal(after?.digest, installed.digest, "Model digest changed");
  save("ai-report", {
    promptVersion: OBJECT_ANIMATION_PROMPT_VERSION,
    installed,
    actualProvider: true,
    syntheticGraphAndNarration: true,
    syntheticFallback: false,
    outcomes,
  });
  assert.ok(
    outcomes.every((item) => item.passed),
    "AI animation gate failed",
  );
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Qualification failed",
  );
  process.exitCode = 1;
});
