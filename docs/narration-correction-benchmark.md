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

## First real Qwen3 baseline — 2026-12-02

Maintainer collected at df10ae0 on Darwin ARM64, Node 22.15.1, Ollama 0.40.19, qwen3:4b digest 359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7, installed size 2497293931 bytes. Prompt narration-rewrite-1.2.0, English, af_sarah, speed 1.0. All three media model checksums matched; no active production jobs before run, no loaded models before or after. Private evidence tmp/benchmarks/fp051-qwen3-PHILtEnW. Native source tests: 545/545 in 57 files, formatting/lint/typecheck/build passed, formatting commit df10ae0 pushed. Remote CI run 46905380118 was still in progress at review. No deployed image changed. Earlier preflight stopped before inference; exact cause unknown; corrected runner explicitly closes stdin for the Compose query.

| Fixture           | Original/target/selected words | Original/estimated/measured audio (ms) | Rewrite (ms) | Selected outcome               |
| ----------------- | ------------------------------ | -------------------------------------- | ------------ | ------------------------------ |
| compound-shorten  | 28/17/19                       | 10399/7056/9941                        | 10988        | Bounded; correct direction     |
| procedure-shorten | 30/18/19                       | 11689/7403/7744                        | 6088         | Preferred; correct direction   |
| qualifier-expand  | 13/19/14                       | 6388/6879/6026                         | 12201        | Bounded; wrong audio direction |
| concept-expand    | 15/22/19                       | 5215/6606/8254                         | 12076        | Bounded; correct direction     |

Four of four selected outputs within hard directional word bounds; one preferred, three bounded, none rejected at request level. Of 17 actual candidates, 13 bounded or preferred and four rejected (all in qualifier-expand); seven provider calls, including one single-call preferred result. Mean rewrite latency 10338.25 ms, median 11532 ms, total 41353 ms; excludes speech synthesis. Three of four actual measured audio directions matched. Proportional estimates differ from measured durations by +2885, +341, -853, +1648 ms (measured minus estimated). Written numerals in compound-shorten plausibly contribute to the difference; no isolated numeral experiment performed. Word counts are not guarantees of spoken duration; keep actual remeasurement authoritative.

Assistant textual review of the selected synthetic narration (not automated verification or listening):

- Compound: "Depositing 100 euros at 10% annual compound interest yields 121 euros after two years with no deposits or withdrawals." Correct arithmetic and conditions retained, with initial deposit implicit in the opening phrase; pass.
- Procedure: "Before using a backup, test it in a separate environment, compare files to trusted checksums, and verify data readability." Isolated testing and checksums retained, explicit restore and application-level readback weakened; needs revision despite preferred word count.
- Qualifier: "Correlation does not imply causation because other factors could affect both variables being measured." Core meaning and potential confounding retained, explicit alone qualifier omitted; pass with qualification, but actual expansion direction failed.
- Concept: "An atomic transaction ensures that all changes are committed together or rolled back entirely if it fails during execution." All-or-nothing semantics retained; pass.

Model release reported not-loaded after every fixture. Peak sampled Ollama loaded-model bytes 3181631242, peak sampled Node RSS 110755840 bytes; 85 successful sampling requests, zero errors. Host system-wide memory free percentage 38 to 53; swap used 7781.06 to 9992.50 MiB, allocated 8192 to 11264 MiB, physical free storage 36 to 33 GiB. Not peak physical RAM, and no causal attribution of swap growth to Ollama alone. No pressure trace or GPU allocation measurement. Repeat the unchanged baseline after reviewing resource conditions; do not download larger models yet. Separate model comparison and actionable Studio failure guidance remain pending. No new configuration or production retry/validation behavior authorized by this result.
