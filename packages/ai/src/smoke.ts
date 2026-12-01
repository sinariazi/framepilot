import { loadRuntimeConfig } from "@framepilot/runtime";
import { getScriptJsonSchema, ScriptSchema } from "@framepilot/schemas";
import { AiError, OllamaProvider } from "./index.ts";

async function main() {
  const config = loadRuntimeConfig();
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
    const models = await provider.listModels(controller.signal);
    if (!models.some((model) => model.name === config.ollamaModel))
      throw new AiError(
        "MODEL_NOT_FOUND",
        "Configured model is not installed. Check ollama list.",
      );
    const schema = getScriptJsonSchema();
    const result = await provider.generate({
      messages: [
        {
          role: "system",
          content:
            "Return only one JSON object matching the provided JSON Schema. No markdown or commentary.",
        },
        {
          role: "user",
          content:
            "Write a very short English educational script titled Small Steps with exactly two segments. Use schemaVersion 1, language en, IDs intro and conclusion, headings, and one short narration sentence each. JSON Schema: " +
            JSON.stringify(schema),
        },
      ],
      jsonSchema: schema,
      validator: ScriptSchema,
      maxTokens: 1024,
      signal: controller.signal,
      keepAlive: 0,
    });
    if (result.data.segments.length !== 2 || result.data.language !== "en")
      throw new AiError(
        "SCHEMA_INVALID",
        "Smoke result did not follow the requested segment count or language.",
      );
    console.log(
      JSON.stringify(
        {
          status: "passed",
          model: result.model,
          metrics: result.metrics,
          script: result.data,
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
      : "Smoke test failed. Check runtime configuration.",
  );
  process.exitCode = 1;
});
