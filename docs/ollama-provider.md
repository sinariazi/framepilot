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

## FP-032 privacy boundary

FramePilot defaults to the native loopback Ollama origin. The Compose Studio/worker explicitly permit the exact Docker Desktop host alias host.docker.internal, without general LAN consent. Other origins require FRAMEPILOT_ALLOW_REMOTE_OLLAMA=1 and HTTPS. The same explicit opt-in permits recognizable cloud model tags, including per-request model selection. Credentials, paths, queries and fragments remain forbidden in endpoint configuration. These are operator settings, not project/user-editable prompt parameters; invalid settings fail closed. Restart affected services after changes. The adapter does not implement cloud authentication or guarantee compatibility with hosted structured-output APIs.

A local HTTP endpoint does not prove inference remains local: Ollama can forward cloud models or custom aliases upstream. To enforce local-only execution at the Ollama service, disable cloud features in its own settings (merge `"disable_ollama_cloud": true` into ~/.ollama/server.json, or set OLLAMA_NO_CLOUD=1 in the Ollama server process environment), restart Ollama and verify the cloud-disabled startup log. Do not put that setting only in FramePilot's .env and assume the native service receives it. See the [Ollama FAQ](https://github.com/ollama/ollama/blob/main/docs/faq.mdx#how-do-i-disable-ollamas-cloud-features). FramePilot cannot independently attest to the behavior of a configured server or its aliases. No automatic cloud fallback exists in FramePilot.

With remote access enabled, model discovery, release operations and inference go to the selected service. Inference can contain project briefs/topics, generated scripts, storyboard scene content and regeneration/correction instructions. Review the endpoint operator, retention and privacy terms before enabling it; HTTPS protects transport but does not guarantee confidentiality at the recipient. Do not submit private projects to an untrusted provider. No production remote request is necessary for verification: adapter tests use an injected mock fetch. Native local smoke with the installed local model and Compose acceptance are separate checks.
