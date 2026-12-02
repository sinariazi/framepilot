# FP-051 — Narration correction model benchmark

This experiment compares the existing production narration rewrite function without changing its prompt, bounds, retries, model defaults or durable workflow. It uses synthetic English content only and does not read .env, create projects, connect to PostgreSQL, submit jobs or modify production files.

## Protocol

Run on the existing Apple Silicon workstation using native Ollama and the existing native Kokoro environment. Finish active generation/render jobs first; prevent competing inference for the entire run. Confirm Ollama cloud features are disabled. Keep current containers and data intact; do not run a second worker. Check actual disk and memory pressure before testing. Do not automatically download models or increase concurrency. The first run should use the existing qwen3:4b baseline; select additional installed local tags after reviewing capacity. Compare identical fixtures/settings with at least two independent runs per model before making a configuration decision.

From the root:

```bash
ollama list
ollama ps
shasum -a 256 -c docs/model-checksums.sha256
pnpm --filter @framepilot/worker exec tsx src/narration-benchmark.ts qwen3:4b
```

The runner accepts one to three exact, distinct installed model tags, requires reported digests and no loaded models before inference, uses the loopback origin only, and executes cases/models sequentially. Original and selected proposed narration are synthesized with Sarah at 1.0x, with verified PCM durations; no WAVs are retained by the runner. The same original audio measurement is reused for every model in a run. Rejected requests and candidate telemetry are included, not silently retried. The existing provider may perform its bounded second repair call; no extra retries. A speech or infrastructure failure aborts the run. Cancellation or an incomplete run is not successful benchmark evidence; check model release before continuing.

Four fixtures cover aggressive shortening and expansion at the existing hard bounds, exact arithmetic/qualifiers, a procedure and a conceptual explanation. These are new synthetic fixtures, not a reconstruction of private production content. The final JSON includes synthetic source and selected output, installed model identity/digest, word counts, per-candidate directional outcomes, preferred-range selection, elapsed rewrite time, estimated and actual proposed audio duration and measured direction. Node RSS and Ollama reported loaded-model bytes are sampled every 500 ms during rewrite; these are sampled indicators, not peak host RAM, GPU allocation or total system memory. A null model measurement means no matching allocation was observed. Record macOS memory pressure and swap before/after, and monitor host resources during inference; separately identify any sampling gaps. No automatic semantic or factual certification: manually assess each selected text against its review criteria, including natural phrasing, preserved qualifiers/numbers and visual compatibility. Report rejection counts separately from accepted-but-bounded outcomes and measured timing direction.

The benchmark does not test final timeline/render duration or compare arbitrary unverified claims. Do not recommend a larger model or change production model configuration until actual comparable results and semantic review warrant it. Studio failure guidance is the next separate slice. Tests and actual native results pending.
