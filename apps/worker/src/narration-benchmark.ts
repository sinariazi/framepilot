import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  AiError,
  OllamaProvider,
  NARRATION_REWRITE_PROMPT_VERSION,
  proposeNarrationRewrite,
  wordCount,
  type NarrationRewriteAttempt,
} from "@framepilot/ai";
import { KokoroSpeechProvider, inspectPcmWav } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  benchmarkCases,
  benchmarkInput,
} from "./narration-benchmark-fixtures.ts";

// Deliberately independent of .env, production storage, queue and worker startup.
async function main() {
  const models = process.argv.slice(2);
  if (
    !models.length ||
    models.length > 3 ||
    new Set(models).size !== models.length
  )
    throw new Error(
      "Supply one to three distinct installed local Ollama model tags.",
    );
  const root = findWorkspaceRoot();
  const modelDir = resolve(root, "models/kokoro");
  const speech = new KokoroSpeechProvider({
    pythonPath: resolve(modelDir, ".venv/bin/python"),
    scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
    modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
    voicesPath: resolve(modelDir, "voices-v1.0.bin"),
  });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  const makeProvider = (model: string) =>
    new OllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      model,
      timeoutMs: 120000,
    });
  const providers = models.map(makeProvider);
  const discovery = providers[0]!;
  const signal = controller.signal;
  const voice = { language: "en", voiceId: "af_sarah", speed: 1 };
  const results: object[] = [];
  try {
    const installed = await discovery.listModels(signal);
    const identities = models.map((name) => {
      const model = installed.find((entry) => entry.name === name);
      if (!model?.digest)
        throw new Error(
          "Requested model is absent or has no reported digest: " + name,
        );
      return model;
    });
    if ((await discovery.listRunningModels(signal)).length)
      throw new Error(
        "Stop other inference and allow all Ollama models to unload before benchmarking.",
      );
    for (const fixture of benchmarkCases) {
      signal.throwIfAborted();
      const originalAudio = inspectPcmWav(
        (await speech.synthesize({ ...voice, text: fixture.narration, signal }))
          .bytes,
      );
      const input = benchmarkInput(fixture, originalAudio.durationMs);
      for (const [index, provider] of providers.entries()) {
        signal.throwIfAborted();
        const model = identities[index]!;
        if ((await discovery.listRunningModels(signal)).length)
          throw new Error(
            "A model is already loaded; stop competing inference before continuing.",
          );
        console.error("Benchmark:", fixture.id, model.name);
        const attempts: NarrationRewriteAttempt[] = [];
        const started = performance.now();
        let peakNodeRssBytes = process.memoryUsage().rss;
        let peakReportedModelBytes: number | null = null;
        let samples = 0;
        let samplingErrors = 0;
        const sampling = new AbortController();
        const sampler = (async () => {
          while (!sampling.signal.aborted) {
            peakNodeRssBytes = Math.max(
              peakNodeRssBytes,
              process.memoryUsage().rss,
            );
            try {
              const running = await provider.listRunningModels(
                AbortSignal.any([signal, sampling.signal]),
              );
              const selected = running.find(
                (entry) => entry.name === model.name,
              );
              if (selected?.sizeBytes !== undefined)
                peakReportedModelBytes = Math.max(
                  peakReportedModelBytes ?? 0,
                  selected.sizeBytes,
                );
              samples++;
            } catch {
              if (!sampling.signal.aborted && !signal.aborted) samplingErrors++;
            }
            await sleep(500, undefined, { signal: sampling.signal }).catch(
              () => undefined,
            );
          }
        })();
        let rewrite:
          Awaited<ReturnType<typeof proposeNarrationRewrite>> | undefined;
        let failureCode: string | null = null;
        try {
          rewrite = await proposeNarrationRewrite(provider, input, {
            signal,
            model: model.name,
            onAttempt: (event) => attempts.push(event),
          });
        } catch (error) {
          if (
            !(error instanceof AiError) ||
            signal.aborted ||
            error.code === "ABORTED"
          )
            throw error;
          failureCode = error.code;
        } finally {
          sampling.abort();
          await sampler;
        }
        const rewriteMs = Math.round(performance.now() - started);
        // Keep the normal provider release policy; do not unload unrelated models.
        const release = await provider.releaseIfRunning(signal);
        if (
          release === "unconfirmed" ||
          (await discovery.listRunningModels(signal)).length
        )
          throw new Error(
            "Model release not confirmed; stop before synthesis or the next model.",
          );
        const common = {
          fixture: fixture.id,
          model,
          direction: fixture.direction,
          original: fixture.narration,
          reviewCriteria: fixture.review,
          originalWords: wordCount(fixture.narration, "en"),
          targetWords: input.targetWords,
          originalAudioMs: originalAudio.durationMs,
          rewriteMs,
          attempts,
          memory: {
            peakNodeRssBytes,
            peakReportedModelBytes,
            samples,
            samplingErrors,
          },
          release,
        };
        if (!rewrite) {
          results.push({ ...common, outcome: "rejected", failureCode });
          continue;
        }
        const proposedAudio = inspectPcmWav(
          (
            await speech.synthesize({
              ...voice,
              text: rewrite.proposed.narration,
              signal,
            })
          ).bytes,
        );
        results.push({
          ...common,
          outcome: rewrite.withinWordTarget ? "preferred" : "bounded",
          proposed: rewrite.proposed.narration,
          proposedWords: rewrite.proposedWords,
          estimatedAudioMs: rewrite.estimatedAudioMs,
          measuredAudioMs: proposedAudio.durationMs,
          measuredDirectionMatches:
            fixture.direction === "shorten"
              ? proposedAudio.durationMs < originalAudio.durationMs
              : proposedAudio.durationMs > originalAudio.durationMs,
          semanticReview: "pending",
        });
      }
    }
    console.log(
      JSON.stringify(
        {
          status: "collected",
          promptVersion: NARRATION_REWRITE_PROMPT_VERSION,
          platform: process.platform,
          architecture: process.arch,
          node: process.version,
          voice,
          models: identities,
          results,
        },
        null,
        2,
      ),
    );
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Benchmark failed.");
  process.exitCode = 1;
});
