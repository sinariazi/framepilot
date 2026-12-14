import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { join, resolve, dirname } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  APPROVED_LOCAL_MODEL,
  CreativeBriefSchema,
  ScriptSchema,
  executionExampleReady,
  executionSceneIssue,
  executionStoryboardIssue,
} from "@framepilot/schemas";
import {
  AiError,
  OllamaProvider,
  generateDraft,
  generateStoryboard,
  type DraftOptions,
  type DraftAttemptRejection,
  type GenerationRequest,
  type GenerationResult,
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
  const detailedQueue = process.argv[2] === "--detailed-queue";
  const brief = CreativeBriefSchema.parse({
    schemaVersion: 1,
    topic: detailedQueue
      ? "How an asynchronous API accepts an email notification job before its worker finishes"
      : "How a profile service uses cache-aside for repeated database reads",
    audience: detailedQueue
      ? "Software developers and curious technology learners"
      : "Curious adult learners",
    tone: "educational",
    language: "en",
    targetDurationSec: 60,
    format: { width: 1920, height: 1080, fps: 30 },
    themeId: "midnight",
    visualSources: ["technical-artwork"],
  });
  const diagnosticLimit = 8;
  let inferenceRequests = 0;
  let stage: "script" | "storyboard" = "script";
  class EvidenceProvider extends OllamaProvider {
    override async generate<T>(
      request: GenerationRequest<T>,
    ): Promise<GenerationResult<T>> {
      if (inferenceRequests >= diagnosticLimit)
        throw new AiError(
          "INVALID_REQUEST",
          "Private authoring diagnostic request budget exhausted.",
        );
      const attempt = ++inferenceRequests;
      const name = "request-" + String(attempt).padStart(2, "0");
      save(name + "-config.json", {
        stage,
        maxTokens: request.maxTokens,
        contextTokens: request.contextTokens,
        think: request.think,
        maxAttempts: request.maxAttempts,
      });
      try {
        const result = await super.generate({
          ...request,
          onStructuredResponse: async (evidence) => {
            save(name + "-structured-response.json", evidence);
            await request.onStructuredResponse?.(evidence);
          },
        });
        // Provider/domain validation can pass before whole-board checks.
        // Retain the actual result even when the caller rejects its graph.
        save(name + "-provider-result.json", result);
        return result;
      } catch (error) {
        if (error instanceof AiError)
          save(name + "-provider-error.json", {
            code: error.code,
            completionReason: error.completionReason,
            detail: error.message,
          });
        throw error;
      }
    }
  }
  const provider = new EvidenceProvider({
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
    if (
      model?.digest !==
      "c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6"
    )
      throw Error("Approved installed model mismatch; no download attempted.");
    if ((await provider.listRunningModels(controller.signal)).length !== 0)
      throw Error("Another model is active.");
    save("model.json", model);
    const options: DraftOptions = {
      model: APPROVED_LOCAL_MODEL,
      signal: controller.signal,
      automaticPrivateProduction: !detailedQueue,
      executionPlanning: true,
      requireExecutionExample: true,
      onStage: (value) => {
        stage = value;
        console.log("Generating " + stage);
      },
      onScriptAccepted: (script) => save("accepted-script.json", script),
      onAttemptRejected: (rejection) => {
        rejections.push(rejection);
        console.log(JSON.stringify(rejection));
      },
    };
    let storyboard;
    let scriptReplay = false;
    if (process.argv.length === 4 && process.argv[2] === "--resume-script") {
      const path = resolve(root, process.argv[3]!);
      const bytes = readFileSync(path);
      const source = JSON.parse(bytes.toString("utf8"));
      const priorBrief = CreativeBriefSchema.parse(
        JSON.parse(readFileSync(join(dirname(path), "brief.json"), "utf8")),
      );
      if (
        !isDeepStrictEqual(priorBrief, brief) ||
        source.model !== APPROVED_LOCAL_MODEL
      )
        throw Error("Retained script brief or model mismatch.");
      const script = ScriptSchema.parse(source.data);
      save("script-replay.json", {
        path,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        model: source.model,
      });
      save("accepted-script.json", source);
      scriptReplay = true;
      const result = await generateStoryboard(provider, brief, script, {
        ...options,
        shortDraftVisuals: true,
      });
      save("storyboard-result.json", result);
      if (result.model !== APPROVED_LOCAL_MODEL)
        throw Error("Storyboard model mismatch.");
      storyboard = result.data;
    } else {
      if (
        process.argv.length !== 2 &&
        !(detailedQueue && process.argv.length === 3)
      )
        throw Error(
          "Expected no arguments, --detailed-queue, or --resume-script <accepted-script.json>",
        );
      const draft = await generateDraft(provider, brief, options);
      save("draft.json", draft);
      if (
        draft.generation.storyboard.model !== APPROVED_LOCAL_MODEL ||
        draft.generation.script.model !== APPROVED_LOCAL_MODEL
      )
        throw Error("Authoring model mismatch.");
      storyboard = draft.storyboard;
    }
    const eligibility = storyboard.scenes.map((scene, index) => ({
      sceneId: scene.id,
      issue: executionSceneIssue(storyboard.scenes, index) ?? null,
      exampleReady: executionExampleReady(storyboard.scenes, index),
    }));
    save("eligibility.json", eligibility);
    const issue = executionStoryboardIssue(storyboard.scenes);
    if (issue) throw Error("Authoring acceptance not satisfied.");
    const authoredExamples = storyboard.scenes.filter(
      (scene) => scene.type === "diagram" && scene.cacheExample !== undefined,
    ).length;
    const authoredQueueExamples = storyboard.scenes.filter(
      (scene) => scene.type === "diagram" && scene.queueExample !== undefined,
    ).length;
    const conceptualScenes = storyboard.scenes.filter(
      (scene) =>
        scene.type === "diagram" && scene.visualIntent === "conceptual-v1",
    ).length;
    if (
      !scriptReplay &&
      (authoredExamples !== (detailedQueue ? 0 : 1) ||
        authoredQueueExamples !== (detailedQueue ? 1 : 0) ||
        eligibility.filter((entry) => entry.exampleReady).length !== 1 ||
        conceptualScenes !== storyboard.scenes.length - 1)
    )
      throw Error(
        "Fresh qualification did not select the required canonical mechanism and conceptual remainder.",
      );
    save("outcome.json", {
      passed: true,
      scope: "authoring-only",
      inferenceRequests,
      diagnosticLimit,
      scriptReplay,
      detailedQueue,
      executionReadyExamples: eligibility.filter((entry) => entry.exampleReady)
        .length,
      authoredExamples,
      authoredQueueExamples,
      conceptualScenes,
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
      inferenceRequests,
      diagnosticLimit,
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
