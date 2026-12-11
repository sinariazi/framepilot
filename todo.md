# FramePilot — Active implementation tracker

> Updated: 2026-12-11 · Branch: main · Current milestone: M6 / FP-060
>
> [Architecture and setup](README.md) · [Complete pre-consolidation tracker and qualification evidence](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md) · [Earlier frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md)

This is the active execution queue. The immutable earlier tracker retains all previous tests, receipts, failed candidates, acceptance criteria, deployment history and task dependencies. Do not rerun superseded commands or rewrite history. New work belongs in the maintained packages and focused test/evidence documents, not in another duplicate implementation.

## Current priority — adopt before rebuilding

- Cleanup: seven superseded authored HyperFrames files removed (1,325 lines) after checking against archive branch `archive/fp060-before-external-evaluation` at `6211ef9`; prior evidence, compatibility code and production routes preserved. Post-cleanup regression passed 137/137.
- External visual intelligence: [pinned evaluation plan](docs/external-visual-evaluation.md). Source inspection prioritizes ReelForge (Apache-2.0, motion grammar and direction QA) and TeachMe (MIT, measured narrator/animator/vision critic); neither has an independently qualified all-local creative run. OpenMontage AGPL reference only pending license/provider review; Anything2Explainer noncommercial, no commercial incorporation; Math-To-Manim reserved for STEM evaluation.
- `95ae5a7`: fixed-input benchmark preparation and media-only comparison importer. Use exact retained 300-frame AWS scene and unchanged narration; compare human-reviewed visual meaning, legibility, motion, cost and timing. No provider requests or generated source execution by this helper. Fixed benchmark preparation and comparison ingestion passed.
- Qualify isolation before running any upstream or generated code. Do not mount production files, database, Docker socket or credentials. Do not authorize paid inference or use hosted fallback. Compare actual independent outputs before deciding whether to reuse upstream or extend the internal semantic director.
- ReelForge runtime smoke passed locally: original image build (177 packages) and compilation passed, regular Chromium two-worker capture timed out at frame 30/105. Dedicated Chromium headless shell 156.0.8078.129 and one worker passed the original connector-tree-cascade/linear gallery checks. Evidence `tmp/fp060-reelforge-headless-2Q9LOBJz`; image ID `sha256:84b659f9ac29981088a588dfd84be9341945de403643263f9bf42418012f0522`; uploaded MP4 SHA-256 `c45ac31ca62b5d58f0ea43e479666600612a5b4ec4adc2a3c936ad862ed37938` independently matched, 105 frames at 1080p30, video 3.5 s, container 3.541333 s. One preset passed (not all three). Visual review: expressive headline, but small faint connector labels and limited explanatory content. Runtime PASS, creative superiority unproven. No inference or production changes.
- `bf58869`: ReelForge-guided local Gemma pilot runner implemented; one local request, upstream references, exact baseline timing, isolated free-scene compiler/render and unchanged narration. No external agent workflow or gallery certification claimed. Execute and review before any adoption.
- Local hybrid pilot at `942fbda`: syntax, formatting, exact Docker image and baseline validation passed; Gemma returned a retained response but completion validation rejected it before compilation/render. Evidence `tmp/fp060-reelforge-local-pilot-k3u65zey`. Exact completion reason not yet inspected. `b12cb55` adds specific response metadata and correct attempt accounting, explicitly disables thinking as in the qualified catalog pipeline, and requests compact code. Inspect retained response first; allow one corrected retry only if it confirms output truncation, otherwise diagnose the actual failure. No new TTS, hosted inference or production changes.
- Confirmed first local pilot truncation: 12,707 prompt tokens, 8,192 generated tokens entirely in thinking, zero response characters. Corrected `e09fa77` execution `tmp/fp060-reelforge-local-pilot-yol1rse3` completed with 1,695 generated tokens, 5,337 response characters, zero thinking, no remote fields. HyperFrames lint passed; ReelForge rejected missing `data-rf-fragment-version="1.0"` (RF-FRAGMENT-014) before render. `9b44106` / `6ad465d` add narrowly scoped metadata normalization and exact retained-response replay; preserve original HTML and report. Also fix shadowed attempt counter (historical report may show zero despite one actual request). Replay requires zero new inference; completed as recorded below.
- ReelForge-guided hybrid AWS pilot at `72e8846`: `tmp/fp060-reelforge-local-pilot-9lsgl6vs`, comparison `tmp/fp060-external-reelforge-iwiqpedl`, execution `tmp/fp060-reelforge-replay-e7PAZ3ep`. Original model HTML preserved; metadata-only repair and validation passed, zero new inference/TTS during replay, exact 300 frames at 1080p30, 37.812 s render, 41.921 s replay, zero compiler warnings/custom violations. Uploaded candidate SHA-256 `13bba9e88e1ac69dddbc953e38421a652062832161c9e7ffddb5f7d7485ed155` and comparison `042a8f21d60b8967f38ff1aad9fb0f1720344c7b8a1723fad58f6116bf7aa1ea` independently matched. All three uploaded comparison videos decoded to identical PCM on the same independent FFmpeg build (`15b18a79705f845710f722d864f9da52959da363c199f0ad304e0226d441876f`); decoder-specific digest differs from operator receipt. At 5 Hz, 320x180, threshold 0.25, whole-frame near-static intervals: HyperFrames 42/49, Manim 36/49, ReelForge 11/49; central crop 42/49, 30/49, 1/49. ReelForge longest whole-frame near-static streak 0.4 s, mean RGB difference 0.4716. Creative FAIL: sampled frames show small service labels, thin line, sparse integration-event label and configured badge, not clear request reception/event transformation/processing; no visible captions or official service artwork. Improved motion metric does not improve storytelling. Original generated source and proposal not uploaded, so whether invisible/missing actions were authored or lost in compilation remains unresolved. Do not promote the hybrid path or infer failure of the full ReelForge workflow.
- Next: `f52c93b` tests the pinned TeachMe critic prompt with one local vision request against the rejected candidate and exact narration. Source review at `a09cee6` found upstream Critic.run returns pass on certain malformed replies, and Pipeline.build_scene can mux after its final revision without another critique. Do not adopt that acceptance behavior. Adapter requires advertised vision support, eight timestamped frames, strict JSON and consistent severity/verdict, and manual review even if the model passes. No upstream Python execution or new animation/TTS. Local qualification pending. Review retained generated HTML and critique before deciding on one bounded revision or evaluating TeachMe animator. Do not treat prompt adaptation as full upstream execution.
- Keep long-form expansion and additional renderer integration paused pending a genuinely better creative result.

