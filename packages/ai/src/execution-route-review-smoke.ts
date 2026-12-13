import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  APPROVED_LOCAL_MODEL,
  CreativeBriefSchema,
  ScriptSchema,
  StoryboardSchema,
} from "@framepilot/schemas";
import { OllamaProvider } from "./ollama.ts";
import { reviewExecutionRoutes } from "./execution-route-review.ts";

async function main() {
  const root = findWorkspaceRoot();
  if (process.argv.length !== 3)
    throw Error("Supply one retained storyboard-result.json path.");
  const source = resolve(root, process.argv[2]!);
  const dir = dirname(source);
  const bytes = readFileSync(source);
  const raw = JSON.parse(bytes.toString("utf8"));
  const brief = CreativeBriefSchema.parse(
    JSON.parse(readFileSync(join(dir, "brief.json"), "utf8")),
  );
  const scriptBytes = readFileSync(join(dir, "accepted-script.json"));
  const accepted = JSON.parse(scriptBytes.toString("utf8"));
  const script = ScriptSchema.parse(accepted.data);
  const replay = JSON.parse(
    readFileSync(join(dir, "script-replay.json"), "utf8"),
  );
  const outcome = JSON.parse(readFileSync(join(dir, "outcome.json"), "utf8"));
  const originalModel = JSON.parse(
    readFileSync(join(dir, "model.json"), "utf8"),
  );
  const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
  const board = StoryboardSchema.parse(raw.data);
  if (
    raw.model !== APPROVED_LOCAL_MODEL ||
    accepted.model !== APPROVED_LOCAL_MODEL ||
    replay.model !== APPROVED_LOCAL_MODEL ||
    replay.sha256 !== sha(scriptBytes) ||
    outcome.passed !== true ||
    outcome.scope !== "authoring-only" ||
    outcome.scriptReplay !== true ||
    outcome.manualCreativeEdits !== false ||
    originalModel.name !== APPROVED_LOCAL_MODEL ||
    typeof originalModel.digest !== "string" ||
    !isDeepStrictEqual(
      board.scenes.map(({ id, narration }) => ({ id, narration })),
      script.segments.map(({ id, narration }) => ({ id, narration })),
    )
  )
    throw Error(
      "Retained model, script fingerprint, authoring outcome or narration mismatch.",
    );
  mkdirSync(join(root, "tmp"), { recursive: true });
  const target = mkdtempSync(
    join(root, "tmp", "fp060-execution-route-review-"),
  );
  const save = (name: string, value: unknown) =>
    writeFileSync(join(target, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  console.log("Evidence: " + target);
  save("source.json", {
    source,
    storyboardSha256: sha(bytes),
    scriptSha256: sha(scriptBytes),
    model: originalModel,
  });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  try {
    const provider = new OllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: APPROVED_LOCAL_MODEL,
      timeoutMs: 180_000,
    });
    const model = (await provider.listModels(controller.signal)).find(
      (item) => item.name === APPROVED_LOCAL_MODEL,
    );
    if (!model || model.digest !== originalModel.digest)
      throw Error(
        "Retained local model digest mismatch; no download attempted.",
      );
    console.log(
      "Reviewing retained architecture routes (one bounded local request)",
    );
    const review = await reviewExecutionRoutes(
      provider,
      brief,
      board,
      controller.signal,
      (proposal) => save("model-proposal.json", proposal),
    );
    save("review.json", review);
    if (review.candidate) save("candidate-storyboard.json", review.candidate);
    save("outcome.json", {
      status: review.status,
      scope: "route-review-only",
      scriptReplay: true,
      manualCreativeEdits: false,
      measuredMedia: false,
      executionBinding: false,
      rendered: false,
      productionMutation: false,
    });
    console.log(
      "Route review: " +
        review.status +
        "; no editorial approval or measured execution claimed",
    );
    if (review.status === "blocked") process.exitCode = 1;
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "Unknown route review error";
    save("outcome.json", {
      status: "failed",
      scope: "route-review-only",
      detail,
      manualCreativeEdits: false,
      measuredMedia: false,
      rendered: false,
      productionMutation: false,
    });
    console.error(detail);
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", cancel);
    console.log("Evidence: " + target);
  }
}
void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Route review failed");
  process.exitCode = 1;
});
