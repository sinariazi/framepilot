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

## Repeated Qwen3 baseline — 2026-12-02

Maintainer collected at 3178723 with the same model digest, Ollama 0.40.19, Node 22.15.1, prompt 1.2.0, English, af_sarah and speed 1.0; original WAV durations identical to the first run. Model checksums matched, zero active production jobs before run, no loaded models before or after. Private evidence tmp/benchmarks/fp051-qwen3-repeat-MYxKAQBw. Full CI at df10ae0 (run 46905380118) succeeded; documentation formatting failure at 08342dd corrected by 3178723, whose CI was pending at review.

- Compound: 28/17/19 words; original 10399 ms, estimate 7056 ms, actual 9994 ms; rewrite 11787 ms, bounded. The selected text retained 100 euros, 10% annual compound interest, two years, 121 euros and no deposits/withdrawals. Pass in textual review.
- Procedure: 30/18/18 words; original 11689 ms, estimate 7013 ms, actual 7168 ms; rewrite 7142 ms, preferred. Selected text again says to test a backup in a separate environment and verify readability, but omits explicit restoration, trusted checksums and application-level readback. Needs revision.
- Qualifier: 13/19 words; original 6388 ms; rewrite 10788 ms, all six candidates rejected (13/13/12 words in each batch, required 14–19). No selected text or measured rewrite audio. SCHEMA_INVALID is the existing validation result.
- Concept: 15/22/19 words; original 5215 ms, estimate 6606 ms, actual 8254 ms; rewrite 11876 ms, bounded. Selected narration exactly matches first run; all-or-nothing transaction semantics retained. Pass.

Second run: 3/4 selected valid, 1/4 preferred, 10/17 valid individual candidates, seven provider calls, 41593 ms total and 10398.25 ms mean rewrite time. Correct measured direction 3/3 accepted or 3/4 total requests. Combined two runs: 7/8 selected valid, 2/8 preferred, 23/34 valid individual candidates, 6/7 accepted measured directions (6/8 total), 14 calls and 10368.25 ms mean rewrite time. The qualifier fixture produced ten rejected candidates of twelve across both runs; the first selected alternative shortened actual speech despite a valid expansion word count. The other three fixtures reproduced the principal timing behavior. Limited synthetic sample, not a population-wide reliability estimate.

Peak sampled model allocation 3181631242 bytes; peak Node RSS 118931456 bytes, 85 successful samples, zero sampling errors. macOS system-wide memory free percentage 64 to 52, swap used 9912.50 to 10381.56 MiB, total 11264 MiB unchanged, physical free storage 33 GiB unchanged. Model release not-loaded in all four cases. No causal inference or full host peak measurement. Do not select a larger model from these results. Compare a bounded, similarly sized or smaller local instruction-tuned candidate after a capacity check. Production default remains unchanged.

## Studio failure guidance

The durable queue exposes only coarse error codes; HANDLER_FAILED does not uniquely identify provider errors versus invalid narration candidates. Studio now identifies the failed correction and job ID, gives separate actionable branches for numeric candidate rejection, response validation, local provider failure and stale source/publication context, and recommends manual narration editing plus fresh measurement when repeated corrections fail. Existing worker logs contain narration.rewrite.attempt and scene.proposal.failed with job identity, phase, safe codes and candidate counts, not prompt or response bodies. Use these existing events to disambiguate; absence of retained logs does not prove a specific cause. No new failure code or migration, automatic retry, relaxed bound, or changed approval policy. Tests and actual browser/deployment verification pending.
