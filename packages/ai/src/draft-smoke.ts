import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadRuntimeConfig, findWorkspaceRoot } from "@framepilot/runtime";
import {
  AiError,
  DraftGenerationError,
  OllamaProvider,
  generateDraft,
} from "./index.ts";

async function main() {
  const config = loadRuntimeConfig();
  const root = findWorkspaceRoot();
  const briefPath = resolve(
    root,
    process.argv[2] ?? "examples/creative-brief.json",
  );
  const brief: unknown = JSON.parse(readFileSync(briefPath, "utf8"));
  const provider = new OllamaProvider({
    baseUrl: config.ollamaBaseUrl,
    access: config.ollamaAccess,
    model: config.ollamaModel,
    timeoutMs: config.inferenceTimeoutMs,
    discoveryTimeoutMs: config.diagnosticTimeoutMs,
  });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  try {
    const draft = await generateDraft(provider, brief, {
      signal: controller.signal,
      model: config.ollamaModel,
      onStage: (stage) => console.error("Generating " + stage + "..."),
    });
    console.log(JSON.stringify(draft, null, 2));
  } finally {
    process.removeListener("SIGINT", cancel);
  }
}
main().catch((error: unknown) => {
  if (error instanceof DraftGenerationError)
    console.error(
      error.code + " (" + error.attempts + " attempt(s)): " + error.message,
    );
  else if (error instanceof AiError)
    console.error(error.code + ": " + error.message);
  else
    console.error(
      "Draft smoke failed. Check the brief file and runtime configuration.",
    );
  process.exitCode = 1;
});
