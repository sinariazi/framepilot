# FramePilot — Active implementation tracker

> Updated: 2026-12-10 · Branch: main · Current milestone: M6 / FP-060
>
> [Architecture and setup](README.md) · [Frozen full historical tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md)

This file is the current execution queue. The frozen tracker preserves every earlier task, acceptance criterion, qualification record, model receipt reference and superseded plan. It is historical evidence, not authorization to repeat old experiments.

## Current focus

**FP-060 — HyperFrames-first experimental visual production.** HyperFrames is the selected primary experimental backend, not an activated production replacement. Keep the existing Remotion workflow, modular documentary generation, local narration, captions, storage, queue, approval and FFmpeg assembly intact. Freeze expansion of the custom general-purpose animation engine.

The first authored comparison passed technical verification but did not meet publication quality. Maintainer feedback (2026-12-10): replace the old visual identity with new professional illustration packs, especially recognizable architecture symbols. Keep legacy artwork only for historical compatibility and explicit diagnostic comparison. Prioritize C4-inspired architecture communication and channel-specific editorial art, not another custom animation engine.

## Working agreement

- Work directly on main; no new development branches. Inspect actual source and preserve existing behavior and historical evidence.
- Keep stable FP task IDs, dependencies and acceptance gates. Record actual verification and blockers; move tasks to Implemented only after acceptance.
- Run repository-pinned Prettier on changed supported files, whitespace checks and relevant tests, types, lint and build. Connector-only changes must disclose unexecuted checks and be locally qualified before use.
- Prefer established free local libraries and small vertical experiments over bespoke infrastructure. No new paid service, hosted model request, production activation or publication without separate explicit authorization.
- Preserve immutable source revisions, receipts, budgets, historical model IDs and rejected artifacts. Never mark a technical render or a sampled-frame review as publication approval.
- Keep credentials, private media, database snapshots and runtime artifacts out of Git. Do not execute arbitrary model-authored code until enforceable isolation is qualified.

## In progress

### [ ] FP-060 — Reusable visual packs and backend-first illustrated production

