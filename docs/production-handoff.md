# FramePilot production handoff — start here without chat history

This is the operational decision map for all agents and all channels, including standalone productions, Shorts and long-form. It is not a new workflow or a claim that every visual family is editorially approved. The current capability catalog and scoped contracts determine what can be executed. The sole active engineering queue is `todo.md`; exact qualification and actual review evidence live in the relevant scoped documents and retained local receipts. Do not copy changing commit IDs or approval statuses into skills.

## 1. Recover the actual state once

Read AGENTS.md, todo.md, docs/capability-catalog.md, README.md, docs/production-line.md, docs/visual-authoring-workflow.md and the relevant channel style and video package. Use the four repository or installed skills by name. Cross-check source, runtime and evidence; a chat, a GitHub branch, a stopped Docker image or a passing test is not a live runtime identity.

| Evidence | Decision |
| --- | --- |
| Local source revision and working-tree status | Which source/skill/schema version exists on the Mac; retain unrelated modifications. |
| Latest scoped test and fixture receipt, with source identity | Reuse valid unchanged evidence. Only requalify affected boundaries; do not repeat baseline tests for ordinary content. |
| Actual active Studio/Worker identity and health, host readiness and idle jobs | Confirm one runtime pair, correct code and resources. A native process started before a code change may be stale even with healthy API. |
| Fresh channel context, artwork inventory, wire schema and approved style | Determine executable capability, compatible role/artwork, exact theme/style identity and authoring selection. |
| Current project/revision and actual export hashes | Identify what already exists and the next pending production action. Preserve approved revisions and renders. |

Ask for only missing live information. A command printed in chat is not its execution result. If local source has unpushed owner commits, do not overwrite or reset it to remote main. Use exact observed source and the owner's current commit/push/deploy authorization. Native Mac, container and cloud evidence are distinct. Do not launch paid inference, delete data, deploy or publish as a side effect of recovery.

## 2. Route and advance the next incomplete step

| Request or observed stage | Responsible skill | Next action |
| --- | --- | --- |
| New channel/style or missing approved style | framepilot-channel-style-consultant | Complete original channel onboarding; save reviewed immutable style; export fresh context. |
| New supported video | framepilot-video-authoring | Research and create seven complete files. Validate strict request, art and measured-phrase contracts; commit content subject to owner instructions; import normal editable draft. |
| Actual existing video needs creative correction | framepilot-video-authoring | Reuse the same project; preserve prior approved content and export. Fork an approved parent via canonical Studio revision flow, then edit and validate the successor's actual storyboard. |
| Verified shared defect or missing primitive | framepilot-project-continuity | Trace the complete affected boundary; implement channel-neutral, versioned change; preserve previous modes; qualify the smallest applicable cumulative gate. |
| Source/fixture passed, runtime stale | framepilot-project-continuity | Verify idle jobs and resources, restart the existing native Studio/Worker from exact source or use authorized deployment helper. No rebuild for docs/content only. |
| Draft available | Owner in ordinary Studio | Inspect all narration and visual properties, approve saved version, prepare media, inspect measured captions/preview, export normally. |
| Actual export available | framepilot-video-authoring + framepilot-youtube-publishing | Review actual audio, visuals, timing, facts and rights. Update exact review record and provisional chat-only upload package. |
| Publication-ready recommendation | framepilot-youtube-publishing | Deliver final text/metadata and settings; owner decides publication. |

The default externally authored workflow does not ask Ollama to rewrite creative choices or regenerate the storyboard. Automatic Fast/Manual generation remains a separate supported user choice; no hidden fallback. Longer videos use the supported canonical section/assembly and mastering contracts, not an improvised second engine.

## 3. Design quality before rendering

- Begin with an original visible subject matching the hook, a causal story, a worked example with honest evidence, and a final outcome resolving the hook. Every scene must earn its duration.
- Select original, exact role-eligible artwork from the fresh inventory; never fabricate asset IDs, copy a reference or infer semantic state from artwork. Use the most relevant compatible family, not generic stock symbols.
- Match treatments to meaning: routed/guided flow for transport and arrival; layered/persistent/adaptive connected mechanism for state, blocking and continuity; unit stack/chart/comparison for evidence; readable statements and inert code for definitions and implementation; integrated diagram plus code when mutually explanatory. Foreground framing is an explicit opt-in on compatible guided flow and integrated instructional contracts, not a universal camera. See docs/foreground-composition.md, docs/connected-mechanism.md and the current wire schema.
- Art-direct in executable scene data: subject hierarchy, native layout, protected paths, distinct causal beats, stable actor IDs, meaningful movement, matched phrase anchors, readable code/labels, sufficient complete-code reading time, caption space and final payoff. Never invent measured timings or arbitrary coordinates. Keep adjacent continuous actor identity, actual state and layout.
- Use seven files: research.md, narration.md, scene-direction.json, artwork-selection.json, animation-direction.json, storyboard.json, authoring-receipt.json. Storyboard and persisted approved revision control rendering; reconcile all sidecars after edits. Record exact style/theme, source, inventory/wire digests, payload hashes, plan and validation limits. Publishing text stays in chat.
- The canonical worker owns Kokoro speech, Whisper alignment and reconciliation, measured phase choreography, final manifest, layout, preview, export and standard/modular mastering. Use actual measured output for timing and conclusions. For Systems of Tomorrow, owner-selected Michael at 1.0× is the prospective narrator; read docs/narration-quality.md for the source-bound calibration and integration gate. Do not import a new production using an unsupported voice or reuse Sarah's calibration. Preserve prior approved revisions, audit voice/profile identity on the saved revision, and listen to the actual mastered export before publication.

