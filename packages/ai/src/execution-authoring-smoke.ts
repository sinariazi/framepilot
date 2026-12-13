import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  APPROVED_LOCAL_MODEL,
  CreativeBriefSchema,
  executionExampleReady,
  executionSceneIssue,
  executionStoryboardIssue,
} from "@framepilot/schemas";
import {
  OllamaProvider,
  generateDraft,
  type DraftAttemptRejection,
} from "./index.ts";

// Engineering-only authoring qualification. Exactly the same short-draft
// generator and execution options as the isolated Fast production worker.
// No database, media, renderer, hosted provider, model download or activation.
async function main() {
  const root = findWorkspaceRoot();
  mkdirSync(join(root, "tmp"), { recursive: true });
  const target = mkdtempSync(join(root, "tmp", "fp060-execution-authoring-"));
  const save = (name: string, value: unknown) =>
    writeFileSync(join(target, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  console.log("Evidence: " + target);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  const brief = CreativeBriefSchema.parse({
    schemaVersion: 1,
    topic: "How a profile service uses cache-aside for repeated database reads",
    audience: "Curious adult learners",
    tone: "educational",
    language: "en",
    targetDurationSec: 60,
    format: { width: 1920, height: 1080, fps: 30 },
    themeId: "midnight",
    visualSources: ["technical-artwork"],
  });
  const provider = new OllamaProvider({
    baseUrl: "http://127.0.0.1:11434",
    model: APPROVED_LOCAL_MODEL,
    timeoutMs: 180_000,
  });
  const rejections: DraftAttemptRejection[] = [];
  save("brief.json", brief);
  try {
    const model = (await provider.listModels(controller.signal)).find(
      (item) => item.name === APPROVED_LOCAL_MODEL,
    );
    if (!model)
      throw Error(
        "Approved local model is not installed; no download attempted.",
      );
    save("model.json", model);
    const draft = await generateDraft(provider, brief, {
      model: APPROVED_LOCAL_MODEL,
      signal: controller.signal,
      automaticPrivateProduction: true,
      executionPlanning: true,
      requireExecutionExample: true,
      onStage: (stage) => console.log("Generating " + stage),
      onScriptAccepted: (script) => save("accepted-script.json", script),
      onAttemptRejected: (rejection) => {
        rejections.push(rejection);
        console.log(JSON.stringify(rejection));
      },
    });
    save("draft.json", draft);
    const eligibility = draft.storyboard.scenes.map((scene, index) => ({
      sceneId: scene.id,
      issue: executionSceneIssue(draft.storyboard.scenes, index) ?? null,
      exampleReady: executionExampleReady(draft.storyboard.scenes, index),
    }));
    save("eligibility.json", eligibility);
    const issue = executionStoryboardIssue(draft.storyboard.scenes);
    if (
      issue ||
      draft.generation.storyboard.model !== APPROVED_LOCAL_MODEL ||
      draft.generation.script.model !== APPROVED_LOCAL_MODEL
    )
      throw Error("Authoring acceptance not satisfied.");
    save("outcome.json", {
      passed: true,
      scope: "authoring-only",
      model: APPROVED_LOCAL_MODEL,
      measuredMedia: false,
      executionBinding: false,
      rendered: false,
      manualCreativeEdits: false,
    });
    console.log(
      "AUTHORING QUALIFIED; measured director and export remain unverified",
    );
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "Unknown authoring error";
    save("outcome.json", {
      passed: false,
      scope: "authoring-only",
      detail,
      measuredMedia: false,
      executionBinding: false,
      rendered: false,
      manualCreativeEdits: false,
    });
    console.error(detail);
    process.exitCode = 1;
  } finally {
    save("rejections.json", rejections);
    process.removeListener("SIGINT", cancel);
    console.log("Evidence: " + target);
  }
}
void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Authoring smoke failed",
  );
  process.exitCode = 1;
});
