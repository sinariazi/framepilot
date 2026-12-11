# FP-060 external visual-direction evaluation

Status: isolated ReelForge runtime and hybrid local authoring benchmark executed; creative quality rejected. Full external agent workflows have not been qualified. No new paid inference, TTS, deployment, publication, or third-party dependency is authorized.

## Pinned candidates

| Candidate                                                                                                                | Reviewed revision                          | License and disposition                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| [ReelForge](https://github.com/gongnyang/reelforge/tree/740bf70dc1f068734e054e922c0a602e50f69ebd)                        | `740bf70dc1f068734e054e922c0a602e50f69ebd` | Apache-2.0; first technical candidate. Retain notices and audit all assets separately                             |
| [TeachMe](https://github.com/wanxinwanxin/teach-me/tree/a09cee613ab2540d7be7494b3b3c404cf831f9b1)                        | `a09cee613ab2540d7be7494b3b3c404cf831f9b1` | MIT; second candidate for animator/critic workflow. Default LLM backend is Claude CLI, not an offline local model |
| [OpenMontage](https://github.com/OpenMontageInc/OpenMontage/tree/d56b9ab8d55af571f53b13f74257dd8e2929bc74)               | `d56b9ab8d55af571f53b13f74257dd8e2929bc74` | AGPL-3.0; separate evaluation only, no source incorporation before license review                                 |
| [Anything2Explainer](https://github.com/Vincentwei1021/anything2explainer/tree/0c118b3ca2e00985d07a78a68cf0d1da9123e357) | `0c118b3ca2e00985d07a78a68cf0d1da9123e357` | PolyForm Noncommercial 1.0.0; no incorporation for the intended commercial channels without permission            |
| [Math-To-Manim](https://github.com/HarleyCoops/Math-To-Manim/tree/89d483ef644a268737802e37eb5c71e636bf7af8)              | `89d483ef644a268737802e37eb5c71e636bf7af8` | Reserve STEM comparison; audit license and providers before use                                                   |

### Source findings

ReelForge's reviewed README, routing guide, direction lint, compiler contract and package manifest provide a concrete alternative to repetitive card reveals: direction-first planning, intensity/intent routing, a gallery of 31 claimed render-verified techniques, a single-scene pilot, frame-strip checks and targeted revisions. It pins HyperFrames 0.7.26, whereas FramePilot uses 0.10.25. Its local mock pipeline is not autonomous creative generation, and free/keyless tooling does not establish zero-cost agent inference. Evaluate a separate checkout; never downgrade FramePilot's renderer. Its short promotional showcase is not evidence of documentary quality.

TeachMe's README, default configuration, package manifest and MIT license were inspected at the pinned revision. Its typed role pipeline connects research, storyboard, measured narration, generated animation code, sampled-frame criticism and bounded revision. The pinned config selects Claude Opus/Sonnet roles and local Kokoro TTS (the README describes an older macOS speech default). It has a pluggable backend interface, but no verified local Gemma adapter in the reviewed config. Generated Python requires execution isolation; do not install or run the default pipeline on the host.

OpenMontage's provider and agent guides show instruction-driven external coding-agent orchestration and multiple paid/free media routes. Its README lists local LLM support as forthcoming; no all-local production run is established. Keep as reference until an isolated, cost-bounded execution route is established. Anything2Explainer's current noncommercial license blocks direct commercial adoption. No upstream code has been copied into FramePilot.

## Fixed benchmark

Use the retained AWS invoke scene (`tmp/framepilot-catalog-motion-atml4r1a`), exactly 300 frames, 1920x1080, 30 fps. The summary SHA-256 is `88118aa8510dca696923fee473304bdbd4b55a41d826f35e2a558ab4b69aafcb`. Existing Manim and HyperFrames videos are the frozen baseline. Two original measured narration cues and original audio are retained.

Prepare the comparison packet:

```bash
python3 -B scripts/fp060-external-benchmark.py \
  --baseline-dir tmp/framepilot-catalog-motion-atml4r1a \
  --private-review-preview prepare
```

This verifies exact source hashes and both videos, extracts the original audio without re-encoding, writes a fixed brief, and measures baseline motion. It makes no generation calls. It does not install or run upstream software.

After a candidate is authored/rendered in a qualified isolated environment, ingest its silent MP4 (exact frame count and format, no audio):

```bash
python3 -B scripts/fp060-external-benchmark.py \
  --baseline-dir tmp/framepilot-catalog-motion-atml4r1a \
  --private-review-preview compare \
  --name reelforge --candidate /absolute/path/to/silent.mp4
```

The importer verifies media and attaches original narration; no external source code is executed. Motion metrics are diagnostic only. A candidate label is operator-supplied, not proof of provenance. Require the exact upstream revision, generation inputs, generated source, provider/model, usage/cost and review evidence before attributing a result to an upstream tool. Unknown cost is not zero.

## Acceptance and execution boundary

Use the same factual objective, speech and frame budget for every candidate. Review the rendered result for:

- All narrated actions are visibly communicated, with correct sequencing and no invented facts.
- Text is legible, safe margins are maintained and the focal point is clear.
- Motion explains the mechanism, rather than simply moving decorative elements.
- Visual design and continuity improve materially on the frozen baseline.
- Cost, latency and source rights are documented. Do not equate no API key with no inference cost.
- At most two creative revision attempts per candidate for the pilot; no implicit cloud fallback.

A human reviewer must accept the creative result before broader integration. Test a second topic (psychology) after the technical pilot. Do not adopt a tool solely on the basis of its showcase or motion percentage.

External code and generated Python/HTML/JS are untrusted. Source acquisition and inspection are separate from execution. Before execution, qualify a disposable environment with no secrets or host project/database mounts, no Docker socket, no network during rendering, non-root execution, resource/time limits, read-only reviewed inputs and a bounded output directory. A separate HOME, a local checkout, and browser lint alone are not a security sandbox. No default third-party install/run command or remote LLM is authorized here.

## Cleanup

The archive branch [archive/fp060-before-external-evaluation](https://github.com/sinariazi/framepilot/tree/archive/fp060-before-external-evaluation) points to `6211ef959e8051502932477b3b107ea3113b86a9`. Seven obsolete authored study files were retired from main (1,325 lines), with archive fingerprints checked. Retain architecture-study dependencies, catalog director, compatibility tests, both maintained rendering routes, existing artwork, database and all local media evidence. Do not remove the Qwen installation while an active deployed container still references it. No broad cache/image/volume cleanup is needed for this work.

The next gate is a real ReelForge-style candidate produced with its pinned external tooling, followed by TeachMe's animator/critic comparison, both under explicit isolation and provider constraints. If a candidate cannot run under the budget, record the blocker rather than claiming success or replacing it with a hand-authored result.

## Runtime smoke result and next pilot

ReelForge runtime smoke passed locally: original image build (177 packages) and compilation passed, regular Chromium two-worker capture timed out at frame 30/105. Dedicated Chromium headless shell 156.0.8078.129 and one worker passed the original connector-tree-cascade/linear gallery checks. Evidence `tmp/fp060-reelforge-headless-2Q9LOBJz`; image ID `sha256:84b659f9ac29981088a588dfd84be9341945de403643263f9bf42418012f0522`; uploaded MP4 SHA-256 `c45ac31ca62b5d58f0ea43e479666600612a5b4ec4adc2a3c936ad862ed37938` independently matched, 105 frames at 1080p30, video 3.5 s, container 3.541333 s. One preset passed (not all three). Visual review: expressive headline, but small faint connector labels and limited explanatory content. Runtime PASS, creative superiority unproven. No inference or production changes.

The local pilot runner `scripts/fp060-reelforge-pilot.py` uses one pinned Gemma request, the reviewed upstream authoring guide and two fragments as prompt context, then the pinned upstream compiler and renderer in the qualified image with no mounts, network or credentials. This is a hybrid local agent adapter, not the complete upstream D1-D5/Swarm workflow. The ten-second authored scene is outside normal gallery duration ranges and remains sketch-authored. Exact frame count and matching audio are required, and creative/rights approval remains false. Local execution completed after a rejected thinking-budget attempt and a successful 1,695-token authoring attempt; the subsequent metadata-only replay used no new generation.

## Matched-input result — creative rejection

ReelForge-guided hybrid AWS pilot at `72e8846`: `tmp/fp060-reelforge-local-pilot-9lsgl6vs`, comparison `tmp/fp060-external-reelforge-iwiqpedl`, execution `tmp/fp060-reelforge-replay-e7PAZ3ep`. Original model HTML preserved; metadata-only repair and validation passed, zero new inference/TTS during replay, exact 300 frames at 1080p30, 37.812 s render, 41.921 s replay, zero compiler warnings/custom violations. Uploaded candidate SHA-256 `13bba9e88e1ac69dddbc953e38421a652062832161c9e7ffddb5f7d7485ed155` and comparison `042a8f21d60b8967f38ff1aad9fb0f1720344c7b8a1723fad58f6116bf7aa1ea` independently matched. All three uploaded comparison videos decoded to identical PCM on the same independent FFmpeg build (`15b18a79705f845710f722d864f9da52959da363c199f0ad304e0226d441876f`); decoder-specific digest differs from operator receipt. At 5 Hz, 320x180, threshold 0.25, whole-frame near-static intervals: HyperFrames 42/49, Manim 36/49, ReelForge 11/49; central crop 42/49, 30/49, 1/49. ReelForge longest whole-frame near-static streak 0.4 s, mean RGB difference 0.4716. Creative FAIL: sampled frames show small service labels, thin line, sparse integration-event label and configured badge, not clear request reception/event transformation/processing; no visible captions or official service artwork. Improved motion metric does not improve storytelling. Original generated source and proposal not uploaded, so whether invisible/missing actions were authored or lost in compilation remains unresolved. Do not promote the hybrid path or infer failure of the full ReelForge workflow.

Next: `f52c93b` tests the pinned TeachMe critic prompt with one local vision request against the rejected candidate and exact narration. Source review at `a09cee6` found upstream Critic.run returns pass on certain malformed replies, and Pipeline.build_scene can mux after its final revision without another critique. Do not adopt that acceptance behavior. Adapter requires advertised vision support, eight timestamped frames, strict JSON and consistent severity/verdict, and manual review even if the model passes. No upstream Python execution or new animation/TTS. Local qualification pending. Review retained generated HTML and critique before deciding on one bounded revision or evaluating TeachMe animator. Do not treat prompt adaptation as full upstream execution.

## Local critic result

TeachMe-guided critic at `8d9d43b`: `tmp/fp060-teachme-critic-11i_071j`. Strict schema tests and documentation format passed. Gemma advertised vision; one local request, 2,930 prompt / 281 completion tokens, 53.007 s, normal stop, zero hosted/TTS/render requests. Report SHA-256 `1a31aa4e62c5e560bf688d0530b443dc4a8a484beaadf91e25f54e232a668366`, critique `4badf09c3b7f683f819a98e39cd0539a0092f039e1050409e0c029ccbd3e7d63`. Independently verified five uploaded JSON artifacts and eight original JPEG payload hashes decoded from the request; raw response equals critique. Verdict revise: correctly identifies missing event preparation/transfer and disconnected payload label; status badge observation is real, but changing configuration state would be misleading. Missed missing captions, excessive empty space, weak hierarchy and visible function processing. Vision transport PASS; editorial judgment PARTIAL; no automatic acceptance. Original authored HTML not supplied; exact compiler-versus-authoring attribution remains unresolved.

## Revised evaluation policy and next gate

User clarified private self-use and preference for better tools without additional payment. Do not exclude copyleft solely because FramePilot is MIT. OpenMontage at `d56b9ab` (AGPL-3.0) is eligible as an independent local evaluation; retain license/notices, review combined-work and network/distribution obligations before integration. AGPL does not generally license output solely because it was generated by the program; review actual content/assets. Anything2Explainer at `0c118b3` permits genuinely noncommercial use, including personal experiments without anticipated commercial application; prior monetized channel objective means no use for that purpose without author permission. Do not assume private operation equals noncommercial activity. Keep noncommercial code outside FramePilot. Zero additional paid API calls and separate rights/publication HOLD remain.

Next gate: actual OpenMontage atelier workflow, not another prompt-only adapter. Pinned upstream supports Codex and explicitly recommends topic-specific art direction, distinct scene composition and bespoke motion rather than stock scene templates. Local Ollama/LM Studio orchestration is still listed as coming soon at this revision. Use the existing Codex session only if its included usage is available without additional payment; this is a hosted-agent-assisted creative reference, not an all-local autonomous qualification. Keep separate checkout/workspace, no credentials or production mounts in generated-code renderer, no paid API or automatic fallback, exact 300-frame fixed benchmark and original narration. Retain proposal/taste profile/art direction, scene plan, code, render/critique, provenance and any usage/cost limitations. If the required agent or runtime cannot operate within the constraints, stop and report. No new custom renderer or integration until output is reviewed.

## OpenMontage independent comparative review

Independent uploaded-media review after `135ee59`: narrated MP4 SHA-256 `1859f53a52013fb84b7e80501337cf298f913f35f0836e29353c8b3102450b7d` matches comparison receipt (receipt SHA-256 `305b4950e507de9eb043a62a87b03937ce55603ee7018518269b9332a8481857`). Independent FFprobe: H.264 1920x1080 30/1, 300 frames, 10.000 s; AAC mono 24 kHz, 235 frames, 10.000 s. All four comparison videos decode to identical PCM on the same independent FFmpeg build (`15b18a79705f845710f722d864f9da52959da363c199f0ad304e0226d441876f`). Reproduced 26/49 near-static intervals, mean RGB difference 2.8498. Seven sampled frames at 0.6, 2.1, 3.8, 5.6, 6.8, 8.0 and 9.3 s confirm request arrival/reception, configured route, folding request fields into event, and handler reading preserved values. Subject-specific action and composition materially improve on the three prior candidates. Limitations: still presentation-like, spare layouts and fast final beat; simplified illustrative event labels, not literal AWS payload schema. Independent comparative creative PASS for this one scene; not owner editorial acceptance or general documentary readiness. Original silent clip and full source/rights archive not independently inspected in this review. Codex-assisted, no extra provider spend reported; actual served model, usage and marginal cost unknown.

Next: standalone 60–90 s psychology pilot (suggested topic: why we procrastinate), fresh subject-specific character/environment/metaphor art direction, 6–10 distinct visual beats with persistent continuity, grounded non-diagnostic educational narration, local Kokoro and measured timing, no paid providers or fallback, existing included Codex usage only. Reuse qualified OpenMontage Atelier sandbox and rendering workflow, not AWS creative compositions. Review representative stills and a short opening pilot before full render, at most two targeted revision rounds, and independently review all final beats. Preserve sources, asset rights, scene timing, exact code, frames and media receipts; verify exact frame/audio/caption integrity and zero new paid provider calls. No new custom renderer or Studio/Worker integration. Owner acceptance remains pending; private evaluation may proceed without publication or production approval.

## Distinct-topic pilot — ChatGPT takeover

Codex reached its included usage limit before authoring the psychology pilot. ChatGPT-authored replacement started directly on main: `78be2e7`/`701e10a` factor the existing pinned Kokoro synthesis and exact sample/frame timing into a domain-neutral path while retaining the legacy architecture validation and edge receipt shape; `5bb8ccf`/`e89c2e4` author the 171-word, 16-cue, eight-scene source-grounded story and topic-specific art direction; `48634b5`/`ad73531` author a bespoke original SVG/Remotion composition with a persistent fictional character, desk, phone, report, environmental changes, metaphors and caption timing; `8d6e1fb` stages measured speech/props and verifies exact silent/narrated media; `a5b26d7` adds focused cue/compatibility tests. No new renderer, external artwork, paid inference, upstream source incorporation, or production changes. This is ChatGPT-assisted authored reference content, not local autonomous generation. Source committed; local tests, measured duration, actual upstream scaffold/scene artifact validation, renderer execution, opening pilot, frame review and full creative acceptance remain pending. The prior qualified Atelier Docker image and launcher are only present on the operator's Mac; inspect the retained launcher and qualification wrapper before reusing them rather than guessing paths or bypassing isolation.

## Measured psychology preparation and opening gate

Local preparation at `8082ff5`: TypeScript transpilation passed, all 140 Python tests passed (22 maintained, 118 research), formatting committed/pushed; all 16 pinned Kokoro cues completed. Evidence `tmp/fp060-psychology-atelier-wg3ifhcb`: 2,100 exact frames / 70.000 s, opening 239 frames, eight scenes, 16 cues; narration M4A SHA-256 `83ab5f7bc9ad3d01df6150b5ccf90f27403fee8f9162fc7f65ef0fba1996452c`, timing `1b1ca0a69a81b235984d9a6bebde9b916dc38423a6c48a62f1e43acc33eb116f`, composition `37c63577dcb0c51894c1eb55de8aa6eaf695aadc84ab1b46703abff3e599b461`. A final unrelated VS Code settings checksum failed after successful preparation; do not reset settings, repeat TTS or rerun the full regression. The retained AWS launcher and wrapper were read from actual terminal output; qualified image `sha256:2cfa2c1adf3bcdc1368b47e2992a6813eaf712c46d58a80982865936c4e0307c`. `fe038a0` / `04e9ae5` stage a fresh sibling job, verify pinned upstream compose and scene/edit schema blobs, use the existing isolated launcher and image, produce eight midpoint stills and the opening via upstream Atelier `VideoCompose`, and retain verified original narration. This is a new bounded preview adapter, not execution of all upstream agent or proposal stages. Execution pending; no full 70-second render before visual review.