## 4. Native production and successor procedure

Use docs/local-operation.md and current scripts rather than copied old release commands. Confirm no running or queued jobs before stopping services; never terminate an unrelated process or run two Studio/Worker pairs against the same DB. On the Mac verify `git status --short`, `git log -1 --oneline`, `python3 -B scripts/host-resource-manager.py --check`, `docker compose ps`, live process identity and API health. For native code changes, stop the idle old native Studio/Worker normally, restart in separate terminals from the exact committed checkout with current local feature flags, the native Chrome executable and Kokoro Python environment; verify the new process starts and normal health. Preserve DB, model files, existing media and backups. Never require re-rendering a fixture just because an unchanged supported video is requested.

Export with `pnpm --filter @framepilot/storage channel:authoring export CHANNEL_ID` in a clean checkout. Use the exact returned directory's three files. For an existing channel, an already received exact current export is sufficient; do not request it twice. A changed schema, style, eligible inventory or runtime support must be reconciled before opting into a changed treatment.

For new authored content, validate using the current CreateNativeVideoRequestSchema and existing `scripts/import-authored-storyboard.py <storyboard> --create`. The create helper is deliberately not an approved-revision overwrite tool. For a successor, use the existing Studio fork/edit workflow or canonical local API: read project and revision first; require exact intended approved parent, no unrelated current draft, original brief/theme, and matching project ID. Fork the approved parent, read the returned draft, PATCH its storyboard with current expectedVersion (not a guessed number), then read back the exact stored board. Stop on conflict, preserve any new draft, do not create duplicates or make a second fork blindly. Do not approve automatically. If brief/theme changes are needed, use the supported Studio lifecycle rather than silently altering the approved parent. Use retained narration/media only if the canonical cache validates the same inputs; measured evidence must apply to the exported revision.

## 5. Acceptance and defect ownership

| Gate | Required evidence | Meaning |
| --- | --- | --- |
| Engineering | Scoped regression/typecheck and when relevant native rendered fixtures in both orientations, exact identity and prior compatibility | Shared change works within tested scope, not real-film acceptance. |
| Runtime | Actual active source/container and dependency/health verification | Candidate is available to normal production. |
| Authored candidate | Strict request, exact artwork/theme/style, saved revision readback, factual and narrative audit | Ready for owner script review; not a rendered film. |
| Actual audiovisual export | Exact exported hash, measured duration/manifest, decode, complete playback and audio listening | Evaluate editorial quality; do not claim a sampled frame proves the entire video. |
| Owner publication | Explicit decision on the exact final cut, rights and current platform requirements | Only this permits publication. |

Review at native and phone width (including platform-safe caption/overlay area). Inspect all shot boundaries, movement start/midpoint/arrival, actor/token/code reveal, label crossings, continuity and actual narration/caption agreement. Listen to the final mastered export. Require readable labels/code, intentional space and useful variation; avoid unnecessary duplicated text and padding. Use `scripts/review-authored-export.py` where available for decode, phone frames and hash. Record limitations such as unavailable audio. Never remove an editorial HOLD because a synthetic clip passed or a new hash exists.

Classify defects by root cause: story/claims/wording/asset choice/shot direction → seven-file data successor; invalid stored semantics → schema/API; timing/alignment/phrasing → canonical media/timeline; clipping/routing/scale → shared renderer only if reproduced; discrepancy between approved preview and export → frozen manifest/mastering. One consolidated engineering release for a proven shared gap, then one real narrated acceptance candidate. Preserve earlier evidence; avoid topic-specific renderer patches and repetitive synthetic improvement batches.

An editorial acceptance record identifies exact project/revision/export, source/runtime, reviewed playback scope, facts/rights/audio status, observed defects with timecodes and owner's decision. No guarantee of perfect quality, retention or freedom from future defects. Record the actionable next step in existing todo/scoped docs with evidence rather than adding redundant task lists.

Before authoring, review recent packages for repetitive composition and use the topic-led selection and motivated-camera audit in docs/visual-authoring-workflow.md. Prefer action-only motion if verified by fresh wire/runtime; preserve old manifests and avoid automatic phase zoom. Do not confuse a consistent channel visual identity with repeated shot templates.
