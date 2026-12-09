import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { CreativeBriefSchema } from "@framepilot/schemas";
import {
  AiError,
  DraftGenerationError,
  DOCUMENTARY_PROMPT_VERSION,
  DOCUMENTARY_SCRIPT_POLICY_VERSION,
  PROMPT_VERSION,
  benchmarkNextDocumentarySection,
  createAiProvider,
  generateDraft,
  proposeScene,
  type DraftOptions,
} from "./index.ts";

const FIXTURE = "fp059-generation-p7fzre9t";
const FIXTURE_HASH =
  "5c90eed2e7384b0ca3df5a425a48c5ed280d2af08b0d99b0988bd0794006667a";
const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");

function checkpoint(root: string): unknown {
  const dir = realpathSync(join(root, "tmp", FIXTURE));
  assert.equal(dirname(dir), realpathSync(join(root, "tmp")));
  assert.equal(basename(dir), FIXTURE);
  const sums = readFileSync(join(dir, "SHA256SUMS"));
  assert.equal(digest(sums), FIXTURE_HASH);
  const members = new Set<string>();
  for (const line of sums.toString("utf8").trim().split("\n")) {
    const match = /^([a-f0-9]{64})  ([a-zA-Z0-9._-]+)$/.exec(line);
    assert(match, "Unexpected evidence manifest entry.");
    const [, hash, name] = match;
    assert(name && name !== "." && name !== ".." && !members.has(name));
    const path = join(dir, name);
    assert.equal(realpathSync(path), path);
    assert.equal(digest(readFileSync(path)), hash);
    members.add(name);
  }
  assert(members.has("interrupted-generation.json"));
  const value = JSON.parse(
    readFileSync(join(dir, "interrupted-generation.json"), "utf8"),
  );
  assert.equal(value.kind, "documentary-checkpoint");
  assert.equal(value.data.sections.length, 2);
  return value.data;
}

async function main() {
  const [mode = "local", fixture = "section", ...extra] = process.argv.slice(2);
  assert.equal(
    mode,
    "local",
    "Hosted Qwen4 benchmark is retired; existing reports are historical evidence.",
  );
  assert(
    (fixture === "section" || fixture === "short") && extra.length === 0,
    "Usage: provider:benchmark local section|short",
  );
  const root = findWorkspaceRoot();
  const config = loadRuntimeConfig();
  const source = fixture !== "short" ? checkpoint(root) : undefined;
  if (process.env.FP061_VISUAL_RESUME_SHA256 !== undefined)
    throw new AiError("INVALID_REQUEST", "Historical visual resume is retired.");
  if (config.ollamaScope !== "loopback" || config.ollamaAccess.allowRemote)
    throw new AiError(
      "INVALID_REQUEST",
      "The local benchmark requires loopback Ollama with remote access disabled.",
    );
  mkdirSync(resolve(root, "tmp"), { recursive: true });
  const dir = mkdtempSync(join(root, "tmp", "fp061-benchmark-"));
  const journal = openSync(join(dir, "usage.jsonl"), "wx", 0o600);
  const save = (name: string, value: unknown) =>
    writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  let provider: ReturnType<typeof createAiProvider> | undefined;
  const model = config.ollamaModel;
  const rejections: unknown[] = [];
  let localModelDigest: string | undefined;
  const started = performance.now();
  try {
    provider = createAiProvider({ provider: "ollama", config });
    if (mode === "local") {
      const installed = (await provider.listModels(controller.signal)).find(
        (entry) => entry.name === model,
      );
      assert(
        installed?.digest && /^[a-f0-9]{64}$/.test(installed.digest),
        "The local candidate needs an installed model digest.",
      );
      localModelDigest = installed.digest;
    }
    const options: DraftOptions & { model: string } = {
      model,
      signal: controller.signal,
      finalStoryboardReasoningRepair: false,
      onScriptAccepted: (accepted) => {
        assert.equal(accepted.model, model);
        save("accepted-script.json", {
          schemaVersion: 1,
          fixture,
          fixtureSha256: fixture === "section" ? FIXTURE_HASH : undefined,
          model,
          provider: "ollama",
          localModelDigest,
          promptVersion:
            fixture === "section" ? DOCUMENTARY_PROMPT_VERSION : PROMPT_VERSION,
          scriptPolicyVersion:
            fixture === "section"
              ? DOCUMENTARY_SCRIPT_POLICY_VERSION
              : undefined,
          accepted,
          editorialApproval: false,
        });
      },
      onAttemptRejected: (rejection: unknown) => {
        rejections.push(rejection);
        console.error(JSON.stringify({ event: "attempt.rejected", rejection }));
      },
    };
    console.log("Evidence directory: " + dir);
    let result: unknown;
    if (fixture === "section") {
      result = await benchmarkNextDocumentarySection(provider, source, options);
    } else {
      const brief = CreativeBriefSchema.parse({
        schemaVersion: 1,
        topic:
          "How a browser sends a request to an API and receives a response",
        audience: "Beginner software engineers",
        tone: "educational",
        language: "en",
        targetDurationSec: 30,
        format: { width: 1920, height: 1080, fps: 30 },
        themeId: "minimal-ink",
      });
      const draft = await generateDraft(provider, brief, options);
      const proposal = await proposeScene(
        provider,
        {
          brief,
          storyboard: draft.storyboard,
          sceneId: draft.storyboard.scenes[0]!.id,
          instructions:
            "Make this scene concise and explain only its actual narration using accurate visual relationships.",
        },
        options,
      );
      result = { draft, proposal };
    }
    if (mode === "local") {
      const installed = (await provider.listModels(controller.signal)).find(
        (entry) => entry.name === model,
      );
      assert.equal(installed?.digest, localModelDigest);
    }
    controller.signal.throwIfAborted();
    save("result.json", result);
    save("report.json", {
      passed: true,
      finalStoryboardReasoningRepair: false,
      mode,
      model,
      fixture,
      fixtureSha256: fixture !== "short" ? FIXTURE_HASH : undefined,
      retainedSceneCount: 0,
      elapsedMs: Math.round(performance.now() - started),
      localModelDigest,
      rejections,
      persisted: false,
      editorialApproval: false,
    });
    console.log("FP-061 BOUNDED GENERATION BENCHMARK PASSED");
  } catch (error) {
    const failure =
      error instanceof AiError || error instanceof DraftGenerationError
        ? { code: error.code, detail: error.message.slice(0, 500) }
        : { code: "BENCHMARK_FAILED" };
    save("report.json", {
      passed: false,
      finalStoryboardReasoningRepair: false,
      mode,
      model,
      fixture,
      fixtureSha256: fixture !== "short" ? FIXTURE_HASH : undefined,
      retainedSceneCount: 0,
      failure,
      localModelDigest,
      elapsedMs: Math.round(performance.now() - started),
      rejections,
      persisted: false,
      editorialApproval: false,
    });
    console.error(JSON.stringify(failure));
    console.error("Evidence directory: " + dir);
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
    closeSync(journal);
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof AiError
      ? error.code + ": " + error.message
      : "Benchmark setup failed.",
  );
  process.exitCode = 1;
});
