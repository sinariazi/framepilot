# Historical benchmarks and renderer experiments

Private FP-060 qualification fixtures and unqualified new experiments. The maintained technical-video implementation and artwork bundles now live in [the video package](../../packages/video/python/framepilot_video/README.md). Existing script names are compatibility entry points where appropriate. This directory is not an activated production backend or publication approval.

## Run the retained comparison

Prerequisites: macOS or a compatible local environment, Node/npm, Python 3, FFmpeg and ffprobe. The runner installs pinned HyperFrames 0.10.25 and GSAP 3.14.2 into a private directory outside the repository, with Node 22.22.2 when needed. Internet access is required for initial dependencies/browser installation; no hosted model calls are made.

From the repository root, using the retained diagnostic directories:

```bash
bash experiments/hyperframes/run.sh \
  "$PWD/tmp/fp060-editorial-video-diagnostic-candidate-2-landscape-MMZ9ou" \
  "$PWD/tmp/fp060-editorial-video-diagnostic-candidate-2-portrait-UQBuVI"
```

The runner validates both original diagnostic fingerprints, measured narration and captions, renders trusted HTML/GSAP, stream-copies original audio, verifies 708 frames at 30 fps and writes private comparison evidence under `tmp/fp060-hyperframes-benchmark-*`. It never approves or modifies the baseline.

## Scope

- `agent-tool.html`: first authored technical example, responsive to both output orientations.
- `benchmark.py`: fixed historical input validation, composition preparation and media comparison.
- `render_adapter.py`: reusable private render interface, 1080p/30 fps scene bounds, media verification and process-group timeouts.
- `test_render_adapter.py`: offline contract tests for valid and invalid media, external staging, audit failures, audio mismatch and timeout handling.
- `run.sh`: private installation and execution; telemetry opt-out and external staging were qualified at `d31de20`.

The first run produced both formats at 23.6 seconds with identical decoded narration and zero hosted model calls. The visual review found clearer explanations but dashboard-like staging, small illustrations and unused portrait space. It is not publication-ready.

The narrow adapter passed all six offline contract tests and both real local renders at `d31de20`. The resulting MP4 hashes matched the original HyperFrames comparison exactly. This establishes reproducibility for the fixed benchmark, not for arbitrary compositions. Do not execute arbitrary model-authored HTML/JS: the current external staging and sanitized environment are not a security sandbox. No production changes, paid requests or publication are authorized.

## Legacy cross-topic compatibility studies

`packages/video/src/hyperframes-artwork.test.ts` exports seven existing original SVG artwork variants on explicit request to a fresh private tmp directory. The regular regression test does not write assets unless the opt-in environment variable is set. The export records source paths, MIT license and SHA-256 per asset.

`studies/system.html` and `studies/human.html` use the exported SVGs, a shared stylesheet and GSAP to demonstrate a request/response chain and an interruption/return-to-work sequence. The human study uses pose changes, not continuous character animation. Both are eight-second silent design studies; no narration, automatic AI generation or approval is implied.

Reuse the external tool directory printed by a qualified benchmark run:

```bash
bash experiments/hyperframes/run-studies.sh /path/to/qualified/external/tools
```

The runner validates the asset manifest and tool versions, renders four clips, verifies exact dimensions, 240 frames and complete decoding, and stores private reports under `tmp/fp060-hyperframes-studies-*`. It does not modify existing diagnostic evidence. The new studies and export path require local qualification. They are compatibility diagnostics, not the preferred visual identity.

Third-party software and asset rights remain separate from FramePilot's MIT license. Preserve tool versions, lock fingerprints, media hashes, review findings and asset provenance.

## New architecture asset pack

`packages/video/python/framepilot_video/assets/tabler-architecture-v1.json` contains 15 unmodified upstream Tabler outline SVGs at v3.34.1, with source paths, Git blob hashes and the original MIT license. Generic icons are not official cloud product symbols. Provider-specific diagrams must use the actual provider's authorized icon and service name; see [AWS](https://aws.amazon.com/architecture/icons/), [Azure](https://learn.microsoft.com/en-us/azure/architecture/icons/) and [Google Cloud](https://cloud.google.com/icons).

`architecture_study.py` validates the pack and authors a private 12-second example of request routing to two API replicas sharing a database. The layout is C4-inspired, not a formal C4 model or an automated layout engine. The study is silent and has no editorial approval. Both landscape and portrait use the same topology with independent layouts.

```bash
bash experiments/hyperframes/run-architecture-study.sh /path/to/qualified/external/tools
```

The runner produces two 360-frame clips with media and asset evidence under `tmp/fp060-architecture-study-*`. At `8f27839`, both clips rendered successfully (6.7 s and 6.2 s renderer-reported times), browser checks passed and all nine Python tests passed. A first-frame caption visibility warning was corrected in CSS and qualified at `0fce034`: zero errors/warnings, browser checks passed and both uploaded video hashes matched their reports. Sampled frame-zero review confirmed the caption correction. The result remains presentation-like, not publication-approved. It reuses the previously installed tools; no paid AI calls are made. New editorial artwork and official cloud asset import remain separate tasks; do not copy artwork from other YouTube channels.

