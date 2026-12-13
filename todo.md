# FramePilot — active delivery roadmap

Updated: 2026-12-13. **One active objective: produce an automatic, publishable reference video with the existing pipeline.**

This is the sole execution queue. The earlier 76 KB tracker, its completed task IDs, all qualification evidence, release/backup history and superseded plans remain in the [frozen tracker](https://github.com/sinariazi/framepilot/blob/42f8bb13c0c8ddf05d51cf8b73cd798a76026ff4/todo.md). Do not copy its completed or obsolete steps back into the queue.

## Current work — execute in order

| Gate | Deliverable | Acceptance |
| --- | --- | --- |
| 1 — complete | Consolidated FP-060 source candidate | Qualified at `88963fdc`: 2,042 passed, 2 skipped across 181 suites before the test-only type narrowing; corrected spatial suite 19/19, formatting, workspace/E2E typecheck and lint passed afterward. |
| 2 — passed for first isolated reference | Make room for one isolated candidate and render | Existing storage procedure; at least 20 GiB physical free after projected scratch, candidate-specific higher build floor if required, at most 6144 MiB swap for heavy builds. Preserve live DB/media, catalog, model, rollback images and backups. Inventory first, remove only verified disposable artifacts. |
| 3 — engineering complete; editorial active | Review actual technical and psychology references | Both fresh one-submission runs passed on the frozen `d1e40de6` image pair. Inspect the two exact exported videos and manifests for factual accuracy, composition, narration, captions, continuity and channel style. No repeated generation or source checks unless a demonstrated defect requires them. Landscape/portrait presentation remains an editorial acceptance requirement. |
| 4 — FP-040/FP-041/FP-060 publication and repeatability | Finish the publication package and prove production on different topics | Existing audio/mastering, captions, rights/source review, title/description, thumbnail and independently edited Shorts. Once style is accepted, prove two further distinct topics per channel (three total), including one longer modular video. Measure cost, wall time, scratch use and review effort. |
| 5 — FP-063/FP-043 controlled release | Activate the exact accepted private runtime and prepare first publication | Separate owner authorization; required security, backup/restore and rollback checks scoped to the actual release delta. Reuse valid exact-image evidence, not stale or unrelated checks. Explicit human approval before external publication. |

Gates are sequential; do not start a parallel research or animation roadmap. If gate 3 reveals a defect, fix that defect in the same gate, using the existing pipeline and the smallest useful regression. Do not reopen closed functionality or add new versions merely to make the tracker longer.

## Baseline (do not repeat)

The local single-user Studio/Worker/Remotion pipeline, durable PostgreSQL jobs/revisions, measured Kokoro narration, Whisper captions, MP4/SRT/VTT export, modular rendering and 16-minute long-form assembly are already technically qualified. Keep completed FP-056–FP-059 (visual library, object animation, measured choreography, long-form) and all other closed task IDs closed under their recorded scope.

| Capability | Latest recorded evidence |
| --- | --- |
| Automatic private workflow and isolated browser visual-source selection | `fb9bc52`: 1,958 passed, 2 skipped; 4 Chromium fixture checks. Earlier automatic queue/DB smoke and recovery acceptance retained. |
| Illustrated identity and appearance carryover | `185acf7`: 152 focused tests, including 5/5 continuity; typecheck/lint passed. |
| Technical state, persistent geometry, entrances, exits and directed disconnections (V1–V5) | `626c7f3`: 552 focused; 2,031 passed, 2 skipped across 181 suites; format/typecheck/lint passed. Evidence: `tmp/fp060-directed-disconnection-v5-EQ1jEsDQ`. |
| V6 causal recovery | Consolidated source qualified at `88963fdc`: 2,042 passed, 2 skipped across 181 suites (before test-only type narrowing), affected suite 19/19 afterward, formatting, workspace/E2E typecheck and lint, unchanged production image identities. Evidence: `tmp/fp060-final-source-k1br0Bvh`. No production changes. |
| Asset library | 30 pinned bundles; 4,489 retained catalog files. Catalog is private/read-only; rights and operator approval remain separate. |

V1–V5 are compatibility contracts for frozen projects, **not separate active workstreams**. V6 uses the same deterministic compiler and renderer. Do not remove historical readers or create another renderer, provider or version without a demonstrated requirement.

## Progress log

### Current runtime

Accepted compact Studio/Worker source: `35fb48ec0f60`. Latest supplied log confirms running Studio `sha256:a544dc9a8df638b110090b020c3f86500f4d615225808c2412a82c93bfc6d2b6`, Worker `sha256:4530c107a046703418fc7b0f70f77836d5b009f15b9cbfe4363568b049f6bc99`, PostgreSQL `sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a`. No new activation. Studio at `http://127.0.0.1:3000`. Preserve deployed Compose configuration, verified backup and rollback images; see [historical release evidence](https://github.com/sinariazi/framepilot/blob/42f8bb13c0c8ddf05d51cf8b73cd798a76026ff4/todo.md#progress-log) and [container deployment](docs/container-deployment.md).

Recovered automatic Studio export completed for existing project `1cef8f78-ff48-4b36-8d36-93cf501cdf0f`, revision 1: 1,750 frames, 58.33 s, 1920×1080 H.264/AAC, original caption downloads. This is recovered execution, not a fresh unattended acceptance. No editorial or rights approval.

### Circuit-breaker pilot

Earlier 68.10-second private master: `tmp/fp060-circuit-breaker-mO7jVvjY/master/circuit-breaker-recovery.mp4`. Later isolated 58.33-second technical review: `tmp/fp060-private-motion-review-hqhcapcy`, original six WAVs and two compiled motion plans, real encoded/decode verification. Editorial HOLD: inconsistent artwork, inadequate causal motion, static filler and overconfident reliability claims. Reuse the retained measured material rather than regenerate it just for a comparison.

### Frozen automatic production baseline — owner decision, 2026-12-13

Freeze the exact application source `d1e40de6fd7d6ca5cb2bea079bea1410015e677c` and qualified review images. Do not modify the working technical pipeline, repeat its passed tests, rebuild the pair or reopen closed FP-056–FP-059 capabilities merely to proceed with another subject. The proposed permanent Git tag is `fp060-technical-baseline` (creation/push not yet verified). The documentation-only freeze is not a production deployment or publication approval.

| Frozen evidence | Result |
| --- | --- |
| Source | 84/84 generation tests at the bounded script repair boundary; AI typecheck/lint and formatting passed. Earlier measured choreography/caption scheduling 116/116 passed at `493cbc2d`. |
| Actual fresh technical generation | PASS, one Studio creation, no manual creative edits, 8.1 min, 6 scenes, 6/6 standard artwork bindings, automatic measured narration 1496 → 1645 frames at 30 fps (54.83 s), one accepted rewrite, one repaired choreography scene, automatic rendering and verified export. |
| Actual fresh psychology generation | PASS, one Studio creation, no manual creative edits, 15.4 min, 6 scenes, no standard architecture artwork bindings required, two rejected storyboard attempts recovered, measured narration 1669/1800 frames at 30 fps (55.63 s), no narration rewrite, automatic media preparation/render/export. |
| Candidate Studio | `framepilot-studio:fp060-review-d1e40de6` / `sha256:b2092a10910e10a9c4281339c640d4559400404aada2183c777b09c9b84df9ef` |
| Candidate Worker | `framepilot-worker:fp060-review-d1e40de6` / `sha256:0433a70e2054f31e6ba9e83a84e5ae8896434c476beabf439d945e8c531d26ab` |
| Runtime evidence | `tmp/fp060-auto-review-gfu6u0em`, production unchanged. |
| Export evidence | `tmp/fp060-studio-live-technical-ykb7_jg5`, revision `0c8731de-5c5c-437e-b66b-83f090e0f050`, render job `e1ae07cf-f4a3-4d8b-8b33-269c63bbafcd`. |

Full preceding FP-060 troubleshooting and qualification history is retained in [the pre-freeze roadmap](https://github.com/sinariazi/framepilot/blob/80644066c4ec904d9c4bb466330a9bee2971c307/todo.md#next-development-step). Do not copy closed work back into the active queue.

Psychology evidence: `tmp/fp060-auto-review-yg45edw4`, `tmp/fp060-studio-live-psychology-fv3qfwvz`, revision `bf45ac17-18ef-4eb6-bf44-95194c64bfe8`, generation job `c7c4de44-913e-462c-ae0b-f85b5c3aec68`, media job `eb8b0c8b-b41b-4007-abf8-4b0629529ba6`, render job `bfa048bd-f18d-43ce-a6d1-081f481a4a40`. Same exact candidate image IDs reused, no rebuild; production unchanged. Engineering acceptance CLOSED for both representative fresh workflows. No inference-time or rendering defect requiring another change was demonstrated in the successful runs. The psychology run was slower; do not optimize speculatively before reviewing its output.

### Next gate — editorial improvements from actual exported references

Both frozen reference MP4s and their prepared manifests were inspected on 2026-12-13 (24 sampled frames across 12 scenes; FFprobe and EBU R128 audio measurement). Engineering PASS remains closed; editorial HOLD for both. Preserve the originals and frozen source/image pair. No application changes were made during review.

- Technical (1645 frames, manifest digest `a8a351e38e95b134027c126fda5d0683d8f2234667c3894e03259825d9e36114`): closed-state traffic corrected versus prior replay; actual recovery probe present. Remaining defects: sparse central L-shaped architecture despite horizontal layout; browser-targeted rejection at open-state caption; ready state asserted during conditional half-open recovery; final narration claims guaranteed resilience and reliable fallback responses without illustrating fallback. Last scene occupies 413/1645 frames (25%). Integrated loudness -24.1 LUFS, true peak -6.2 dBFS.
- Psychology (1669 frames, manifest digest `fe2eb2c7244cd59356fd9eb5f41c82bfcf46f58ae6a35d3001fb593770355976`): five of six scenes (1391/1669 frames) repeat the same student/brain/clock chain; no task-list illustration, actual feedback-loop topology, or clear two-minute work demonstration; generic stick-figure ending breaks the illustrated identity. Captions include "Prokrastination" and "of an action" for scripted "of inaction". Integrated loudness -23.8 LUFS, true peak -6.9 dBFS.
- Audio analysis measures signal level, not perceived voice quality or pronunciation; landscape outputs only reviewed. No portrait editorial acceptance or rights/publication approval claimed.

Execute one cohesive editorial improvement gate, in order:
1. Narration-to-visual fidelity: inspect existing script, visual planner and measured choreography contracts. Distinguish example/reset/conditional/confirmed states; require correct rejection target and no unsupported outcome, fallback or reliability guarantee. Psychology: represent concrete actions and causal relationships, retain character identity while allowing meaningful composition changes; do not confuse continuity with identical scenes. Reuse existing assets and scene types first; assess actual asset gaps before extending the catalog. No topic-specific production rules or manual fixes to generated artifacts.
2. Presentation: improve existing responsive layout to use the available canvas, preserve route and object identity, avoid illegible labels and caption overlap; vary composition for narrative purpose, not arbitrary motion. Retain the canonical renderer and historical frozen exports.
3. Caption and audio finishing: inspect existing script/ASR alignment and mastering before adding logic. Correct demonstrable transcription mismatches against the spoken script while preserving measured timing; select and verify an appropriate delivery loudness/true-peak target through the existing mastering path. Do not claim that caption segments give word-level timing.
4. Qualify affected contracts with targeted regressions; use retained references for controlled comparisons where valid and only one fresh independent reference per category when the cohesive change is ready. Review actual playback and record owner PASS/HOLD. No repeated engineering acceptance or image builds before meaningful changes. Then proceed to gate 4 and controlled release with explicit owner authorization.

Freeze remains a functional baseline, not a claim of arbitrary-topic reliability or publishable output. No paid inference, model change, new rendering engine, deployment or publishing. Keep the existing live pair, rollback, frozen review pair, data and evidence intact.

## Definition of done

A fresh topic through Studio reaches a verified private video without manual creative edits or terminal intervention in production. Review the exact MP4 for a clear hook, factual accuracy, readable compositions, meaningful narration-synchronized motion, consistent channel visuals, accurate captions and intelligible sound. Record model/cost, generation/render time, peak scratch, output path/hash and owner PASS/HOLD. An authored fixture, static SVG or unit-test count is not editorial acceptance.

## Working agreement

- Search existing code, tests, scripts, completed task IDs and retained evidence before adding work. Extend the canonical implementation; do not build parallel versions of a pipeline or duplicate qualification scripts.
- Keep one active gate. Use focused tests for local fixes, one consolidated full regression at a release boundary, and actual playback for visual claims. Do not repeat a passed check at the identical commit/configuration unless diagnosing a reproducible defect.
- Gemma 4 12B (`gemma4:12b`) only for new inference; measured local speech/captions and the existing Remotion renderer. No new dependencies, paid inference, model changes, deployment or publishing without explicit authorization.
- Preserve immutable revisions, historical policy versions, live data/media, catalog provenance, approved model, backup and rollback. No broad cache/image/volume deletion.
- Record only current result, exact evidence, next gate and blocker here. Link historical logs instead of appending them. No speculative queues, arbitrary test-count targets or requalification loops.

## Deferred / blocked

FP-039 multilingual, FP-042 advanced timeline, FP-062 expanded provider management, FP-064 special recovery optimization, additional illustration packs, queue simulation and richer animation presets: deferred until an actual accepted-video blocker requires them. Blender/Snow/Cycles and additional rendering engines are retired. FP-055 packaged distribution remains a separate licensing/security decision.

## Implemented

All completed task IDs and original criteria are preserved in the [frozen implemented list](https://github.com/sinariazi/framepilot/blob/42f8bb13c0c8ddf05d51cf8b73cd798a76026ff4/todo.md#implemented). Do not reopen them for cosmetic or speculative expansion.

## Historical records

- [Full tracker before consolidation](https://github.com/sinariazi/framepilot/blob/42f8bb13c0c8ddf05d51cf8b73cd798a76026ff4/todo.md)
- [Prior December 12 tracker](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/todo.md)
- [Original frozen completion records](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md)
