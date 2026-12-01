import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { CreativeBriefSchema, StoryboardSchema } from "@framepilot/schemas";
import { OllamaProvider, AiError } from "./index.ts";
import { proposeScene, applySceneProposal } from "./scene-proposal.ts";
async function main() {
  const root = findWorkspaceRoot(),
    config = loadRuntimeConfig();
  const brief = CreativeBriefSchema.parse(
    JSON.parse(
      await readFile(resolve(root, "examples", "creative-brief.json"), "utf8"),
    ),
  );
  const storyboard = StoryboardSchema.parse(
    JSON.parse(
      await readFile(resolve(root, "examples", "storyboard.json"), "utf8"),
    ),
  );
  const snapshot = structuredClone(storyboard);
  const provider = new OllamaProvider({
    baseUrl: config.ollamaBaseUrl,
    access: config.ollamaAccess,
    model: config.ollamaModel,
    timeoutMs: config.inferenceTimeoutMs,
    discoveryTimeoutMs: config.diagnosticTimeoutMs,
  });
  const controller = new AbortController(),
    cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  try {
    const proposal = await proposeScene(
      provider,
      {
        brief,
        storyboard,
        sceneId: "character",
        instructions:
          "Replace this character scene with a simple typography scene. Use the headline Small steps, lasting habits. Rewrite the narration as one natural concise sentence.",
      },
      { model: config.ollamaModel, signal: controller.signal },
    );
    assert.deepEqual(storyboard, snapshot);
    const preview = applySceneProposal(
      storyboard,
      proposal.original,
      proposal.proposed,
    );
    assert.deepEqual(
      preview.scenes.map((scene) => scene.id),
      storyboard.scenes.map((scene) => scene.id),
    );
    assert.deepEqual(
      preview.scenes.filter((s) => s.id !== "character"),
      storyboard.scenes.filter((s) => s.id !== "character"),
    );
    assert.equal(
      proposal.proposed.estimatedDurationSec,
      proposal.original.estimatedDurationSec,
    );
    assert.notDeepEqual(proposal.proposed, proposal.original);
    console.log(
      JSON.stringify(
        {
          status: "verified",
          ...proposal,
          selectedSceneOnly: true,
          stableIdentity: true,
          stableDuration: true,
          unchangedSource: true,
          persisted: false,
        },
        null,
        2,
      ),
    );
  } finally {
    process.removeListener("SIGINT", cancel);
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof AiError
      ? error.code + ": " + error.message
      : "Scene proposal smoke failed. Check local model and fixture.",
  );
  process.exitCode = 1;
});