## Professional artwork and automatic layout preparation

Use a reviewed asset library before automatic composition. The AI should select known assets by stable ID and describe their relationships and motion, not invent new artwork for standard objects. Never substitute arbitrary model-generated SVG or a misleading technical symbol for a missing asset.

The new `packages/video/python/framepilot_video/assets/fluent-color-objects-v1.json` manifest pins 15 original Microsoft Fluent Color SVGs and the upstream MIT license by exact revision and Git blob fingerprints. They are full-color **illustrative insert candidates**, not architecture symbols or approved channel artwork. Prepare a local review catalog explicitly:

```bash
python3 experiments/hyperframes/prepare_object_library.py --prepare-local-artwork
```

All original SVG bytes and the original MIT license are now bundled in two checked-in JSON files. Preparation reads only those local bundles, verifies upstream fingerprints and passive SVG constraints, and writes a private gallery, license notice, and SHA-256 asset manifest under `tmp/fp060-object-library-*`. Review the actual artwork in `index.html`. The rendering path must use reviewed local files, not download arbitrary URLs. The previous Python TLS failure is avoided entirely; certificate verification has not been disabled. At `c3ae502`, all 19 Python tests and actual offline artwork preparation passed; no download was needed. Visual approval remains pending.

Use D2's existing free ELK layout engine rather than writing another layout algorithm. On macOS, if D2 is not already available, install it with Homebrew (`brew install d2`). Owner installation of v0.11.0 and both actual ELK SVG compilations passed at `c3ae502`. To repeat the evaluation, run:

```bash
python3 experiments/hyperframes/prepare_d2_diagrams.py
```

The evaluation generates landscape-direction and portrait-direction SVG diagrams from the same topology with bundled local Tabler symbols. It records the actual D2 version, source and output hashes and license notice under `tmp/fp060-d2-layout-*`. This is a static auto-layout evaluation, not an integrated animated video or a safe executor for arbitrary model-authored D2 files. No paid calls.