## Current focus — FP-060

**Deliver high-quality, authentic, automatically producible technical video.** The current blocker is motion design and editorial variety, not long-form assembly or video encoding. Preserve the existing Remotion route and private evidence. Consolidate only qualified reusable capabilities, then qualify the new package boundary and the better motion engine before activating any new Studio/Worker backend.

### Verified baseline and open blockers

| Item | Status |
| --- | --- |
| Existing Studio/Worker/Remotion and modular assembly | Previously qualified under recorded release scope; deployment unchanged |
| Source-backed architecture and both orientations | Prior AWS and Kubernetes technical qualification |
| Full source-backed Kubernetes documentary | 165.167 s, 4,955 frames, 15 shots, five chapter renders, identical mastered audio |
| Matched motion benchmarks | Qualified 951-frame original and revised Manim openings; central near-static samples reduced from 84.81% (HyperFrames) to 41.77% / 42.41% (Manim); archived, not active code |
| Reusable native graph motion | Qualified at `17cab2e`: 7/7 action intervals, 306/306 frames, 10.2 s, 1920 × 1080 at 30 FPS, H.264, 3.684 s render; six uploaded artifact hashes matched; sampled actual video shows readable cards, valid routes, stable Service and Pod transition. Accepted for private technical review only |
| Python regression | 137/137 at `790b7cc` (19 maintained + 118 research); native catalog bridge regression passed |
| TypeScript regression | 1,884 passed, 2 skipped, 176 test files, lint/typecheck and formatting at `f21416a`. Workspace build passed (Next.js 16.4.6; two whole-project filesystem tracing warnings). Visual comparator 5/5; all 18 darwin-arm64 visual reference frames matched with zero pixel differences. At `8b8c2b5`, corrective harness changes resolved all previous browser failures: focused standard 9/9, focused modular 1/1, full standard 52 passed/4 skipped, full modular 52 passed/4 skipped, zero failures; formatting, browser lint/typecheck and source cleanliness passed. At `8be6b36`, retained FP-038 media replay passed 4/4 (six verified native downloads, four original narration assets decoded, eight native preview captures, no unintended jobs); all 56 distinct Studio browser cases now passed across runs. The two conditional PostgreSQL cases subsequently passed at `522d5e0` in the focused 8/8 modular route suite; compiled channel browser passed both feature modes, with migration 1–23 and persisted record counts verified. These are separate runs, not a single new full Vitest run |
| AI direction | Real independent AWS Gemma v2 proposal validated at `f21416a` in `tmp/fp060-catalog-story-mdrx7ob7`; report confirms schema v2, eight shots, 208 words, 58.576 s, one local request, zero hosted/speech/render requests; all five report-bound uploaded file hashes independently matched and raw model JSON equals proposal and compiled narration. Editorial HOLD: 5/8 overview-route, 8/8 full architecture; missing explicit client access authorization, misleading response-envelope/body wording, weak failure explanation. V1 rejection retained. V3 real AWS proposal validated at `522d5e0` in `tmp/fp060-catalog-story-mzy4xall`: eight shots, 196 words, 55.781 s, one local request, zero hosted/speech/render requests. All five report-bound uploaded files independently matched, raw response equals proposal, all 16 clauses, treatments and asset identities preserved. Five treatments, maximum 2/8, three of six interior edge contexts. Authorization, execution role, response fields and access-control conclusion corrected. S3 missing-object denial conditional on permissions; wording acceptable for private preview only. Exact report SHA-256 `9d663d26b8ea4278d7a2b75aa73cfdf7b8cee7ab021cfb50330db844e12c9309`. No publication approval. No hidden authored fallback |
| Local model | Gemma-only source policy; exact Gemma digest verified at `f21416a`. Historical Qwen 3 4B still installed; no deletion or deployed configuration change authorized |
| Editorial/publication | HOLD. Private graph preview is silent and lacks cinematic variety, independent-topic proof and full audiovisual review; artwork rights not approved |

