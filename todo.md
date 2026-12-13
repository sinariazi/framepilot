# FramePilot — active delivery roadmap

Updated: 2026-12-13. **One active objective: produce an automatic, publishable reference video with the existing pipeline.**

This is the sole execution queue. The earlier 76 KB tracker, its completed task IDs, all qualification evidence, release/backup history and superseded plans remain in the [frozen tracker](https://github.com/sinariazi/framepilot/blob/42f8bb13c0c8ddf05d51cf8b73cd798a76026ff4/todo.md). Do not copy its completed or obsolete steps back into the queue.

## Current work — execute in order

| Gate | Deliverable | Acceptance |
| --- | --- | --- |
| 1 — complete | Consolidated FP-060 source candidate | Qualified at `88963fdc`: 2,042 passed, 2 skipped across 181 suites before the test-only type narrowing; corrected spatial suite 19/19, formatting, workspace/E2E typecheck and lint passed afterward. |
| 2 — passed for first isolated reference | Make room for one isolated candidate and render | Existing storage procedure; at least 20 GiB physical free after projected scratch, candidate-specific higher build floor if required, at most 6144 MiB swap for heavy builds. Preserve live DB/media, catalog, model, rollback images and backups. Inventory first, remove only verified disposable artifacts. |
| 3 — active FP-060 reference acceptance | Produce real technical and psychology videos | Reuse the current Remotion path, existing measured checkpoints for a representative technical comparison where possible, and existing Studio/Worker automatic workflow. Prepare one exact isolated candidate from the consolidated commit (reuse existing release tooling after checking its pinned inputs). Generate a fresh 60–90 s technical reference and then a psychology reference with Gemma only; no manual creative edits, fixture responses or topic-specific production code. Inspect actual playback, claims, narration, captions, continuity, channel style and landscape/portrait presentation. Fix only demonstrated blockers and verify the affected output. |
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

### Next development step

First fresh automatic reference completed through real isolated Studio/Worker in 416,469 ms (62.27 s, one creation mutation, no fixture responses or manual creative edits); candidate source `88963fdc`, evidence `tmp/fp060-studio-live-dwsj0per`, original runtime unchanged. Editorial HOLD: electrical interpretation of the software circuit-breaker topic, primitive whiteboard/diagram symbols and 0/6 standard artwork bindings. This proves automation, not visual acceptance. Preserve the reference.

Fix within gate 3: both short creation workflows persist topic-aware recommended or explicit source selections; recognized software architecture requires exact version-2 catalog artwork in every scene, including opening/closing. Psychology uses the existing illustrated/human families with conceptual/text support. Other subjects choose from supported families, with actual narration providing a second software-domain signal. Automatic default excludes primitive whiteboard/comparison and invented chart values; explicit nontechnical manual choices remain available. Shared policy checks at planner, approval, measured binding and render. Existing `e2e/studio-visual-sources.spec.ts` covers both modes, manual choices, technical/psychology/general defaults, saved payload and reload, with screenshots. Existing live automatic acceptance additionally verifies the saved policy and every applicable artwork binding. Qualified source `391d3be1`: 136/136 focused regression tests passed, workspace/E2E typecheck and lint passed, formatting passed, 8/8 Chromium selector cases passed (technical, psychology, general and manual choices in both workflows). No new renderer, model or asset library.

Do not repeat the passed checks. Reuse the previously verified isolated candidate images at `88963fdc` as parents, overlay only the qualified application delta at `391d3be1`, and reuse the private review database/media environment from `tmp/fp060-studio-live-dwsj0per` with new project identities. Preserve the previous rejected export and stopped parent containers; never connect the new candidate to production data. Corrected isolated Studio/Worker built and passed source/hash/inventory checks (`tmp/fp060-corrected-artwork-nyo2pb1v`). First technical run `tmp/fp060-studio-live-technical-n9gq1kt9` failed before visual planning: script attempts of 155 and 128 words rejected against the preferred 134–154 range, then timeout. Saved source selection was correct, production unchanged. Fix only the provisional automatic short narration gate: preferred ±7%, bounded acceptance ±15% around target; measured ±10% export gate unchanged. Reproduce both observed near misses in the existing generation suite. Source correction `6d2678f3` qualified: 77/77 AI generation tests, including both observed near misses; formatting, AI package typecheck/lint and clean synchronized branch passed. Narration-corrected candidate source `6d2678f3` built and verified (`tmp/fp060-narration-corrected-a0df31sj`). Live technical attempt `tmp/fp060-studio-live-technical-vc700as0` recovered the initially overlong narration, then rejected unsupported artwork at scene 3 twice; production unchanged. Fix the demonstrated visual failure in the existing planner: constrain standard artwork label/kind pairs against the actual resolver, retain independently valid scenes, repair only invalid scenes with adjacent context, and use bounded individual planning after wholly invalid batches. No silent glyph substitutions, no external inference, no intermediate human approval. Source `02bc04cf` qualified: 82/82 generation tests, AI package typecheck/lint, formatting, runner Python syntax and synchronized branch passed. Live review stopped before candidate build at 21.28 GiB free (25 GiB required), memory free 81%, swap 5483.19 MiB. No new generation. Source integration `72064be9` completed with main as the sole local/remote branch; 16 historical Docker tags removed, physical free space 22.25 → 27.32 GiB, production/rollback/latest review parents preserved, no volumes deleted. Main candidate `340907bf` built and verified (`tmp/fp060-auto-review-qcmqrv_5`); technical job `0a15099e-fb50-4886-9cb8-7e4c218c95c4` reached measured narration: six records, 1793/1800 frames at 30 fps, within target without rewrite. Generation then failed before publication. Source inspection established a deterministic provenance incompatibility: technical automatic recovery emitted 100 characters, exceeding storage's 80-character bound. Compact combined version marker retains both policy identities within 70 characters; regression added at `6030a275`. No rendering or publication yet; production unchanged. Psychology did not start because swap reached 6676.12 MiB (6144 ceiling); disk remained 29.91 GiB. Runner now accepts `--category technical|psychology|both` to allow independent subject runs with the same candidate images. After restart to recover swap, qualify only the provenance correction and use verified `340907bf` review pair as parent. Do not repeat previous browser or source suites. Consolidate the previously repeated isolated build/launch wrapper in `scripts/fp060-private-auto-review.py`, reusing existing candidate helpers and the one-POST live acceptance test. Run technical and psychology independently if the preceding job is terminal and all resource/queue fences pass. Do not waive policy or duration gates. Keep both rejected attempts and their evidence. Owner requested main-only development and removal of retired Docker images; retain the live pair, immediate rollback pair and latest review parent until a replacement is verified. Source integration into main is not runtime activation. Retired replay scripts that pin deleted image IDs will require their historical images to be restored before reuse. Actual playback remains the acceptance criterion; fixture UI tests do not establish universal topic coverage.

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