For richer editorial scenes, assess [Poly Haven](https://polyhaven.com/) (CC0), [Kenney Furniture Kit](https://kenney.nl/assets/furniture-kit) (CC0) and [Quaternius modular characters](https://quaternius.com/packs/ultimatemodularcharacters.html) (CC0 for that pack). Prefer vetted reusable 3D models, existing animation clips and consistent visual direction, rendered using Blender or Three.js. Confirm individual files, rights, visible quality and compatibility before approval. No 3D pack has yet been imported; the creator's Kenney archive was not retrievable in the current assistant environment. Do not treat all assets from any website as automatically cleared.

## Shared asset registry

The private `asset_registry.py` combines the two pinned source packs without duplicating artwork. It creates a review gallery, both license notices, a metadata registry and an operator review template:

```bash
python3 experiments/hyperframes/asset_registry.py
```

All 30 assets begin pending. A trusted local operator must review exact assets and record decisions in the separate template; a model must never write or choose that review. The review binds the full registry digest, asset hashes, intended use and style. `approved_catalog` exposes only approved metadata for the chosen purpose and style. `resolve_asset` requires the exact ID and concept to match the trusted scene policy, or raises a selection HOLD. Unknown assets, cross-style substitutions, stale reviews and mismatched concepts are rejected. A list symbol is not automatically a message broker, and a generic container is not a vendor product. The registry does not execute generated markup, retrieve URLs or fall back to legacy artwork.

This is a private selection contract with seven offline tests; it is not an authenticated review service or integrated production AI workflow. Owner qualification at `75a5a02` passed all 26 tests and created the 30-item gallery, with zero approvals. Actual asset review remains pending. A locally edited review file must remain under operator control, and future production approval requires the existing authenticated revision/artifact workflow.

## Official cloud and technology artwork

`packages/video/python/framepilot_video/assets/official-sources-v1.json` lists official download pages, terms, reference documentation and known public file links for AWS, Azure, Google Cloud, Kubernetes resource icons and brand marks, Docker, Git, OpenAI, Anthropic/Claude, Kafka, corporate brands and the Microsoft 365, Entra, Dynamics, Fabric and Power Platform collections. These are source entries, not a claim that the artwork is downloaded or licensed for every use.

```bash
inbox="$HOME/.framepilot/official-assets/inbox"
python3 experiments/hyperframes/fetch_official_assets.py --inbox "$inbox" --fetch-public-packs
python3 experiments/hyperframes/import_official_assets.py --inbox "$inbox"
```

The first command attempts the known public downloads and sparse official Kubernetes/CNCF repositories, creates a separate directory for each pack, and prints manual source locations. It uses curl/Git with certificate verification, retains existing sources, and reports retrieval errors. It does not accept terms on the operator's behalf. For Azure, Docker, OpenAI, Microsoft additional collections and corporate marks, obtain permitted SVG/PNG files or original ZIPs directly from the official pages and place them in the corresponding inbox directories. If a public retrieval fails, use the same source page manually. Anthropic press photos and other non-logo files are not intended for import. Preserve original terms, notices and versions. Do not upload restricted artwork to the public repository.

The second command is offline and creates a private gallery and manifest under `tmp/fp060-official-assets-*`. It preserves original SVG/PNG bytes and source/asset hashes, handles supported archive members without extracting original paths, and records missing packs and quarantine reasons. Unsupported SVG features, nested archives and other formats are not silently converted. Original files remain in the inbox. PNG checks are basic header/dimension checks, not comprehensive decoding or a sandbox. Official-source provenance of operator-supplied files and specific rights still require review. All vendor assets start on HOLD and are not selectable by AI; semantic names, exact approved uses and trademark review must precede integration with the existing registry. Complete reference architectures are used as factual guidance for original D2 layouts, not bulk copied. At `2c347f0`, all 33 unit tests passed and actual acquisition/import completed: 4,306 candidates, 209 quarantine entries, 11 missing packs and zero approvals. Kubernetes resource icons were all quarantined (76); the exact rejection reasons must be inspected before any compatibility change. Evidence `tmp/fp060-official-assets-ry0ip1ye`. The AWS gallery shows repeated size/format variants; file counts are not service counts.

### Search and inspect a retained import

```bash
python3 experiments/hyperframes/index_official_assets.py \\
  --import-dir "$PWD/tmp/fp060-official-assets-ry0ip1ye"
```

This offline index verifies every retained asset fingerprint and produces a searchable gallery and `index.json` in a fresh `tmp/fp060-official-index-*` directory. It groups known AWS size/format variants conservatively within the same source archive and category; previews prefer SVG. Every original file and variant remains available. Other providers remain ungrouped until their source conventions are verified. The pack coverage table and printed diagnostics aggregate exact rejection reasons. The index is not an approved semantic mapping or rights clearance; all assets remain HOLD. No downloads or video renders. Owner qualification at `a559365`: 37/37 tests passed, all 4,306 file hashes verified, and 1,539 review groups produced (1,268 AWS). The index reports 124 stylesheet, 76 Inkscape namedview, six Adobe sfw and three oversized-PNG quarantine entries. Evidence: `tmp/fp060-official-index-oi9n8gnq`.

### Vendor SVG compatibility and first reference shortlist

The importer now accepts a limited static CSS drawing subset and scoped Inkscape/Sodipodi/RDF metadata, based on actual pinned Kubernetes resource and CNCF logo examples. Original bytes remain unchanged. CSS imports, external URLs, active elements, event attributes, unsupported metadata and unsupported encoding remain blocked. Adobe sfw metadata and oversized PNGs are not enabled. Reimport the retained local inbox and index the new output; do not overwrite historical evidence. The actual recovery count remains unverified until the new run.

The index now writes `aws-reference-shortlist.json`, with exact filename-stem candidates for ten common AWS services, source member names, hashes, and missing/ambiguous states. All candidates remain HOLD; a filename match is not rights or semantic approval. This prepares the first structured serverless architecture reference, without requiring the entire vendor library to be approved. Owner qualification at `3661bd1`: all 42 tests passed, reimport recovered 183 files (4,489 candidates, 26 quarantines), and all ten exact-name AWS service candidates resolved. Evidence `tmp/fp060-official-assets-3ck8o2xe` and `tmp/fp060-official-index-0su5ja07`. All remain HOLD.

### Structured AWS architecture preview

The authored `studies/aws-serverless-plan.json` contains a bounded graph and frame-timed explanation beats rather than HTML or D2 code. `aws_plan_preview.py` validates known concepts, relations, node/edge IDs, graph connectivity and beat timing. It resolves exact official AWS SVG candidates from the verified retained import, uses a generic Tabler client and compiles stage-specific D2/ELK diagrams in both orientations. A trusted HyperFrames/GSAP template highlights each connection and advances the progress indicator. The initial reference is four beats, 480 frames at 30 fps (16 seconds). This is a private review-only diagnostic, not approved vendor selection or an AI-generated video.

```bash
bash experiments/hyperframes/run-aws-plan-preview.sh /path/to/qualified/external/tools "$PWD/tmp/fp060-official-assets-3ck8o2xe"
```

The wrapper explicitly enables private candidate review, reuses pinned HyperFrames/GSAP and D2 v0.11.0, preserves original asset bytes and records exact provenance, plan, D2 source/SVG and video fingerprints. It produces two silent clips and reports under `tmp/fp060-aws-plan-preview-*`. Missing or ambiguous icons, invalid plan data and inconsistent diagram extents fail closed. Owner run at `8037416`: all 48 offline tests and formatting passed; all four landscape D2 diagrams compiled, but HyperFrames lint blocked rendering on a CSS/GSAP transform conflict for the progress bar. The fix uses an initial zero width and explicit GSAP width tween, with a regression test for both orientations. Owner qualification at `474e3cb`: 49/49 tests, zero lint errors/warnings in both orientations, browser exit 0, eight actual D2 stages and both silent videos verified. Report times 7.773 s landscape / 7.456 s portrait. Uploaded plan and video hashes matched. Evidence `tmp/fp060-aws-plan-preview-wz9xlbkm`. Sampled frames confirmed official symbols and correct highlighted edges, but undersized diagrams/labels and limited motion; editorial HOLD. No hosted AI requests, live AWS resources, production modifications, rights approval or publication. The verified baseline uses per-beat highlights. The next committed iteration enlarges the diagram and labels, removes blank fades between beats and adds a time-driven marker along the exact highlighted D2 path using the browser SVG geometry API. A separate passive overlay preserves group/viewBox transforms and keeps the original diagram as an image. The report includes overlay fingerprints. Missing or ambiguous paths are rejected. Owner qualification at `bb9e0fd`: 51/51 tests, both exact 480-frame videos, zero lint errors/warnings and browser exit 0. Uploaded hashes matched, and three samples per beat in both orientations show the marker advancing on the correct connection. Evidence `tmp/fp060-aws-plan-preview-rynqr9y9`. Editorial HOLD: static composition and small markers remain.

### Measured narrated architecture reference

Run the existing local Kokoro setup (see `docs/local-speech.md`) with the authored ten-beat request/response reference. No new downloads or hosted model requests are intended; the adapter requires exact existing model/voice hashes and wrapper 0.6.1. Third-party runtime network access is not sandboxed. The explicit local mode uses the existing Sarah voice, English, speed 1.0.

```bash
bash experiments/hyperframes/run-aws-plan-preview.sh /path/to/qualified/external/tools "$PWD/tmp/fp060-official-assets-3ck8o2xe" --narrated
```

Each original speech WAV is measured at 24 kHz mono PCM. The plan's placeholder frame counts are replaced with exact sample-derived lengths, 0.2 s lead and at least 0.35 s tail padding; no truncation or speed changes to meet the target. Version 2 allows up to 12 seconds per beat and 90 seconds total. The actual 60–90-second target is reported separately. A single AAC track is encoded and stream-copied into both orientation videos; decoded audio hashes must match. Beat-level captions are both visible and exported as SRT, not word-aligned transcription. Reports retain model/voice/adapter hashes, original speech, timing, plans, D2 outputs, overlays and both videos under `tmp/fp060-aws-narrated-preview-*`. Local speech intermediates are also retained in `tmp/fp060-aws-local-speech-*`.

Owner qualification at `8e40540`: 56/56 tests, ten real Kokoro beats, 87.3 s / 2,619 frames and both narrated videos passed, all 20 D2 stages and both browser/lint checks passed. Uploaded MP4 and measured plan hashes matched. Independent local decoding confirmed audio equality between orientations, not cross-decoder bit identity. Evidence `tmp/fp060-aws-narrated-preview-oibyaabd`. Visual sampling found readable captions and correct highlighted routes but insufficient visual diversity. This is an authored private diagnostic, not AI-generated, production-integrated or publication approved. Return-edge routing and caption readability require actual visual review. Vendor rights and editorial approvals remain HOLD.

### Local AI architecture proposal (review only)

```bash
python3 experiments/hyperframes/local_ai_architecture.py \\
  --import-dir "$PWD/tmp/fp060-official-assets-3ck8o2xe" \\
  --authorize-one-local-proposal
```

This explicit pilot uses one request to the existing Ollama loopback daemon and installed Qwen3:4b, checks the recorded digest prefix, retains the full digest and rejects remote-model metadata. It requests a small-file Amazon S3 retrieval architecture proposal with a constrained known topology and optional CloudWatch. Strict JSON, independent graph validation, first-occurrence causal ordering, exact available service candidates and a 130–180-word budget are required. The model also proposes overview, route-flow, service-focus and summary shot modes; these are review metadata only, not implemented renderer modes. No automatic retries, hosted fallback, model pull, narration, rendering, rights approval or publication. The local daemon is a trusted dependency, not an independently sandboxed service. Outputs under `tmp/fp060-local-ai-plan-*` include request/response, report and, if valid, plan and editorial-plan JSON. Owner run at `f39ecef`: all 63 tests passed; the installed local model returned a response rejected by the independent S3 topology validator. Evidence `tmp/fp060-local-ai-plan-0d0d9597`; raw topology has not yet been inspected. No new speech/render or hosted fallback. The proposal requires technical and editorial review before rendering.

#### Fixed-pattern editorial proposal

```bash
python3 experiments/hyperframes/local_ai_architecture.py \\
  --import-dir "$PWD/tmp/fp060-official-assets-3ck8o2xe" \\
  --authorize-one-local-proposal --fixed-topology
````

This explicit alternative supplies the compiler-owned four-node, six-edge S3 pattern and eight ordered shot slots. The model generates the title and per-slot captions/allowed visual modes only. The compiler rejects topology fields, missing slots and disallowed modes, reconstructs the known graph and applies the existing independent plan validation, asset and word-budget gates. The pattern and hash are retained in the new evidence directory, separate from the original failure. The mode does not qualify arbitrary-topic architecture synthesis, technical accuracy of generated prose, renderer diversity or publication rights. Owner run at `19102d4`: one local response completed in 15.273 s and passed the graph and visual-mode gates, but the 105-word script failed the 130–180 word budget. Evidence `tmp/fp060-local-ai-plan-sdni8jv3`; uploaded request/response/pattern hashes matched the report. The uploaded log excerpt does not contain the test summary. No automatic retries, hosted fallback, new speech or rendering.

#### Replay the retained short proposal with distinct visual modes

```bash
bash experiments/hyperframes/run-aws-plan-preview.sh /path/to/qualified/external/tools "$PWD/tmp/fp060-official-assets-3ck8o2xe" --replay-short "$PWD/tmp/fp060-local-ai-plan-sdni8jv3"
```

This explicit diagnostic verifies the four exact historical evidence files against pinned hashes, reproduces the original rejection, and compiles the unchanged 105-word script using a separate 80–180-word diagnostic budget. Normal proposal validation remains unchanged. It measures local Kokoro narration and renders the same script and eight proposed modes in both orientations. Overview shows the complete diagram with a problem heading, route-flow uses the existing moving marker, service-focus isolates the two services in the active relationship, and recap shows the service roster. These are reusable layouts, not a fully cinematic scene library. The replay receipt records the security and permissions caveats; do not publish the unchanged script. All rights and editorial approvals remain HOLD. No new LLM requests; eight local speech beats and two renders are expected. Actual duration is measured, not padded to a target. Owner qualification at `05daeb9`: 71/71 tests; both 47.933 s / 1,438-frame narrated videos and 16 D2 stages completed. Browser checks exit 0; each orientation had two duplicate-media warnings for repeated static icon images. Uploaded original evidence, measured/placeholder plans, editorial plan and MP4 fingerprints matched; decoded audio was equal across orientations. Eight midpoint samples per format confirm all four modes. Evidence `tmp/fp060-aws-narrated-preview-jdtm65bm`. Editorial HOLD: small diagrams, static focus scenes and incorrect portrait arrow orientation. Original evidence is preserved in the private replay directory and copied into the final narrated output.

#### Retained-speech editorial closeup comparison

```bash
bash experiments/hyperframes/run-aws-plan-preview.sh /path/to/qualified/external/tools "$PWD/tmp/fp060-official-assets-3ck8o2xe" --replay-retained "$PWD/tmp/fp060-local-ai-plan-sdni8jv3" "$PWD/tmp/fp060-aws-narrated-preview-jdtm65bm"
```

The updated editorial renderer derives an exact two-node single-edge subgraph for route-flow scenes, compiles its D2 geometry independently per orientation, and records the additional SVG/source/overlay hashes. The full graph remains in the overview and its receipts remain preserved. Scene-specific headings replace the repeated title; service-focus arrows and markers follow the layout direction. Static icon tiles use original local SVGs as CSS backgrounds instead of repeated media nodes. The explicit retained-preview path verifies the pinned previous summary, original script/modes, measured plan, speech timing, original speech WAVs, assembled WAV/AAC, captions and speech report. It reuses the same encoded narration in both outputs, without new LLM or speech calls. No publication or rights approval; factual caveats remain. Owner qualification at `6bd849f`: 73/73 tests, zero lint warnings/errors, both browser checks exit 0, 24 D2 compilations, exact 47.933 s / 1,438 frames. Both MP4 and plan fingerprints matched; audio decoded identically across all four baseline/revised videos. Evidence `tmp/fp060-aws-narrated-preview-oedo_mn7`. The closeup and portrait direction improvements are visible, but editorial and rights HOLD remains.

#### Reusable architecture patterns (private)

```bash
bash experiments/hyperframes/run-aws-plan-preview.sh /path/to/qualified/external/tools "$PWD/tmp/fp060-official-assets-3ck8o2xe" --pattern kubernetes-service-v1
```

The shared compiler supports `kubernetes-service-v1` (in-cluster client, ClusterIP Service and one representative backend Pod) and `aws-s3-small-text-v1` (original topology with corrected authored narration). The selected repository-owned graph and ordered slots cannot be modified by editorial content. Exact Kubernetes resource SVG source paths are matched separately from brand marks; missing or ambiguous candidates fail before synthesis. Both use the same D2/HyperFrames composition modes and local Kokoro measurement. The Kubernetes diagram is a logical request path, not a deployment or depiction of a Service process; the narration describes selectors, EndpointSlices and network routing. See the [Kubernetes Service documentation](https://kubernetes.io/docs/concepts/services-networking/service/) and [official icon collection](https://github.com/kubernetes/community/tree/6b3f7ddfede879bf12abbf58bd4d1fdaf31e7bf6/icons).

The runner retains the pattern, authored editorial proposal, compiled plans, source receipts and provenance under `tmp/fp060-pattern-preview-*` and copies them into the final narrated output. Existing AWS-named implementation files and output directory names are retained for compatibility. No hosted or local LLM inference; six new local speech beats and two renders for the Kubernetes reference. Owner qualification at `d29e0d2`: 77/77 tests, exact official Kubernetes resource candidates, six local speech beats, 49.267 s / 1,478 frames, 16 D2 stages, zero lint errors/warnings and both browser checks passed. Uploaded pattern, proposal, plan and MP4 fingerprints matched. Decoded narration matched across orientations. Evidence `tmp/fp060-aws-narrated-preview-wqlkubi9`. Twelve midpoint samples show correct icons/direction but do not illustrate changes in backend membership or EndpointSlice data. No production integration, blanket asset approval or publication permission.

#### Shared local AI editorial director (proposal only)

```bash
python3 experiments/hyperframes/pattern_ai_director.py \\
  --pattern kubernetes-service-v1 \\
  --import-dir "$PWD/tmp/fp060-official-assets-3ck8o2xe" \\
  --authorize-one-local-proposal
```

The shared director also accepts `aws-s3-small-text-v1`. Its response schema is derived from the chosen pattern; the model cannot supply nodes, edges or slot order. Exact asset staging is verified before one local generation request. The model receives repository-authored factual context, generates captions and permitted modes, and is checked through the existing pattern compiler. Each caption must have 5–35 words and no duplicates; no total-word gate or duration claim. A technically plausible script still needs factual/editorial review. Outputs in `tmp/fp060-pattern-ai-plan-*` retain pattern, request, response, proposal, compiled plans and report. On rejection the report and raw response are preserved; no automatic retries, hosted fallback, new speech, video renders or publication. Owner qualification at `d20c553`: 81/81 tests and one 14.592 s Qwen3:4b proposal, 112 words. Five uploaded evidence hashes matched and raw response equals proposal. Every caption, title and mode is identical to the supplied reference; Kubernetes mode enums are singleton. Structural integration passed, independent storytelling and meaningful mode selection remain unqualified. Evidence `tmp/fp060-pattern-ai-plan-q67lqmmi`. Do not re-render the identical reference. The legacy S3 experiment and replay are unchanged.

#### Digest-bound private plan handoff

```bash
python3 experiments/hyperframes/reviewed_plan.py \\
  --proposal-dir "$PWD/tmp/fp060-pattern-ai-plan-q67lqmmi" \\
  --import-dir "$PWD/tmp/fp060-official-assets-3ck8o2xe" \\
  --reviewed-report-sha256 6c6122eacf32ee9055125b5204746b0042a2106c8ab329bc1a6a09092b89bc01 \\
  --authorize-private-handoff
```

This explicit offline handoff verifies the selected report and six original evidence files, validates the response and request against the retained pattern contract, recompiles the plan, rechecks asset bytes and receipts, and copies the exact evidence and plans into `tmp/fp060-reviewed-plan-*`. The receipt records the reference-caption match count. It is an operator-selected private preview handoff, not editorial approval, rights clearance, a signed authorization or an actual Studio/Worker render. All approvals remain HOLD. No new model, speech or video requests. Owner run at `98aafe0`: formatting passed and 84/85 tests passed. The handoff test failed the canonical parent-directory guard, consistent with macOS temporary path aliasing. Equivalent alias behavior independently reproduced; `2967ee6` resolves the test fixture path as the CLI does. No validation guard changes. Owner rerun at `89a7247`: 4/4 focused and 85/85 total tests passed, formatting and repository integrity passed. Actual handoff preserved the exact compiled plan, editorial plan and source report and reverified all three source asset receipts. Evidence `tmp/fp060-reviewed-plan-cijasqp5`. All approvals remain HOLD, no new model, speech or video requests.

For a separate future local inference, append `--facts-only` to the shared director command. This explicit mode supplies the graph, slot facts and technical limitations but omits the complete reference script. It rejects exact reproduction of all reference captions and retains the original response and rejection evidence. Partial copying or factual mistakes remain possible. The existing pattern modes remain unchanged; Kubernetes does not yet offer real composition alternatives. No automatic retry or hosted fallback.

#### Selected local creative candidate: Gemma 4 12B

The owner selected `gemma4:12b` instead of the unqualified Qwen3.5:9b candidate. See the [official Ollama catalog](https://ollama.com/library/gemma4:12b). Explicitly install the local tag, capture its full digest from the loopback inventory, and run the existing facts-only command with `--model gemma4:12b --expected-model-sha256 FULL_DIGEST`. The director checks the exact digest before and after one local request; the handoff verifies the model-specific retained request/response. The 8192-token context and existing prompt/schema remain unchanged for comparability. Keep Qwen3:4b as the existing default until the candidate is qualified. Owner run at `8e7a7d3`: 88/88 tests and real Gemma facts-only inference passed, 80.340 s, 85 words, zero exact reference-caption matches. All six uploaded evidence fingerprints matched and response/graph/plan consistency was independently verified. Evidence `tmp/fp060-pattern-ai-plan-_qerzhjx`. The narrative remains documentation-like and singleton scene-type choices prevent real visual direction. Text/image support does not yet establish visual review integration or creative quality. No speech, render, production change or paid fallback.

#### Full documentary creative proposal (Gemma)

```bash
python3 experiments/hyperframes/documentary_director.py --authorize-one-local-documentary-proposal
```

This private planning-only mode uses the exact locally qualified Gemma 4 12B digest. A source-grounded Systems of Tomorrow brief about Kubernetes Service behavior during backend changes specifies five narrative stages and six possible visual treatments. One local generation produces 12–16 proposed shots, 340–650 words, narration, visual description, visible action, exact spoken cue, sound intention and fact IDs. At least five visual modes including system-state and architecture are required. The validator checks data structure, not factual correctness, artistic merit, measured duration or actual renderability. The raw response and any rejection are retained under `tmp/fp060-documentary-proposal-*`; successful proposals add the ordered `documentary-plan.json` and `narration.txt`. Owner run at `67e5011`: 93/93 tests; first real Gemma documentary completed in 140.347 s, 15 shots, 408 words, all six scene types. Four evidence fingerprints and response equality verified. Rejected for one non-verbatim animation cue at takeaway/2; original retained at `tmp/fp060-documentary-proposal-m5uucukm`. This deliberately does not render the proposed new scene types, execute model-generated code or confer any approval. Existing Qwen and architecture experiment receipts remain unchanged. Check available disk space before future video rendering; the owner had only 11 GiB available before the 7.7 GB model download.

#### Retained documentary revision and first cold open

Run `revise_documentary.py --proposal-dir "$PWD/tmp/fp060-documentary-proposal-m5uucukm" --authorize-private-revision` from the repository root with Python 3. The exact report fingerprint and all source files are revalidated. Explicit editorial corrections replace the risky order-retry example with a read-only stock check, distinguish Pod replacement, correct conditional recovery and fix the cue. Original data is preserved under the new revision directory, with a field-by-field change log. No model request.

The new `cold_open_preview.py` accepts `--tools EXTERNAL_TOOLS --revision-dir REVISION --private-review-preview` in the same isolated tool HOME and PATH as the existing preview runner. It renders three landscape scenes with original authored vector/CSS artwork, six measured Kokoro chunks, cue-onset GSAP animation and original procedural sound effects. No music track yet. Speech chunking introduces short pauses; verify full playback. The minimum free-space gate is 10 GiB on each render volume. The reported 3.1 GiB free is insufficient; free space safely or move the workflow to a larger volume before rendering. Three additional tests and actual media qualification pending. All editorial and rights approvals remain false.

#### Persistent external renderer setup

```bash
bash experiments/hyperframes/prepare-tools.sh "$HOME/.local/share/framepilot/hyperframes-0.10.25"
```

This setup-only command preserves the isolated HOME and pinned HyperFrames/GSAP versions, uses private Node 22.22.2 when necessary, and ensures the browser. It installs missing dependencies but does not execute a benchmark, AI request or video render. The durable external path avoids depending on a macOS temporary directory after restart. Owner run at `d2012f8` passed all 96 tests and formatting, then stopped at the external tools/storage preflight before synthesis; the exact missing file has not been confirmed. Actual setup and cold-open media remain pending. Check disk space before installation and again before rendering.

#### Full private documentary pilot

The first narrated opening passed at `112cf8b`: 31.700 seconds, 951 frames, exact retained video fingerprint, six measured narration chunks, zero lint errors/warnings and browser exit zero. The persistent tool installation is verified. Sampled visual review finds static holds and basic artwork; mixed audio measured -23.4 LUFS / -3.1 dBTP, with no listening review. The new `full_documentary_preview.py` accepts `--tools EXTERNAL_TOOLS --revision-dir REVISION --opening-dir OPENING --private-review-preview`. It reuses the exact opening, renders four bounded chapters (24 new local speech chunks), assembles all fifteen shots, creates offset SRT captions and applies measured loudness normalization. Explicit authored SVG/GSAP templates implement the retained specific story; they are not generic AI-authored scenes. All approval flags remain false. Two additional tests and the actual complete render are pending. No new model requests, music, portrait rendering or production changes.

#### Resume an interrupted documentary

The owner run at `11d52bc` passed 99 tests and all actual chapter preflights. The problem chapter completed (942 frames), but the mechanism browser check exited 1 despite a diagnostic silent render (1027 frames). Inspect the retained browser JSON before interpreting the cause. The next revision removes overlapping readiness and stock-state labels and uses atomic phase text changes; the exact original browser finding is not yet known. Use `--resume-dir "$PWD/tmp/fp060-full-documentary-t_xj62iy"` with the full documentary preview command. Completed chapters are validated against retained reports, actual media and composition; retained speech is reconstructed from original PCM and checked against the exact plan and evidence. A new output directory preserves earlier attempts. The strict browser gate stops before rendering on any nonzero check and retains its log. The first resume is expected to reuse the problem chapter and the mechanism narration, with twelve new speech chunks and three chapter renders. Actual qualification remains pending. No new LLM requests or publication approval.


#### Source-backed technical documentary revision

The owner now requires authentic technical objects: exact vendor/project artwork,
sourced generic icons or actual photographs/screenshots. Generate diagram
structure, route motion, labels, accurate code and fact-backed data displays,
not invented technology artwork. Clearly label example data. Missing or
ambiguous source assets must block the scene; HOLD assets are private-only.

The finalized baseline at `tmp/fp060-full-documentary-5o3c_6q0` is technically
qualified (102 tests, 4955 frames, -15.31 LUFS, -1.87 dBTP), but its original
visuals remain a noncompliant comparison baseline. Use
`source_backed_documentary.py` with `--tools`, `--import-dir`,
`--revision-dir`, `--opening-dir`, `--baseline-dir` and
`--private-source-backed-preview`. The new compiler resolves the exact
retained Kubernetes Pod, Service and Tabler desktop-client SVGs using the
existing private source catalog. It generates only graph structure,
relationships, state changes, labels and an explicitly illustrative
EndpointSlice table. It retains all 15 shot timings and copies the original
final mastered audio stream and captions without regeneration. The optional
`--preflight-only` validates the retained data and staged artwork without
rendering. Owner run passed 106 tests, all five browser checks and lint; uploaded MP4 and artwork receipts matched their fingerprints. The encoded audio exactly matches the baseline. The new source-backed video is visually more authentic but still too static. The scene roster is specific to the pilot; broader vendor concept
coverage, catalog-constrained AI planning, quality review and publication
rights remain outstanding.

#### Catalog-constrained technical story (distinct topic)

```bash
python3 experiments/hyperframes/catalog_story.py \
  --import-dir "$PWD/tmp/fp060-official-assets-3ck8o2xe" \
  propose --pattern aws-s3-small-text-v1 --authorize-one-local-proposal
```

This path preflights the existing exact catalog artwork, exposes its node and asset identities to Gemma, and compiles model-selected focus nodes and two visual treatments per shot against a trusted graph. The supported pattern IDs are `aws-s3-small-text-v1` and `kubernetes-service-v1`. The AWS example requires an actual trusted Boto3 read-code excerpt and an illustrative Lambda proxy response generated from a trusted function. The excerpt is tested against a mocked SDK; no cloud credentials or live AWS calls are involved. A proposal is not factual or publication approval. Review the retained proposal and report before rendering. The `render` subcommand accepts `--proposal-dir`, `--report-sha256`, `--tools` and `--private-review-preview` after the global `--import-dir` option, validates all exact proposal evidence, synthesizes the two spoken clauses per shot locally, compiles measured overview/focus/route/code/payload views, and assembles the mastered private film with SRT captions. Five offline tests and actual model/browser/media qualification are pending. The new path supports curated patterns, not arbitrary graph generation, and does not yet support checkpoint resume. All rights and publication flags remain false.

#### Alternative motion engine quality gate

Run `manim_motion_benchmark.py` in an isolated environment with Manim Community 0.22.1 and CairoSVG 2.9.1. Supply `--import-dir`, `--revision-dir`, `--opening-dir`, `--baseline-dir` (the source-backed full documentary) and `--private-review-preview`. The trusted authored reference compares the same 951-frame opening, exact measured cue timing and three source-backed SVGs, rasterized with fingerprints. Both outputs reuse one extracted and encoded comparison audio excerpt. The runner compares full-frame and central-content motion diagnostics; visual review is still required. No AI inference or narration synthesis. Manim rendering, environment setup and full media qualification are pending. New live experimental inference is Gemma-only; historical Qwen prompt functions remain for exact evidence replay.

The catalog story proposer now defaults to schema v2: one allowed treatment and context per shot, with canonical endpoints supplied by the compiler. Historical v1 requests and reports remain readable. A new real Gemma proposal and browser/media qualification are still required.