### Consolidation

| Stage | Status | Maintained implementation |
| --- | --- | --- |
| C1–C3. Source library, architecture, narration, mastering, CLI | Qualified private source | `ce107e5`, `e99ace5`, `80c7518`; maintained Python core, five unchanged source bundles, historical compatibility imports |
| C4. Catalog director schema v3 | Qualified full private AWS preview; visual quality HOLD | v2 technically valid but editorially held. `4636a5e` adds required local focus, bounded treatment repetition and clause lengths, targeted AWS/Kubernetes guidance; `2a73477` regression passed at `522d5e0`; real AWS v3 proposal independently verified and reviewed for private preview. V1/v2 request and plan replay retained. No public editorial or rights approval; do not render rejected v2 as accepted output |
| C5. Baseline regression | Qualified across recorded unit, fixture, retained-media and isolated DB runs | `f21416a`: 129 Python, 1,884 Vitest passes, 2 skips, build and exact 18-frame visual regression passed. Harness fixes `755689e`, `6857cec` pin Gemma and isolate test settings; `8b8c2b5` passed focused 10/10 and both full suites (52 passed/4 skipped each). Retained-media 4/4 passed at `8be6b36`; at `522d5e0`, modular route 8/8 including both conditional real PostgreSQL tests, channel browser disabled/enabled 2/2, isolated migrations 1–23 and DB readback passed. No external inference, zero channel jobs, disposable DB removed. Existing compiled Studio output reused (not a fresh build of `522d5e0`). Modular route fixture updated at `2088f90` |
| C5a. Exact CFR normalization | Qualified | `runtime.py`; exact input frames, immutable output, no padding |
| C5b. Measured graph motion | Qualified private native path | `motion.py`, `manim_graph_scene.py`, `manim_backend.py`, `render-graph-motion`; Kubernetes seven segments and independent AWS six segments verified; original timing/asset fingerprints and matched narration verified |
| C5c. Retire superseded authored Manim code | Qualified for native/unit/fixture and recorded DB scope | Removed `test_manim_reference_scene.py`, `manim_motion_benchmark.py`, `manim_reference_scene.py` from active tree; moved timing/coordinate tests into maintained suite; shortened historical README. Full original code and commands preserved at [17cab2e](https://github.com/sinariazi/framepilot/tree/17cab2e1a7054fa282fb0e07a4a2df585d1ba554/experiments/hyperframes). Retain other compatibility scripts and regression fixtures until their dependencies are audited |
| C6. Durable Worker integration | Pending | Versioned data-only scene manifest, separate native adapter, resource limits/cancellation, immutable measured artifacts and opt-in Studio selection; no database or deployment changes until isolation qualification |

### Next execution order

1. **Baseline qualification — COMPLETE within recorded scope.** Native rerender at `f21416a` reproduced exact original raw/silent MP4 hashes (306 frames, seven segments, 3.856 s render); Python, Vitest, static checks, catalog, visual regression and build passed. At `8b8c2b5`, both full browser suites passed all 52 executed tests, four conditional skips each. Generated Next.js declaration was inspected and restored; clean tree verified. FP-038 real-media playback/preview replay passed 4/4 in `tmp/fp060-retained-media-DZCLVIEN` at `8be6b36`. At `522d5e0`, the focused modular route suite passed 8/8 including both prior conditional DB tests, and both compiled channel browser feature modes passed against disposable PostgreSQL. Migration ledger 1–23, disabled zero records, enabled two projects/revisions/runs/bindings, three versions, zero jobs verified. Database removed. No live hosted calls or production data. Existing compiled Studio output reused; no fresh build at this commit. Two build tracing warnings remain a packaging/release concern. Do not repeat passing unrelated gates or deploy.
2. **Demonstrate independent graph reuse (next development stage).** V2 editorial HOLD preserved. V3 full AWS private HyperFrames preview verified at `0baf5f7` after storage, Node, contrast and prefix recovery fixes. 2,673 frames, 89.1 s, eight shots, 196 words; all browser gates passed, three clips/eight speech chunks reused, five renders/eight new chunks, no new model requests. Uploaded MP4, plan and asset receipt hashes independently matched; decoded video/audio exact duration, 1920×1080 at 30 fps, AAC 48 kHz mono. Independent EBU R128 measurement -15.3 LUFS, -1.9 dBTP; report after-pass input -15.39 LUFS/-1.90 dBTP. Sampled 16 frames across eight shots: clear diagrams and code/payload examples but repeated cards, small footer and weak narration-driven choreography. At 5 fps, 320×180 RGB mean absolute adjacent difference below 0.25/255: 86.07% full frame (445 intervals), longest 5.8 s; central crop [35:140,15:305] 84.94%, longest 5.8 s. Not YouTube ready. Next: `b09b2f2`, `3720019`, `b477ee0` add maintained `render-catalog-graph` bridge (selected edge, exact source receipts, measured cue replay and original 24 kHz shot audio); `bc7405a` offline tests. Completed at `790b7cc`: 137 tests, 300 frames, six exact segments, 4.389 s native render and nine uploaded hashes matched. Independent decoded PCM is identical between both videos (local decoder hash differs from operator decoder receipt; do not assume cross-decoder byte portability). HyperFrames 42/49 near-static full and center; Manim 36/49 full and 30/49 center at the above sampling settings. Longest full near-static intervals 4.4 s and 3.4 s respectively. Both quality HOLD. Root cause: catalog treatment enum and focused bridge collapse narration into two generic views/one edge; native allocation gives 154 frames to reveal two cards and arrow, 54 to status text, 53 to an unlabeled packet, 39 to holds. No explicit depicted integration event, request reception or execution state. Existing graph style has undersized cards, excessive whitespace and generic labels. Next develop renderer-neutral semantic visual action contract, bounded event/state vocabulary, per-action narration anchors, visible payload/state transitions and persistent composition. Implement one 10–20 s acceptance scene with exact retained narration; compare human-reviewed visual meaning, pacing and legibility against baseline before extending to code/payload/overview modes. Motion percentage is diagnostic, not a sole acceptance criterion. No new broad regression campaign or renderer migration to solve creative quality. Focused graph comparison deliberately does not reproduce original full overview treatment or final 48 kHz documentary master. No new AI or TTS, no production changes. Do not endlessly rerun baseline or accept static motion as a quality pass.

3. **Extend motion and editorial capabilities.** Add camera focus, more bounded scene modes (including code/payload/data), audio attachment, portrait reflow, paced action selection and bounded review of actual rendered frames. Avoid arbitrary generated code and repetitive movement. Verify real media for each extension.
4. **Produce one accepted YouTube pilot.** 3–5 min technical video with 30–45 s cold open, realistic mechanisms/failure/recovery, licensed sound, natural narration and an independently edited 30–60 s portrait cut.
5. **Integrate production handoff.** Connect reviewed measured plans to existing durable Studio/Worker jobs, immutable artifacts, cancellation/retry, preview/export and exact approval. Preserve Remotion and prior export readback; test isolated runtime and rollback before controlled activation.
6. **Qualify repeatability.** Distinct automatically generated technical and psychology references, six-video brand/quality acceptance, modular 15–20 min assembly, resumable scene/episode recovery and measured throughput before channel scale.

### Mandatory visual sourcing and safety

- Use real official vendor/project artwork for technology resources; generic objects from established licensed sources or real photographs/screenshots. Generate diagram structure, labels, code, illustrative data and motion, not invented technology substitutes. Explicitly label examples, simulated records and non-live demonstrations.
- Exact source identity, original bytes and SHA-256, attribution, editorial selection and usage-rights review are distinct. Missing, ambiguous, tampered or unapproved assets block public use. HOLD is private-only. Coverage gaps remain for Azure, Docker, OpenAI and richer physical assets.
- AI output must remain typed, validated data. Never execute arbitrary model code; private HOME and environment filtering are not security isolation. Enforce resource bounds, no credentials in renders, and no arbitrary URL fetching. Keep private media, DB snapshots and credentials out of Git.
- Work directly on main, preserve immutable evidence and historic model identities. No source commit authorizes deployment, production migration, paid inference or publication. Record unexecuted tests and failures explicitly.

### Retained evidence paths (local, ignored)

| Purpose | Evidence |
| --- | --- |
| Official import | `tmp/fp060-official-assets-3ck8o2xe`, manifest `bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd` |
| Authored/reviewed documentary revision | `tmp/fp060-documentary-revision-9bntnoyk` |
| Measured cold open | `tmp/fp060-documentary-cold-open-6sk2jmz9` |
| Qualified finalized baseline | `tmp/fp060-full-documentary-5o3c_6q0` |
| Source-backed full comparison | `tmp/fp060-source-backed-documentary-w11961s4`, video `607627dbe609d0cf64da72d3610ed4cf3affc2d215dfbce4222af01dac6ef6ee` |
| Rejected Gemma v1 catalog story | `tmp/fp060-catalog-story-a5fre1yx`, raw response `a9e9ef1ea98a62ace8ed702325bd31a01d685bf8d3fd8307f7864428232fa15e` |
| AWS native narrated graph comparison | `tmp/framepilot-catalog-motion-atml4r1a`, native `tmp/framepilot-graph-motion-of_65i10`, execution `tmp/fp060-aws-native-comparison-CbNpgf0a`, source `790b7cceb8b2b9d0a1b5736a3a4d495b63ba16de`; 137 Python tests and formatting passed, clean tree. 300 frames, six exact segments (77,77,6,54,53,33), 4.389 s. Nine uploaded report-bound hashes matched; Manim `0b81f701628b8f8ae2af7fc0e3bd50785b09a7a7665cc6e75ff79f2dde079aed`, HyperFrames `ffaaaf5e237740ff6a5d8f637e9ec1014ebcb7996e32082b48644d30dc42b3de`; independent matching PCM SHA-256 `15b18a79705f845710f722d864f9da52959da363c199f0ad304e0226d441876f`. Native summary `8f4cd0fedf76ec4cb63240ce42e31009fd9e310990484f3db75d18c87e586a85`. Focused graph differs from original overview direction, not a renderer-only controlled experiment. Technical PASS, visual quality HOLD; no new model/speech calls. |
| AWS v3 complete private baseline | `tmp/fp060-catalog-render-jj82mtyi`, execution `tmp/fp060-v3-prefix-recovery-sDgCW8Ac`, source `0baf5f7b027ab2128dd26e70c67d500649aa8ed9`; 134 Python tests, formatting and clean tree; eight browser passes, exact 2,673 frames, 89.1 s; three clips/eight chunks reused. Uploaded video SHA-256 `50080d1a49b223e9cf9e35e299ecd58920b660271d468bfa085ba5b3c5adc805`, summary `c64cefa39e14d310f99b546494a4aead6a5078a0600f5a3961b192f72ed8e883`, plan `c7cfd42581d6e9548f9306f47c97a1f46a433fb69e3e64d9e334ac161d52679e`, receipts `d7556ad646d55e4c55eaa2580189ccd759a7d58856d1bcecdb228f3504cdb948`; all three report-bound uploads matched. Captions file not uploaded; local digest verified by operator. Independent visual review HOLD (86.07% near-static at 5 fps, 320×180, RGB difference threshold 0.25). No publication approval. |
| AWS v3 partial recovery | `tmp/fp060-catalog-render-3i7k5ba6`, source `4fa7984`; 131/131 Python, formatting and Node v22.22.2 passed. Original opening speech verified; shots 01–03 passed (346, 387, 300 frames); shot 04 measured 358 frames, lint passed, browser check exit 1. Audit `shot-04/browser-check.log` and external `catalog-shot-lm0hl0j6/.hyperframes/artifacts/checks/78172583-94a9-42ac-8f9d-a87f3ee2ecc3.json`; uploaded audit SHA-256 `795efd326c9815d0aa6125a17de06599254ada1abc9226131e4a1cdec5170552`, HTML SHA-256 `ae97c18efeb612fa24107992109e19832b934c74ba551c63a32c76dfbab8a229`. Exact failure: active line number contrast 2.77:1. Two nonblocking warnings: reading text below floor and 5.097 s static stretch. Contrast and prefix recovery implemented at `8d620f3`, offline tests at `82507a2`; replay passed at `0baf5f7` (full video recorded below). Preserve prefix media, narration and receipts. No final video or publication approval. |
| Interrupted AWS v3 render | `tmp/fp060-catalog-render-_vi_fuqy`, source `2d2858b`; opening narration `tmp/fp060-aws-local-speech-ahr3c2rt`, 346 frames (11.533 s), two local chunks; copied to `shot-01/narration`. No video rendered. HyperFrames lint rejected Node 22.15.1. Preserve original directory, verify retained narration and resume in a fresh directory. Private Node v22.22.2 verified at `1d9f9fb`; offline regression stopped at one invalid two-beat test fixture (16 maintained passed, 114/115 research passed), before any new synthesis/render. Fixture retained an unexplained edge; `3f09f6e` restricts fixture nodes and edges to its narrated beats without changing validation. Corrected regression passed and opening narration reused successfully at `4fa7984`; subsequent partial render recorded separately. Running deployment still references Qwen; do not remove model or deploy as part of this render. |
| Final baseline / v3 validation | `tmp/fp060-channel-browser-iJBSTslU`, source `522d5e00c74ba5f028d0b12d6b9ccd4c46eae957`; 130 Python tests, format/typecheck/lint, 8/8 modular route tests (195 and 196 mocked requests; zero external, 64 scenes, 900 s planned, 193 accepted records each), channel browser 2/2, DB migrations 1–23 and record counts verified; disposable DB removed, clean tree. V3 `tmp/fp060-catalog-story-mzy4xall`, eight shots, 196 words, 55.781 s; plan SHA-256 `c7cfd42581d6e9548f9306f47c97a1f46a433fb69e3e64d9e334ac161d52679e`, proposal SHA-256 `877e586abd27e9671bb8cd407df8642c3f8c6952eb939dab551b15979c9baef5`. V3 five report-bound file hashes independently matched; report SHA-256 `9d663d26b8ea4278d7a2b75aa73cfdf7b8cee7ab021cfb50330db844e12c9309`. Private preview accepted after review, all original approval flags remain false. |
| Retained real-media requalification | `tmp/fp060-retained-media-DZCLVIEN`, source `8be6b3609caadb4d64fdbc59e2c940cbc95529e4`; 4/4 passed in 12.9 s, both orientations, all six downloads rehashed by browser tests, four original WAVs decoded, eight captures with exact geometry; sampled audio delta 8.11–33.59 ms, not continuous sync. No unintended jobs; generated declaration restored and clean tree verified. |
| Browser requalification | `tmp/fp060-browser-requalification-8BCX38JV`, source `8b8c2b5b1f7190c8ed393ddebc0b596e17991f9f`; focused 9+1 passed; standard 52 passed/4 skipped (4.1 min), modular 52 passed/4 skipped (4.2 min), zero failures. Generated declaration restored, clean tree. Retained Gemma proposal report confirms eight shots, 208 words, 58.576 s, plan SHA-256 `3e3126a443d1241844ffaeaf2abfd60c6d4478dd4da64641e6a97d92a6c3ca91`, proposal SHA-256 `4fd26c822e96d9e6ca89ae8770b7747a2c9046ec665df35ac0e4e3c5ae9d075e`; all five report-bound artifact hashes independently verified, model response and compiled narration match. Editorial HOLD; no rendering authorized. |
| Post-cleanup qualification | `tmp/fp060-final-qualification-ZFKXeaBg`, source `f21416a`; native `tmp/framepilot-graph-motion-qz03zv7d` reproduced original silent and raw hashes; visual `data/fp031-visual/run-znuaWq` 18/18 exact pixel matches; nine gates passed, browser standard/modular and generated-file cleanliness failed. Gemma proposal `tmp/fp060-catalog-story-mdrx7ob7` validated; artifact review pending. |
| Qualified reusable graph motion | `tmp/framepilot-graph-motion-ok24982r`; input `tmp/fp060-graph-input-pSYWdDiZ`; commit `17cab2e`; silent SHA-256 `c0448dacb1f9cd08bdc5fde0d4c62f02553ebb9926b7c1c1cd19fe36f1c9d97f`; compiled motion SHA-256 `a08bbc88c9eb3e67330e80288b92eeb13abf12c184d0109cf5a42c16f9f839b3`; independently verified uploaded final video and five supporting files. Raw/partial videos not independently uploaded. |
| Qualified revised motion comparison | `tmp/fp060-manim-motion-sr9gv_u7`, commit `0be35b1`, Manim `fddfccf0dece10bf10def9dee9bf6b83b60619a56532bdfbe47e5b887959bae4`, original HyperFrames unchanged. Nine uploaded artifacts checked independently against summary; final video 951 decoded frames and identical comparison PCM in independent decoder. Raw MP4 and partials only verified by owner receipt. |
| Qualified original motion comparison | `tmp/fp060-manim-motion-4epnn6nw`, Manim `a48f5a4a3f94ccf3955e15c286cc54d5078e89b5a0410aea2e9291beb528c129`, HyperFrames `c0c66f8920d4a41abc36c87bfa6faf8d0f9d69bc3ebd66b8700d393b812e881d`, identical encoded audio `0fcb976757d9add036f6a78d822dd48131a2e90bf309e6c45b4981852fe41525`. Independent decoder PCM hashes match each other but differ from the original macOS receipt; do not treat cross-decoder PCM as byte portable. |
| Manim rerun (render complete, media validation failed) | `tmp/fp060-manim-motion-0ut4c7pi` |
| Failed Manim benchmark (preserve partial evidence) | `tmp/fp060-manim-motion-txbvf7ro` |
| Manim environment | `$HOME/.local/share/framepilot/manim-0.22.1` |
| HyperFrames environment | `$HOME/.local/share/framepilot/hyperframes-0.10.25` |

Gemma 4 12B installed digest from prior run: `c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6`. Preserve historical Qwen evidence and do not re-pull the retired model. No new paid requests authorized.

## TODO

| Task | Priority and acceptance |
| --- | --- |
| FP-041 — Background music and sound effects | High, before publication: licensed music/effects, ducking, full voice listening, pronunciation, pacing, verified peaks/loudness |
| FP-040 — Thumbnails and short-form adaptations | High: editable thumbnail, truthful title/description, source/attribution, SRT/VTT, independent portrait reflow and full review |
| FP-043 — Batch/extensible production | After accepted references: two channels, bounded queue, measured cost and review throughput; explicit publication approval |
| FP-042 — Advanced timeline/keyframe editing | Deferred until demonstrated editing need; preserve validated timing and undo/redo |
| FP-062 — Provider management and usage reporting | Optional after FP-060: exact active models, capability-aware routing, cost/usage distinction; no automatic paid fallback |
| FP-064 — Recovery and selective episode regeneration | When actual interrupted/correction workload requires it; immutable original caps, lease fencing, exact changed-episode isolation |
| FP-039 — Multilingual production | Deferred: verified scripts, voices, layout and synchronization in at least two languages |

Exact original task dependencies, extended criteria and prior evidence are in the [pre-consolidation tracker](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md#todo).

## Blocked

- **FP-063 — Controlled private activation.** Separate authorization; exact release/images, security disposition, backup/restore and rollback, isolated browser/Worker/runtime qualification. No deployment from this tracker.
- **FP-055 — Public packaged distribution.** Personal local use only; no public installer, hosting or OCI distribution approved. Review third-party artwork/model/voice/font/codec terms, SBOM, notices and source obligations.

## AI direction and spending policy

`gemma4:12b` is the sole approved model for new local inference. Optional hosted roster remains `openai/gpt-oss-120b`, `openai/gpt-5-mini`, `openai/gpt-5.2`. Exact eligibility, current dated rates, fresh explicit consent, immutable cumulative budget, reservations and recorded usage are mandatory. No silent paid fallback, budget reset or replay of ambiguous outcomes. See [provider guide](docs/ai-providers.md) and [historical policy](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md#ai-direction-and-spending-policy).

## Implemented

The following stable task IDs are closed under their original recorded scope, not necessarily every future enhancement. Full completion records and criteria are preserved in the [frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md#implemented).

- [x] FP-061 — Selectable AI providers, model capabilities and reliable generation
- [x] FP-059 — Improve long-form documentary generation
- [x] FP-058 — Implement narration-synchronized choreography
- [x] FP-057 — Implement object-level animations
- [x] FP-056 — Extend the visual object library
- [x] FP-038 — Themes and reusable brand presets
- [x] FP-037 — Character animation and scene library expansion
- [x] FP-036 — Optional ComfyUI illustration provider
- [x] FP-052 — Strengthen factual and editorial review
- [x] FP-051 — Benchmark narration correction models and improve failure guidance
- [x] FP-035 — Setup, CI and release documentation
- [x] FP-054 — Clarify container storage and memory diagnostics
- [x] FP-053 — Residual dependency security and release risk disposition
- [x] FP-034 — Licensing, accessibility and editorial review
- [x] FP-033 — Performance and hardware benchmarking
- [x] FP-032 — Security and privacy review
- [x] FP-031 — Expand automated test coverage
- [x] FP-030 — Validate MVP end to end
- [x] FP-049 — Measured-duration-assisted narration correction
- [x] FP-050 — Consolidate the Creator Studio workspace
- [x] FP-048 — Improve semantic visual planning and chart provenance
- [x] FP-029 — Build export and render history UI
- [x] FP-047 — Tighten narration duration targeting
- [x] FP-027 — Embed Remotion Player and timeline preview
- [x] FP-028 — Support landscape and portrait layouts
- [x] FP-046 — Containerize studio and render worker
- [x] FP-026 — Build media preparation and caption editing UI
- [x] FP-000 — Establish repository and architecture documentation
- [x] FP-044 — Add initial Docker Compose infrastructure configuration
- [x] FP-045 — Verify local PostgreSQL in Docker Compose
- [x] FP-001 — Initialize the workspace
- [x] FP-002 — Local configuration and runtime diagnostics
- [x] FP-003 — Define storyboard and domain contracts
- [x] FP-004 — Implement the Ollama provider
- [x] FP-005 — Generate scripts and storyboards
- [x] FP-006 — Initialize Remotion compositions
- [x] FP-007 — Build the initial animation registry
- [x] FP-008 — Compile a silent timeline
- [x] FP-009 — Build the first end-to-end CLI
- [x] FP-010 — Define media provider interfaces and asset storage
- [x] FP-011 — Integrate local text-to-speech
- [x] FP-012 — Implement FFmpeg / ffprobe media utilities
- [x] FP-013 — Add caption timing and alignment
- [x] FP-014 — Compile the audio-first timeline
- [x] FP-015 — Render a narrated video
- [x] FP-016 — Implement PostgreSQL persistence
- [x] FP-017 — Implement project revision lifecycle
- [x] FP-018 — Build durable job queue and worker
- [x] FP-019 — Implement workflow orchestration
- [x] FP-020 — Add artifact caching and invalidation
- [x] FP-021 — Harden rendering jobs and cancellation
- [x] FP-022 — Implement the local application API
- [x] FP-023 — Build the Next.js studio shell
- [x] FP-024 — Build the creative brief and generation UI
- [x] FP-025 — Build the storyboard editor

## Publication gate

Accurate claims, coherent visual storytelling, meaningful motion, mobile/desktop readability, natural synchronized narration, audio mastering, exact artwork rights and full-playback review. Obtain explicit owner approval of the exact final export and publication package. Technical tests and sampled-frame inspection alone do not authorize publication.

## Historical records

All earlier requirements, evidence fingerprints and superseded commands are preserved at [3957ce2](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md) and the [original frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md).