Dependencies: FP-038, FP-056, FP-057, FP-058, FP-059, FP-061. Original scope and evidence remain in the [historical tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md#fp-060--expand-reusable-visual-packs-and-illustrated-motion-graphics). The backend-first decision supersedes the earlier custom-engine expansion plan, not its editorial or safety gates.

| Stage | Status | Acceptance |
| --- | --- | --- |
| 1. Baseline | Technical pass | Original 23.6 s diagnostic in both formats; 1,881 tests passed, two skipped |
| 2. HyperFrames comparison | Technical pass | Exact narration/captions, 708 frames at 30 fps in both formats, no hosted inference |
| 3. Backend adapter and privacy | Technical pass | Narrow private renderer contract, external staging, telemetry opt-out verified locally, bounded execution, media checks |
| 4. Reusable visual components | In progress | Rich illustrated mechanisms, environments and characters; modular compositions; both orientations; licensed and versioned assets |
| 5. AI-assisted composition | Pending | Constrained authoring with real local model evaluation; executable output only inside qualified isolation |
| 6. Automatic references | Pending | Systems of Tomorrow and The Human Paradox, 60–90 s each, landscape and portrait, complete playback and review |
| 7. Long-form and brand consistency | Pending | Modular documentary and six-video acceptance (references count), measured quality and reuse; no automatic publication |

#### Immediate implementation order

1. Extract a narrow, reusable HyperFrames render adapter from the private benchmark; retain the fixed historical benchmark as a regression fixture. Verify exact dimensions, frame count, duration, codec and audio/caption preservation. Do not wire into production yet.
2. Build small modular compositions with GSAP and new curated third-party artwork. For architecture, use conventional generic symbols and labeled directed relationships, system/deployment boundaries, and official provider icons only for actual vendor-specific services. Evaluate D2 or another existing automatic layout tool for larger diagrams rather than inventing a layout engine. For editorial scenes, curate new full-scene illustrations, characters and reusable licensed animation packs. Keep legacy SVG artwork opt-in; maintain version, rights, attribution and provenance.
3. Demonstrate visual variety across two unrelated topics: technical mechanisms and human psychology. Show interactions, cause and effect, meaningful motion, strong focal points, environmental context and independent portrait framing. Avoid cards as the default visual language.
4. Qualify reproducibility, failure handling and resource limits. A sanitized environment and private HOME are not a security sandbox. Before any automatic executable composition, prove filesystem/network isolation, credential denial, trusted dependencies and assets, bounded resource consumption and adversarial tests. Until then use reviewed repository-authored compositions only.
5. Connect the winning visual path to the existing measured timeline, queue, immutable revision/artifact receipts, preview and approval workflow. Preserve existing Remotion compatibility and historical exports.
6. Generate both automatic reference videos with no hidden authored substitute. Use local inference first where viable; any hosted experiment requires fresh authorization. Assess actual full playback, factual claims, timing, audio, rights and brand consistency. Complete FP-041 and FP-040 before publication-quality long-form scale.

#### Evidence and open issues

- Source baseline `8094ee5`: formatting, 81 focused tests, 1,881 full tests (175 files, two skips), typecheck, lint and both rejected diagnostic renders passed. Only main remained.
- HyperFrames 0.10.25 / GSAP 3.14.2 at `ddff5cf`: landscape 11.120 s, portrait 10.162 s versus previous 41.537 s and 41.090 s. Different compositions, worker counts and timing boundaries; not a controlled renderer benchmark.
- Both output fingerprints matched uploaded reports. Sampled-frame review and decoded audio equality passed; editorial HOLD remains. Landscape hash `17449ebe3b3483eb6597bfa663674176ea73bd2a893858a41ea7b48d96321db8`; portrait hash `33f6699c15c1a24377fdd8f22fac3d80730a630415ac4a61f364fa9a2ce6c8bc`.
- First run: zero lint errors, seven structural warnings per orientation; browser checks exited zero. Split compositions rather than suppress warnings. Telemetry and project .env discovery prompted external staging and opt-out changes (`db74f9d`, `4b69e1a`); qualified at `d31de20` with explicit telemetry-disabled confirmation and external tooling/render directories. No credential transmission established.
- Reusable private renderer adapter committed at `46b110d`, benchmark integration at `2303bce`, and six offline contract tests at `e68daf9`. Exact scene limits: 1080p in either orientation, 30 fps, 1–3,600 frames. Process-group timeout termination, external staging, immutable input comparison and complete final decode are implemented; owner execution passed at `d31de20`: all six adapter tests, documentation formatting, Python syntax, shell syntax and both full media checks. Repeated output hashes were identical to the first authored benchmark; measured render command times 10.474 s and 9.776 s. External staging and telemetry opt-out verified; no project .env discovery message in this run. No new production dependencies or migrations.
- Next visual slice: existing artwork export from React/SVG components (`528f1ec`), shared CSS and two separate reviewed GSAP compositions (`827e5f7`, `02c0d35`, `cbe814d`), visual-study runner (`d0da913`, `15fa9d5`). Seven original artwork variants reuse existing controller, tool, service, equipment hall, study environment and desk character in two poses. Export is opt-in to a fresh private tmp directory; manifest records SHA-256, source path and MIT license. Four silent 8 s, 240-frame design studies are planned in both orientations; no original narration changed, no TTS, no inference. Artwork export and its two tests passed at `8f27839`; the four old-artwork study renders were intentionally deferred. These authored studies do not establish automatic generation or qualify publication.
- Owner run at `653488a`: formatting, existing 1,881 tests (175 files, two skips), typecheck, lint and six Python adapter tests passed. Artwork export did not execute: Vitest includes only `*.test.ts`, not `*.test.tsx`. Corrected by converting the artwork test to `.test.ts` using React createElement and updating runner/docs; no claim of export or old cross-topic render success. The old studies are now compatibility fixtures rather than preferred art direction.
- New architecture pack: 15 exact upstream Tabler SVGs pinned to v3.34.1, with source paths, Git blob fingerprints and upstream MIT license in `experiments/hyperframes/assets/tabler-architecture-v1.json` (`dea500a`). Reviewed 12 s load-balancing architecture study, separate landscape and portrait layouts, recognizable client/load balancer/API replicas/database, labeled connections, boundary and animated illustrative request routing. Source and adapter runner committed (`708e832`, `cf2c994`, `eee3308`, `684144d`, `7aadbc1`). Owner qualification at `8f27839`: corrected artwork export 2/2, Python contracts 9/9, formatting, typecheck and lint passed; both 12 s / 360-frame architecture renders decoded and browser checks exited zero. Renderer-reported times 6.7 s landscape and 6.2 s portrait. Zero hosted inference; evidence `tmp/fp060-architecture-study-cl9r8c_j`. One initial caption visibility lint warning per format; fixed by declaring inactive captions hidden in CSS before timeline initialization (`ad06226`), with source regression assertion (`409063c`). Correction qualified by owner at `0fce034`: ten Python tests passed, zero HyperFrames lint errors/warnings and browser exit 0 in both orientations. Uploaded MP4 fingerprints matched reports; sampled review of six frames per orientation including frame zero confirmed no overlapping initial captions. Render-command times 6.915 s landscape / 6.955 s portrait. Evidence `tmp/fp060-architecture-study-ymp5s9y2`. Silent diagram is technically clear but still presentation-like; editorial HOLD. The example is vendor-neutral and does not establish formal diagram notation certification or editorial approval.
- Next: source and review official AWS/Azure/Google Cloud icon packs under their actual terms; no blanket redistribution rights claimed. New editorial artwork for human behavior is still pending. First candidate: [Open Peeps](https://openpeeps.com/), creator-confirmed CC0 reusable modular characters, and [Open Doodles](https://www.pablostanley.com/work/open-doodles), creator-confirmed CC0 editorial scenes. Review actual SVG files and choose consistent poses and scene assets before import; direct Open Peeps asset retrieval was unavailable in the connector session. Open Meadows is a promising specialized psychology pack but its landing page uses inconsistent CC BY / CC BY-SA wording; defer until exact asset terms are resolved. Do not copy competitors or use generic technical icons as a substitute for illustration. Prioritize actual design quality and asset reuse, not sheer asset count.
- Maintainer direction (2026-12-10): use recognizable, professionally designed standard objects from established free sources; do not generate or hand-draw low-quality substitute assets. Architecture uses correct domain notation and approved vendor-specific symbols when relevant; editorial visuals use consistent curated full-color illustrations or professionally modeled 3D assets. Icons alone are not sufficient for publication quality.
- New reviewed-source preparation: 15 Microsoft Fluent Color SVGs pinned to exact upstream commit `1ffb34c752ecf5d402f04cfb4b392c77f57c54bc` and Git blob fingerprints (`496a5db`); source license confirmed MIT. All source SVGs inspected for element families, external references and style attributes. The local opt-in importer verifies bytes/license and passive SVG constraints and creates an offline gallery and per-asset SHA-256 manifest (`fc1d04e`). These are **review candidates for illustrative inserts**, not an architecture icon replacement or the selected final channel art style. Owner execution at `009f4db` passed all 17 Python tests and formatting; D2 v0.11.0 installed. Python 3.15 TLS certificate verification blocked the first license download before asset or D2 output was produced. Fixed by bundling all 15 original SVGs and the original license in two checked-in JSON files (`944ebf9`, `73f8dcc`), replacing network retrieval with hash-verified offline preparation (`86ce06a`), and adding actual-bundle and tamper/missing-asset tests (`e67aa0c`). No TLS bypass or global Python change. Owner qualification at `c3ae502`: 19/19 Python tests, formatting and clean main synchronization passed; all 15 bundled SVGs and license were verified and the offline gallery was prepared at `tmp/fp060-object-library-wo07k_q0`. Zero artwork download or hosted model requests. Visual approval pending.
- Automatic diagram layout: D2 with ELK (free local CLI, MPL-2.0) exports both directions of the same reviewed topology, using bundled local Tabler symbols rather than manual node coordinates (`5347647`). Seven offline source/import tests added (`43f58c2`); initial 17-test suite passed. D2 v0.11.0 installed and both real ELK layout compilations succeeded at `c3ae502` (reported compilation times 17.731 ms and 4.136 ms). Evidence `tmp/fp060-d2-layout-uoetbhh7`; actual SVG visual inspection remains pending. Do not execute arbitrary model-authored D2 files or claim general automatic scene composition yet.
- Rich 3D artwork: evaluate creator-sourced [Poly Haven](https://polyhaven.com/) CC0 professionally made objects and [Kenney Furniture Kit](https://kenney.nl/assets/furniture-kit) CC0 stylized environment assets; [Quaternius modular character packs](https://quaternius.com/packs/ultimatemodularcharacters.html) are a CC0 candidate with existing animations. Exact selected files, licenses, and visual previews must be reviewed before import. Kenney archive download was unavailable in the connector/container session; no 3D pack imported. Use established Blender or Three.js local rendering for vetted models, not a bespoke 3D engine. Match asset style to channel and scene, and keep source files, fingerprints and notices. No new paid service. Official cloud icons and editorial character pack retrieval remain pending. Do not mix styles indiscriminately.
- Unified private asset registry implemented (`aa97f0f`), with seven contract tests (`3e83fff`). Reuses both existing verified packs, exposes only approved metadata for a specified purpose/style, and resolves exact asset IDs only when concept/purpose/style and a trusted operator review match. Review binds exact registry and asset hashes, licenses and intended use; all 30 assets start pending. Missing, rejected, cross-style, stale or semantically wrong assets fail closed. No URL/markup/legacy fallback. This is a private selection contract, not yet integrated with production AI, and the local JSON review is a trusted operator input rather than authenticated approval. Owner qualification at `75a5a02`: all 26 Python tests, formatting and clean main passed. Combined gallery and review template produced at `tmp/fp060-asset-registry-4ewac2_z`; all 30 assets pending and selection HOLD. Owner screenshot confirms a legible, correctly connected portrait D2 layout, but not publication-quality presentation.
- Maintainer request: import complete available official AWS, Google Cloud, Microsoft Azure and additional Microsoft architecture collections; official Kubernetes component symbols plus Docker, Git, Kubernetes, OpenAI, Claude/Anthropic and Apache Kafka logos. Corporate marks are separate. Use official architecture centers as references for original demonstrations; do not copy all documentation diagrams or assume permission to publish provider artwork. Source catalog (`3bf011c`, `2c2bac0`), public acquisition helper (`33e291d`), private offline SVG/PNG importer (`74a0195`, `df99471`) and seven contract tests (`7abd25a`) committed. Eighteen source packs defined, not eighteen imported packs. Store downloaded originals in a private local inbox outside Git. Terms-gated or unavailable logo packs require operator retrieval; file names are not trusted semantic identities. Import preserves exact bytes and source fingerprints; missing and unsupported assets remain explicit. All vendor candidates HOLD, separate from the qualified 30-asset registry until exact semantic mapping, rights and editorial review. Owner qualification at `2c347f0`: all 33 Python tests, formatting and clean main passed. Public acquisition completed, including official Kubernetes community revision `6b3f7ddfede879bf12abbf58bd4d1fdaf31e7bf6` and CNCF artwork revision `2ccc6e6ad8d78c6c7bd10cd49dc64565c5d31995`. Evidence `tmp/fp060-official-assets-ry0ip1ye`: 4,306 files from six collections (AWS 4,035, GCP 74, Kubernetes brand 174, Git 2, Anthropic 20, Kafka 1); 209 quarantine entries (GCP 16, Kubernetes resources 76, Kubernetes brand 111, Anthropic 6); 11 packs missing, one resource pack with zero usable candidates. No hosted inference. All vendor assets HOLD. Owner screenshots confirm successful AWS display, repeated size/format variants, readable generic Tabler diagrams and intact Fluent conceptual artwork; no blanket editorial or rights approval.
- Searchable official review index implemented (`ebc2939`, tests `1c80a96`): offline verification of all retained file hashes; conservative AWS filename/size/format grouping with SVG preview preference, preserved source categories, variants and archive identity; non-AWS marks remain separate. Provider filtering, text search and exact quarantine-reason counts. Index groups are not semantic identities or approvals. Owner qualification at `a559365`: 37/37 Python tests passed, all 4,306 file hashes verified, 1,539 review groups (AWS 1,268), clean main. Evidence `tmp/fp060-official-index-oi9n8gnq`. Exact quarantine breakdown: 124 stylesheet elements, 76 Inkscape namedview elements, six Adobe sfw elements, three oversized PNGs. No approvals. Do not re-download the existing packs or modify their evidence.
- Compatibility fix (`dd4e005`, tests `344a979`): inspected actual pinned Kubernetes pod SVG and CNCF Kubernetes logo. Accept a restricted static CSS drawing subset and scoped Inkscape/Sodipodi/RDF metadata vocabulary without rewriting original bytes; continue rejecting external references, executable elements, at-rules, CSS escapes and unsupported metadata. Adobe sfw and oversized PNGs remain quarantined. Owner qualification at `3661bd1`: all 42 tests, formatting and clean main passed. Reimport yielded 4,489 candidates and 26 quarantines (183 recovered): GCP 90/90, Anthropic 26/26, Kubernetes resources 74/76, branding 261/285; AWS 4,035, Git 2 and Kafka 1 unchanged. Remaining reasons: two SVG links, 15 stylesheet declarations, six SVG declarations and three oversized PNGs. Index 1,722 review groups; exact ten AWS service candidates resolved. Evidence `tmp/fp060-official-assets-3ck8o2xe` and `tmp/fp060-official-index-0su5ja07`. Zero hosted inference and approvals. Do not relax the remaining gates simply to reach 100% import.
- AWS reference shortlist (`7e15582`, test `4e21248`): exact source filename candidates for ten common services, with asset IDs, hashes, source members, and explicit missing/ambiguous states. All remain HOLD, no automatic approval or fuzzy substitution. First target is a serverless API example (API Gateway, Lambda, DynamoDB, CloudWatch). Owner qualification at `3661bd1` found all ten exact-name candidates with SVG hashes and no ambiguity; rights and editorial approval remain pending.
- Structured AWS plan preview implemented (fixture `7e3c36e`, compiler `5ce6f3b`, six new tests `5dbdcdb`, runner `9c319c1`). Bounded data-only topology, known concepts/relations, compiler-assigned D2 identifiers, exact candidate fingerprints, local original SVGs, independent ELK orientation, edge highlight per frame-timed beat and trusted GSAP transitions/progress. Explicit private review preview only; vendor selection remains HOLD and the generic client uses the source-verified Tabler symbol. Four beats / 480 frames / 16 seconds, both orientations. No narration, moving packets, AI inference, production integration, live cloud operation or publication. Owner run at `8037416`: all 48 offline tests and formatting passed; verified retained assets staged and all four landscape D2 diagrams compiled successfully with identical viewBox. HyperFrames lint blocked the first render on `gsap_css_transform_conflict` for the progress indicator. No completed video or portrait run. Fixed CSS initial width and explicit GSAP width tween (`b82faa3`) with a regression test for both orientations (`6fdddf2`). Owner qualification at `474e3cb`: 49/49 tests passed, eight D2 stages compiled (stable extents within each orientation), both HyperFrames lint runs zero errors/warnings and browser exit 0. Both 480-frame/16 s silent MP4s rendered, complete media verification passed, clean main. Report render-command times 7.773 s landscape and 7.456 s portrait. Uploaded plan and both MP4 fingerprints matched; sampled six frames per orientation including frame zero and each explanation beat. Official service marks recognizable and correct edges highlighted; large empty areas (particularly portrait), small node/edge labels and mostly static presentation. Editorial/rights HOLD. Evidence `tmp/fp060-aws-plan-preview-wz9xlbkm`.
- Motion/framing iteration (`9736878`, `9f03c31`, `101fcbd`): larger node symbols and labels, more diagram space, instant beat transitions, separate passive geometry overlay extracted from the uniquely highlighted D2 connection, GSAP time-driven marker along browser SVG path length. Original D2 artwork stays a separate image; only validated path and coordinate attributes are reconstructed, not arbitrary source markup. Missing/ambiguous route geometry fails closed. Overlay SHA-256 recorded per stage. Owner qualification at `bb9e0fd`: 51/51 tests, clean main, eight D2 stages, zero lint errors/warnings and browser exit 0 in both orientations. Exact 480-frame/16 s media and uploaded plan/video hashes verified; render-command times 8.010 s landscape and 7.605 s portrait. Inspected 24 frames, three within each beat per orientation; markers visibly advance on the appropriate routes in every beat. Framing improved but small markers, unused space and static presentation still limit editorial quality. Evidence `tmp/fp060-aws-plan-preview-rynqr9y9`. Editorial/rights HOLD; no hosted inference.
- Measured narrated reference implemented (`1a1903c`, `103a444`, `6ae1e78`, `d43662d`, `daab0b0`): authored version-2 ten-beat request/response plan, seven directed edges, existing pinned local Kokoro v1.0 / wrapper 0.6.1 / Sarah voice, original per-beat mono 24 kHz PCM, exact sample-derived 30-fps beat lengths with lead/tail silence and no speech truncation, beat-level SRT, one AAC encode reused across both orientations with decoded audio equality checked. Version-1 bounds preserved, version-2 max 12 seconds per beat and 90 seconds total; actual 60–90 s target measured and reported, not forced. No new provider or model download, no AI-generated plan, no production or publication changes. Owner qualification at `8e40540`: 56/56 offline tests, clean main, all ten local Kokoro beats, 87.3 s / 2,619 frames at 30 fps, 20 compiled D2 stages, zero lint errors/warnings and browser exit 0 in both orientations. Exact uploaded plan and MP4 hashes matched; speech report equals summary narration. Independent AAC decoding produced identical audio across both orientations (local decoder hash differs from Mac report; no cross-version bit-exact claim). Report render times 30.239 s / 29.715 s. Evidence `tmp/fp060-aws-narrated-preview-oibyaabd`; speech `tmp/fp060-aws-local-speech-luwejn37`. Ten sampled frames per orientation show correct forward/return routes and readable full-beat captions, but essentially one static composition, small diagram/marker and unused space; editorial HOLD. Listening and word-level timing not independently qualified.
- Local AI proposal pilot (`7bf1ff2`, `c24bd86`, `76b1f26`): one explicit Qwen3:4b inference via fixed loopback Ollama API, installed model digest prefix must match recorded ID and full digest is retained/compared before and after generation. No model downloads, hosted fallback, production writes, speech or rendering. New small-file S3 retrieval topic uses a constrained known graph and optional CloudWatch, exact available service candidates, strict JSON schema, independent topology/causal-first-occurrence checks and bounded 130–180-word script. Proposed overview, route-flow, service-focus and summary modes are separate editorial metadata, not yet rendered. Retain raw response and report; rejected proposals fail closed; no automatic retries or approval. Owner run at `f39ecef`: 63/63 tests and formatting passed; Ollama 0.40.21 and installed Qwen3:4b ID 359d7dd4bcda verified. One real local proposal reached the independent topology validator but was rejected with `Incorrect S3 reference topology`. Evidence `tmp/fp060-local-ai-plan-0d0d9597` retained; exact incorrect edges not yet inspected because raw response was not supplied. No speech or video rendering; no hosted fallback.
- Fixed-pattern editorial mode (`6e461fe`, tests `37ffcd4`): keep the original rejected topology experiment intact. New explicit `--fixed-topology` uses compiler-owned S3 small-text reference with four nodes, six directed edges and eight ordered editorial slots. Model only returns title, captions and allowed visual modes for named slots; no topology fields accepted. Reconstruct in canonical order, validate through existing graph, asset, word-budget and text gates. Preserve pattern/request/response and report hashes. All output remains HOLD; topology is authored, not AI-generated or independently validated against a live deployment. Owner run at `19102d4`: fixed-pattern request completed in 15.273 s; request, response and pattern fingerprints independently matched uploaded report. Eight named slots and all four allowed modes passed the structural gates (one overview, four route-flow, two service-focus, one summary). Exact script has 105 words, below original 130–180 word budget; final status REJECTED_PROPOSAL. Evidence `tmp/fp060-local-ai-plan-sdni8jv3`. No new speech/render or hosted fallback. Uploaded terminal excerpt omits the test summary, so latest test count not independently confirmed. Narration also needs editorial correction of security/permissions claims.
- Short-form private replay and visual diversity (`41898a5`, `2d83a05`, `b7b0dad`, `c2bd7de`, `baa81e4`, `ac75e4f`): retain original 130–180-word policy and exact historical rejection. Explicit diagnostic budget 80–180 words; verify all four retained file fingerprints, reproduce rejection, compile exact unchanged 105-word model script and eight modes without another LLM request. New distinct overview, animated route, service-focus pair and service recap compositions; use existing official icons and local Kokoro timing. Preserve original evidence, replay receipt, plan, measured speech and editorial plan. No automatic editorial approval; security/permissions caveats remain. Four new tests and actual synthesis/render pending. No new hosted inference or production changes.
- **Next gate:** run exact short-proposal replay once, inspect both actual outputs and measured duration (not forced to 60–90 s), correct composition and factual narration before any publication. Then generalize pattern and scene libraries and integrate with production. Missing Azure, Docker and OpenAI acquisitions remain parallel. No more local LLM retries solely to satisfy a minimum word count.
- No automatic AI composition, production integration, new inference or publication is qualified. Preserve original reference media and earlier provider evidence; see the frozen tracker for exact receipts and preparation paths.

## TODO

### [ ] FP-041 — Background music and sound effects
- Priority: Immediately after FP-060's usable visual reference path, before full publication-quality documentaries. Use the existing audio-first timeline/FFmpeg and brand/profile infrastructure; no new audio engine required.
- Add a small curated rights-cleared local music/SFX library or creator-imported tracks, versioned provenance, channel defaults and bounded cue placement/fades/ducking. Preserve speech as the foreground, measured duration/caption timing, immutable audio settings and existing narration-only compatibility. Add a consistent output loudness/true-peak and clipping check with a documented target suitable for intended distribution; measure rather than assume normalization. Listen to both full reference mixes for natural pace, pronunciation, continuity and intelligibility; evaluate alternate calibrated local voices or optional authorized TTS only if listening identifies a real problem. Keep the existing Sarah/1 calibrated path until replacement pacing is measured. Music is optional where editorially inappropriate.
- Acceptance supplement: demonstrate editable/removable music/SFX, smooth transitions between measured episodes, stable speech level and ducking, rights/attribution, actual complete listening review and no caption drift on both reference channels; preserve original approved exports. Reuse the accepted mix in the long-form publication benchmark.
- Depends on: FP-012, FP-035.
- Support user-provided or appropriately licensed audio, volume automation, fades and narration ducking with explicit licensing metadata.
- Acceptance: mixed output preserves intelligible narration and avoids clipping; users can remove or replace any track.

### [ ] FP-040 — Thumbnail generation and short-form adaptations
- Priority: After FP-041 (may prepare nondependent assets alongside audio work without delaying FP-060). Deliver a complete publication package from an approved video, not automated upload.
- Reuse the exact channel profile/assets for editable landscape thumbnails, mobile-readable focal point and limited text, title, truthful description, claim/source references, chapters where useful, applicable disclosure fields and SRT/VTT. Generate a separately reviewed portrait Short with its own coherent hook/ending, selected/re-edited narration and visual reflow; do not merely crop a documentary or imply facts not supported by the approved source. Preserve existing approval and historical assets.
- Acceptance supplement: produce and review actual thumbnail and metadata packages and independent portrait adaptations for both benchmark channels. Verify accurate claims, distinct consistent brand identities, readable small-size composition, safe zones and exact correspondence with the approved export; record rights and operator publication decision. No automatic upload authorization.
- Depends on: FP-028, FP-035.
- Create editable thumbnail compositions and selected-scene short-form versions with narrative context and portrait reflow.
- Acceptance: export a thumbnail and a separately previewed vertical short from an existing project without corrupting the original revision.

### [ ] FP-043 — Evaluate batch and extensible production
- Priority: After first publishable reference videos and controlled activation; actual production throughput and review workload determine scope. Start with two channels, topic queue, reusable channel defaults and bounded batch job submission using existing durable queue; optional schedule, export/package handoff and explicit publish approval. Add automated uploading/scheduling only when platform integration, account authorization, disclosure and editorial hold semantics are qualified; no unattended publication of unapproved artifacts. Measure cost, wall time, failures and manual review capacity before increasing concurrency or number of channels. No premature multi-user/distributed infrastructure.
- Depends on: FP-033, FP-035.
- Evaluate batch rendering, plugin-style trusted scene registration, alternative providers and possible multi-user infrastructure only when usage justifies it.
- Acceptance: document measured needs and architecture decisions; do not introduce distributed infrastructure without evidence. Create follow-up implementation tasks for approved changes.

### [ ] FP-042 — Advanced timeline and keyframe editing
- Priority: Deferred until a demonstrated manual editing need blocks a reference or actual publication. Reuse existing scene/choreography controls first; do not make a general-purpose keyframe editor a first-video prerequisite.
- Depends on: FP-027, FP-035.
- Add editable scene timing, animation parameters, keyframes, transitions and undo/redo while maintaining manifest validation.
- Acceptance: user edits are reflected in preview/export and persisted without invalid frame ranges.

### [ ] FP-062 — Optional expanded provider management and usage reporting
- Priority: After FP-060, or earlier only if a real workflow needs it. Depends on: FP-061.
- Extend management of the approved model roster only when actual demand warrants: installed local model status, explicit persisted defaults and project/operation overrides, capability-aware routing, and optional cost and usage view. Channel profile inheritance belongs to FP-060; default remains local-only, hosted consent stays explicit. Additional model discovery is out of current scope.
- Acceptance: expose only supported/verified capabilities, distinguish unknown/stale pricing and billing from estimates, retain model/provenance/consent/recovery boundaries, prove compatibility and real model behavior for any newly advertised operation. No automatic paid fallback, broad catalog or mandatory cloud dependency. Reuse existing comparison evidence, do not repeat paid runs merely for completeness. Optional, not a prerequisite to FP-060.

### [ ] FP-064 — Optional modular recovery and selective episode regeneration efficiency
- Priority: Deferred until interrupted real production or correction workloads justify it. Depends on: FP-059, FP-061.
- Evaluate bounded explicit post-crash/cross-job paid continuation, chapter-local generation/edit UI and independently cached/reused episode renders. Existing safe active-job recovery, offline complete-ledger publication, immutable approvals and selective scene editing remain the supported paths. Do not reopen a terminal job, reset an allowance or charge again for accepted work.
- Acceptance: only implement needed capabilities with immutable evidence/cap/identity, lease and cancellation fencing, verified media and changed-episode isolation, exact original approvals and historical exports preserved. Unknown charges remain reserved; unsealed/ambiguous history stays fail-closed. No automatic crash recovery claimed today. No new spend or activation authorization.

### [ ] FP-039 — Multilingual production
- Depends on: FP-013, FP-035.
- Support localized scripts, compatible voices, language-aware captions and per-language audio timing.
- Acceptance: produce verified samples in at least two supported languages with layout and synchronization checks.

---

## Blocked

### [ ] FP-063 — Controlled private activation of the current modular production engine

Dependencies: FP-059, FP-061, FP-053, FP-035. Requires separate authorization, exact release/image and migration ledger, security disposition, backup/restore and rollback rehearsal, isolated runtime/browser/Worker qualification and controlled cutover. Production remains on its previously qualified release. Do not deploy from this tracker. Full criteria and prior evidence: [historical FP-063](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md#fp-063--controlled-private-activation-of-the-current-modular-production-engine).

### [ ] FP-055 — Public packaged-distribution compliance

Dependencies: FP-034, FP-053. Deferred by maintainer: personal local use only. No public installers, OCI distribution or hosted access approved. Artifact-specific licenses, model/voice/font/codec notices, source obligations, SBOM, provenance and any necessary vendor clearance remain required before distribution. See [historical FP-055](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md#fp-055--public-packaged-distribution-compliance).

## AI direction and spending policy

Only approved model roster for new work; historical identities remain readable.

| Model | Intended role |
| --- | --- |
| `qwen3:4b` | Credential-free local operations; demanding creative quality unqualified |
| `openai/gpt-oss-120b` | Optional economical structured generation |
| `openai/gpt-5-mini` | Routine hosted creative generation |
| `openai/gpt-5.2` | Demanding narrative and visual direction |

No new hosted requests authorized. Require exact model access, dated rates, explicit consent and original cumulative budget binding before hosted execution. Preserve reservations, unknown usage, recovery identity and authenticated receipts. No silent substitution, automatic paid fallback, budget reset or replay of ambiguous outcomes. See [provider guide](docs/ai-providers.md) and [full historical policy](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md#ai-direction-and-spending-policy).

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

A publishable video requires accurate claims, coherent visual storytelling, purposeful motion, readable mobile/desktop composition and captions, natural narration, synchronized audio, rights/provenance, complete playback review and explicit approval of the exact export. Technical success alone is insufficient. No unattended publication.

## Historical records

The [complete tracker as of 2026-12-10](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md) is retained at an immutable Git commit, including every completed task, old roadmap, migration and activation record, qualification command, provider policy and evidence reference. Do not execute superseded instructions. Subsequent work belongs in this concise tracker or a linked task-specific evidence document.
