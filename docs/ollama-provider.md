# Ollama provider (FP-004)

The shared `@framepilot/ai` package exposes an injectable HTTP adapter and a provider-independent typed interface. No automatic downloads, external AI fallback, executable code or raw prompt/response logging.

- GET /api/tags discovers local models; POST /api/chat requests non-streaming, schema-constrained JSON. POST /api/generate requests explicit model release.
- Requests have per-attempt timeouts and accept AbortSignal. Default generation timeout is 120 seconds, discovery uses the runtime diagnostic timeout. Optional maximum two attempts applies only to explicit HTTP 429/503 responses; default is one. Semantic repairs are implemented separately in FP-005; durable stage retries remain future work.
- Default generation: temperature 0, 2048 output-token ceiling, think=false, keep_alive=0. Model reasoning may still occur; separate thinking is discarded. Legacy closing think tags and full JSON code fences are handled, but arbitrary surrounding prose and incomplete JSON are rejected.
- Structural JSON Schema does not replace semantic Zod validation. Invalid responses are rejected and typed errors omit raw provider payloads. Prompt and response size limits are guardrails, not model context-window guarantees.
- One inference at a time is the intended worker policy for a 16 GiB Mac; this adapter does not enforce process-wide concurrency. Verified with native Ollama 0.40.18 / Qwen3 4B on 16 GiB ARM64 macOS: a two-segment script passed validation in 6.529 seconds, including 2.315 seconds model loading, 35.54 tokens/sec, one attempt. No reasoning stripping was required; ollama ps was empty afterward. Complex generation and sustained workload performance remain unverified.

## Local verification

Start native Ollama, confirm the configured model is installed, and from the repository root run:

```bash
ollama list
pnpm --filter @framepilot/ai smoke
ollama ps
```

The smoke command uses the root runtime configuration and actual `ScriptSchema` JSON Schema to generate two English script segments. It prints validated script JSON, model and available inference metrics, and fails nonzero on validation or provider errors. The smoke uses keep_alive=0; ollama ps should show no retained model after inference when there are no other clients. No real model test is run by the default mocked Vitest suite.

References: [chat](https://docs.ollama.com/api/chat), [model list](https://docs.ollama.com/api/tags), [generate](https://docs.ollama.com/api/generate).
