# FramePilot production handoff — start here without chat history

## Resume without memory

Use the newest verified checkout. Read AGENTS.md and the Active queue in todo.md first. Check `git status -sb`, `git log -3 --oneline` and `git branch -vv` before syncing. Fetch when possible and compare both sides. Never reset local work or push without authorization. If a cloud checkout lacks the Mac checkpoint, obtain the newer checkout or owner-provided snapshot before editing. A healthy API alone cannot identify running code.

### Current operating priority

**Current priority (2026-12-27): Systems of Tomorrow only.** The Human Paradox and further illustrated animation development are suspended until Systems of Tomorrow has made actual profit and the owner explicitly authorizes resumption. Preserve the shared capabilities and existing production history; do not generate, reimport, regenerate or publish a suspended-channel video. See [suspension record](human-paradox-suspension.md).

Read [the latest handover](development-handover.md) for observed preservation and cleanup evidence. Neither Git tags nor a source bundle guarantee that local MP4s, narration, databases or historical CLI checkpoints remain present. Do not retry deleted qualification runs, force protected Trash purges or recreate a missing historical video silently. Confirm actual artifact identity/availability if needed; stop on missing dependencies.

### Zero-memory start for the active channel

1. Read the current [active queue](../todo.md#active-queue), [Systems of Tomorrow video-package](../content/systems-of-tomorrow/video-package.md) and its linked visual standard. Older example-specific channel README and archived style proposals are reference evidence, not current runtime truth. Only the exact live approved style, theme, context and wire schema establish current production eligibility.
2. Before proposing the next video, inspect the existing repository package roster and the channel's actual Studio projects and YouTube published/scheduled roster as available. A checked-in package does not prove a live project, and an export does not prove publication. If the owner has not requested a topic, present relevant grounded candidates, not an unsolicited draft. No work on the suspended channel.
3. For a requested new video, export current context using step A below with `systems-of-tomorrow`. For an existing video, identify project ID and latest relevant revision first; use the existing read-only API and compare the saved brief, storyboard, style/theme and editVersion. Do not revive a deleted test project. The currently approved voice/profile must be checked; Qwen (the owner’s cloned English voice at 1×) is the approved preference for new Systems of Tomorrow authored videos after local style activation. Verify the fresh context’s explicit profile and runtime; never alter historical narration.
4. Proceed at the first missing gate using sections 1–6. Keep preparation local and bounded, external authoring complete, and existing technical rendering unchanged. No Studio/Worker restart for docs/skills or content-only changes while runtime support is verified.

Read-only source/context command shapes (execute on the Mac; do not assume the cloud can access it):

```bash
cd ~/Projects/framepilot
git status -sb
git log -3 --oneline
git branch -vv
git ls-files 'content/systems-of-tomorrow/*/storyboard.json'
curl -fsS http://127.0.0.1:3000/api/health
source ~/.framepilot-runtime
pnpm --filter @framepilot/storage channel:authoring export systems-of-tomorrow
```

Use the actual returned context directory; send only context.json, artwork-inventory.json and storyboard-wire-schema.json if an agent cannot access the Mac. Reuse exact fresh files if already supplied. A CLI environment flag and healthy API do not prove active feature flags or renderer identity. If Studio is unavailable, follow section B; do not start a parallel production pair.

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

The default externally authored workflow assigns **all creative decisions and candidate selection to the authoring agent**, not Ollama/Gemma or the owner. Complete direction bypasses local semantic planning; the explicit local planning action is optional only for an owner-requested incomplete eligible direction. The worker still owns measured media and deterministic rendering. Automatic Fast/Manual generation remains a separate supported user choice; no hidden fallback. Longer videos use the supported canonical section/assembly and mastering contracts, not an improvised second engine.

## 3. Design quality before rendering

- Begin with an original visible subject matching the hook, a causal story, a worked example with honest evidence, and a final outcome resolving the hook. Every scene must earn its duration.
- Select original, exact role-eligible artwork from the fresh inventory; never fabricate asset IDs, copy a reference or infer semantic state from artwork. Use the most relevant compatible family, not generic stock symbols.
- Match treatments to meaning: routed/guided flow for transport and arrival; layered/persistent/adaptive connected mechanism for state, blocking and continuity; unit stack/chart/comparison for evidence; readable statements and inert code for definitions and implementation; integrated diagram plus code when mutually explanatory. Foreground framing is an explicit opt-in on compatible guided flow and integrated instructional contracts, not a universal camera. See docs/foreground-composition.md, docs/connected-mechanism.md and the current wire schema.
- For each scene, consider at least two genuinely different eligible visual candidates when a meaningful alternative exists; reject unsupported/artifact-prone candidates, record alternatives, selected candidate ID, selection rationale and expected visual evidence in the existing scene/artwork/animation sidecars and receipt (follow actual schemas). Agent chooses the complete candidate set and winner; do not ask the owner or local model to decide routine creative details. Simple necessary holds can record why a second treatment adds no value. Where feasible inspect source/native preview samples of the selected treatment before expensive jobs; distinguish candidate stills from measured motion and full export.
- Art-direct in executable scene data: subject hierarchy, native layout, protected paths, distinct causal beats, stable actor IDs, meaningful movement, matched phrase anchors, readable code/labels, sufficient complete-code reading time, caption space and final payoff. Never invent measured timings or arbitrary coordinates. Keep adjacent continuous actor identity, actual state and layout.
- Use seven files: research.md, narration.md, scene-direction.json, artwork-selection.json, animation-direction.json, storyboard.json, authoring-receipt.json. Storyboard and persisted approved revision control rendering; reconcile all sidecars after edits. Record exact style/theme, source, inventory/wire digests, payload hashes, plan and validation limits. Publishing text stays in chat.
- The canonical worker owns speech synthesis, Whisper alignment and reconciliation, measured phase choreography, final manifest, layout, preview, export and standard/modular mastering. For new Systems of Tomorrow authored English videos, the owner-approved Qwen clone (`sina_clone_v1`, 1×) uses explicit `authoredPacingProfileId: "qwen-sina-clone-en-us-1.0-authored-v1"` after verified local preference activation and opt-in. The actual long-form narration passed owner review; verify actual Shorts separately. Read [narration quality](narration-quality.md). Other channels retain their own voice; historical requests, revisions and exports retain their profile. Listen to the actual mastered export before publication.

## 4. Native production and successor procedure

For the active Qwen incident, use the [reviewable wording and successor retention gate](production-reliability.md#reviewable-spoken-wording-and-successor-checkpoint-retention). Schema 029 and the prior private runtime fingerprint were qualified on the Mac. Native v2 still held Scene 10; do not retry that same text. Qualify the source candidate, create one editable same-project successor via Media, review and approve in Script, then prepare media with independently verified unchanged checkpoints. Never import raw diagnostic WAVs as registered provenance or weaken resource thresholds.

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

## 6. Reproducible operator checklist (new channel to final delivery)

Start at the first missing gate, not necessarily step 1. Never presume access to the owner's Mac from the cloud. Use connector readback or ask for one consolidated terminal result when a Mac-only fact is required.

### A. Channel onboarding and context

1. Ask only for the missing creative brief: channel identity, audience/language, content promise, intended short/long formats, references and voice preference. Research original direction, not a reconstruction of another creator. If the owner requests channel setup only, do not invent a video.
2. On clean current source, use `pnpm --filter @framepilot/storage channel:authoring bootstrap NEW_CHANNEL_ID` for a new ID, or `pnpm --filter @framepilot/storage channel:authoring export CHANNEL_ID` for an existing channel. Bootstrap is read-only. Check slug uniqueness and existing channel/theme roster. Follow the style consultant's current canonical API create/style-save workflow; persist and read back actual channel, theme and immutable reviewed style. No fabricated IDs, no direct SQL, no overwriting previous styles. Save channel-specific onboarding/style and video-package rules under `content/<channel-id>/` as specified by that skill.
3. Require the exact three exported files: context.json, artwork-inventory.json, storyboard-wire-schema.json. Verify canonical digests using the current exporter/receipt contract, role eligibility, theme reference, channel ID, approved style version, accepted capability and source identity. A style approval is not proof every treatment is rendered or that active processes are current. Do not import an unapproved style or unsupported essential treatment.
4. Choose the most suitable qualified native capability for that channel. Technical comparisons, traces, state boards, charts, records, code and text are available only in the supported wire modes; human narrative may require original character, environment, event, continuity and sound direction instead. Do not transplant Systems of Tomorrow's visual templates, narrator, theme or editorial assumptions into another channel. If an essential treatment is unsupported, report the gap; either redesign within supported contracts with owner agreement or qualify a reusable shared capability once. Do not start a parallel production engine.

### B. Native runtime preflight

On the Mac, in a clean/current checkout for an ordinary supported video, collect:
```bash
cd ~/Projects/framepilot
git status --short
git log -1 --oneline
docker compose ps
docker exec framepilot-db-1 psql -X -U framepilot -d framepilot -Atc \
  "SELECT count(*) FROM jobs WHERE status IN ('queued','running');"
python3 -B scripts/host-resource-manager.py --check
ollama ps
ps -ax -o pid,etime,command | grep -E '[t]sx src/index.ts|[n]ext dev|[n]ext-server' || true
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
```
Respect the host readiness result, disk/memory/swap and one-heavy-job limit. A degraded memory reading is an advisory to investigate; neither free disk nor a healthy endpoint guarantees capacity. If native processes are stale and jobs are idle, stop the old terminals normally; keep PostgreSQL running. Verify port 3000 and one native Studio/Worker pair; never start both Docker app services and native apps against the same DB. Use actual current settings from docs/local-operation.md; the following is the retained local authored Michael launch shape, not the Qwen configuration. For Systems of Tomorrow Qwen use the already-qualified private environment: `source ~/.framepilot-runtime && caffeinate -i pnpm dev` in one terminal and `source ~/.framepilot-runtime && caffeinate -i pnpm dev:worker` in another. No duplicate native pair.
```bash
# Studio terminal
cd ~/Projects/framepilot
FRAMEPILOT_ENABLE_CREATOR_WORKFLOW=1 \
FRAMEPILOT_ENABLE_EDITORIAL_PLANNING=0 \
FRAMEPILOT_ENABLE_CALIBRATED_PACING=1 \
FRAMEPILOT_ENABLE_MICHAEL_NARRATION=1 \
FRAMEPILOT_ENABLE_HOSTED_GENERATION=0 \
FRAMEPILOT_ENABLE_HOSTED_RECOVERY=0 \
FRAMEPILOT_ALLOW_REMOTE_OLLAMA=0 \
caffeinate -i pnpm dev
```
```bash
# Worker terminal
cd ~/Projects/framepilot
FRAMEPILOT_ENABLE_CREATOR_WORKFLOW=1 \
FRAMEPILOT_ENABLE_EDITORIAL_PLANNING=0 \
FRAMEPILOT_ENABLE_CALIBRATED_PACING=1 \
FRAMEPILOT_ENABLE_MICHAEL_NARRATION=1 \
FRAMEPILOT_ENABLE_HOSTED_GENERATION=0 \
FRAMEPILOT_ENABLE_HOSTED_RECOVERY=0 \
FRAMEPILOT_ALLOW_REMOTE_OLLAMA=0 \
FRAMEPILOT_HOST_RESOURCES=1 \
REMOTION_BROWSER_EXECUTABLE="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
KOKORO_PYTHON_PATH="$PWD/models/kokoro/.venv/bin/python" \
caffeinate -i pnpm dev:worker
```
Verify readiness, exact source and feature flags; clean context export with the same opt-in when applicable: `FRAMEPILOT_ENABLE_MICHAEL_NARRATION=1 pnpm --filter @framepilot/storage channel:authoring export CHANNEL_ID`. A CLI flag alone does not establish active Studio/Worker parity. No paid/hosted generation or recovery. Leave optional editorial planning disabled for complete externally authored boards; enable it only for an explicit owner-requested eligible incomplete-direction task. Do not enable a flag unverified in the current source.

### C. Author and seal the seven-file package

- Establish topic, truthful hook, question, decision/payoff and intended audience/format. Research primary evidence, date, limits and citations; mark constructed examples, numbers and fictional cases as illustrative. Never use an unsupported benchmark as a title claim. For long-form plan chapters with distinct learning goals, bridges and one coherent narrative, not concatenated repetitive Shorts. For Shorts, prioritize immediate readable subject and one question resolved. Use a relevant end question when it helps discussion, not mandatory filler.
- Native complete ordinary English authored path: prefer exact `authored-native-artwork-v2` where the fresh wire/context supports it, including 5–1200-second mixed-visual channel/standalone imports. Historical automatic duration ranges and legacy documentary/brand policies are not a restriction to impose on a supported native authored video, nor can native support be extrapolated to other policies. Read schema limits each time.
- Select varied topic-specific compositions and compatible exact artwork, semantic state and actions. Use action-only and initial actor context when supported; deliberate focus only to reveal a specific detail. No repetitive cross-video storyboard/template or gratuitous repeated zoom. Keep stable actors across cuts, reveal tokens only on measured causal beat, clear routes and unobstructed labels, purposeful foreground, readable evidence/code with sufficient hold, caption-safe hierarchy. Use native types/props and phrase anchors, not sidecar-only wishes, invented artwork IDs or timecodes. Use static holds when action is unnecessary. Preserve historical modes.
- Use current `packages/ai/src/pacing.ts` profile and `Intl.Segmenter("en",{granularity:"word"})` word-like count. Plan meaningful scene speech against measured voice rate, allowing current canonical inter-scene pauses (0.25 s nonfinal in current contract). For Qwen use the actual long-form evidence in narration-quality.md and representative measured passages; Shorts remain a separate qualification. For an explicitly selected alternative, Michael's 158-word independent holdout took 82.574 s; the first real 111-word six-scene Short exported at 49.267 s, so roughly 135 words is a planning estimate for a comparable 60 s Short, not a guaranteed universal rate. Long-form use representative passages and chapter budgets, then measure; do not force arbitrary speech speed, silence or fixed duration. Maintain exact on-screen notation separately from pronounceable narration; test difficult numeric/technical phrases. Retain protected quantities, units, negations and meaning.
- Build the seven named files only. Exact storyboard is the executable truth; narration copy, per-scene direction, selected relevant artwork, executable motion and research must agree with it. Validate every scene: unique IDs, actual graph/actor/token relationships, ordered nonoverlapping spoken anchors, continuity, required/allowed fields, all scene budgets and exact planned total, correct orientation, profile, approved theme/style, visual variety and factual provenance. Receipt records exact current source and exported context/style/theme identifiers and digests, exact six other file byte hashes (as specified by existing receipt contract), checks actually executed and pending gates. Do not claim a cloud JSON check is native TypeScript schema validation.
- Format intended files before computing hashes; ensure exactly one terminal newline, especially Markdown. Inspect new files as well as tracked diffs: stage only the intended package, run `git diff --cached --check` (which includes new files), and check Prettier when applicable. Recompute receipt hashes after any formatting or narration/scene edit; verify hashes again before delivery. No blank line at EOF. Never commit generated media, temporary evidence, Next dev's generated types, credentials, or unrelated changes.
- Exact local schema gate (replace package path with the actual one):
```bash
node --experimental-strip-types --input-type=module <<'JS'
import {readFileSync} from "node:fs";
import {CreateNativeVideoRequestSchema} from "./packages/schemas/src/creator-native-theme.ts";
const request = CreateNativeVideoRequestSchema.parse(
  JSON.parse(readFileSync("content/CHANNEL/VIDEO/storyboard.json", "utf8"))
);
console.log("Storyboard validation: PASSED");
JS
```
Additionally assert requested duration sum, exact selected profile, voice binding and board/brief consistency. For new composed conceptual packages sealed with authoringGateVersion 1, run `node --experimental-strip-types scripts/validate-authored-package.mjs content/CHANNEL/SLUG`; it checks all seven-file payload hashes, strict native request, narration, selected profile, sidecar parity, exact unique ordered anchors and declared initial/final states. The ordinary importer also invokes the gate for explicitly sealed packages before any API call; unsealed historical packages keep the previous route. Fix observable authoring problems and rerun before import. Longest word gap is a review advisory, not measured timing. Existing historical packages and other render contracts remain unchanged. Deliver an actual path/commit or validated package and single safe Mac command. Commit content separately from engineering, directly on main, verify remote readback; use the owner's current push authorization. Do not overwrite or reset dirty source; on a failed check, repair precisely and revalidate. No duplicate package/import if state already exists.

### D. Import, prepare, review and render

- For a new video, `python3 -B scripts/import-authored-storyboard.py content/CHANNEL/VIDEO/storyboard.json --create`. The helper checks existing title/identity and exact readback, not unconditional replacement. Use returned URL and verify correct project/revision, draft, scene count, planned duration, no generation job, no paid inference, saved native theme and profile. For an approved existing revision, preserve it and use fork/edit/readback, never import a duplicate.
- For a successor API operation, read `GET /api/v1/revisions/{id}`; envelope carries sourceRevisionId/editVersion/narrationSettings/authoredPacingProfileId, nested revision carries id/projectId/status/brief/storyboard (inspect actual schema/response; never guess). Use canonical `POST /api/v1/revisions/{parent}/fork` and `PATCH /api/v1/revisions/{draft}` with expectedVersion and storyboard. Check exact saved board, intended parent/project, draft state and voice/profile. Do not fork repeatedly on an assertion failure; inspect what already persisted.
- In ordinary Studio the owner reviews Script, checks narration/visual properties/facts, approves saved version; then clicks Media preparation. Kokoro synthesizes, Whisper aligns/reconciles; worker freezes measured timeline/manifest and measured phrase choreography. Verify selected voice and actual audio/cues and measured duration. On HOLD compare approved narration to raw captions and listen to saved scene audio. For equivalent written/spoken multiplier (hundredfold/100-fold) use qualified shared normalization; wrong magnitude/units/negation or insufficient alignment remains HOLD. Preserve raw evidence, retry same revision with valid checkpoints after a shared fix; fork only when script/creative data changes. Never bypass or auto-approve.
- Preview actual measured timeline, then normal Export. Render progress reports measured supervised progress, not invented percentages; if stuck inspect actual worker logs, job status/phase, failure, resource pressure and source identity before retrying. Do not rerun an already completed job or kill active processes. Reuse normal standard/modular render/mastering; no separate video engine or manually concatenating sections outside canonical contract. Long-form actual render capability, disk/memory and editorial acceptance still need evidence for that cut.
- Before declaring success, confirm registered artifact identity/manifest and that the file actually exists (including after historical cleanup). Review exact downloaded final MP4: `python3 -B scripts/review-authored-export.py "/actual/path/video.mp4"`. It probes H.264/AAC, resolution, decode, duration, SHA-256 and one-per-second phone-width frames; it is not editorial approval. Watch the entire clip and listen to actual audio. Inspect opening, scene boundaries, motion start/mid/end, response/actor visibility, code/graph hierarchy, captions, sound, silence/pauses, factual relevance, rights, final payoff. Compare actual manifest against approved script and output orientation. If any element fails, route via section 5, preserve original, only correct affected shared boundary or data successor. Reuse actual reviewed evidence for unchanged cut, never approve a different hash based on prior fixtures.
- Record exact source/runtime, channel/project/revision, export hash, actual duration/resolution, reviewed scope, audio/caption/factual/rights status, any timecoded defect, and owner decision. No false promise of perfection or guarantee of future retention. After a successful render, return actual evidence and the next required owner action; do not requalify unchanged engine or repeat every test on each video.

### E. Delivery, scheduling and next channel

Use the publishing skill for every requested video. In chat deliver truthful title and alternatives, description, relevant keywords/tags/hashtags, pinned question/comment, playlist, upload settings and proposed scheduling (timezone explicit, actual existing queue checked). Chapter timestamps only from actual measured cut; no fabricated metrics or claims. Draft packaging is provisional. Generate the personalized thumbnail outside the seven-file production package. Publication/scheduling requires explicit owner authorization and the exact reviewed cut/metadata/settings; verify actual scheduled or published state, not just an API submission. Review actual analytics at comparable time windows (engaged views, retention/first seconds, swiped away, comments and subscribers where available); treat small sample comparison as a hypothesis. Carry durable channel-specific findings into the style/video-package conventions only when justified, without rewriting historical approvals.

For a future owner-authorized channel, read these same four skills, the current repo and fresh channel bootstrap; decide the channel's own identity/voice and capability fit. Do not assume a prior technical video acceptance proves another genre is supported. Preserve previous content/media, use the same runtime and review gates, and continue at the first missing gate. Do not require old chat, stored memory, or recurring engineering batches for supported content.

### Supplied illustrated directions in Studio

With creator workflow enabled, open New video → Review authored illustrated draft and load the native storyboard.json. Complete scene direction opens for review locally with no model request. The optional editorial planning flag only enables the explicit Ollama action for incomplete direction. Review the actions and warnings before saving a draft. The review checks phrases against narration text. Only measured media can establish caption timing.

Use Videos for an existing production. A same-title match in the selected channel or standalone library blocks creation on this page. This is a preflight check, not a database uniqueness guarantee. The CLI can also reuse an identical import. For a separate production, set its distinct title in the request, brief and board before sealing the package. Preserve historical approvals and use the normal revision workflow for edits.

Personalized thumbnails: follow the mandatory owner-photo thumbnail policy in `framepilot-youtube-publishing` for every new landscape or portrait video. Ask for a reference photo if unavailable; deliver the rendered image outside the seven-file production package.

## Session-independent final handoff
Use [session continuity](session-continuity.md) and the four current skills. Topic selection must consider actual channel inventory and performance when available. Deliver the seven-file authored package plus separate chat-only publishing materials, including three titles, detailed keyword-led description, measured chapters, tags, personalized thumbnail(s), relevant cards/end screen and optional quizzes. Keep private photos and publishing artifacts outside Git. Verify final export and approval independently; do not repeat already completed production or bypass protected history.

## Authored media reliability

For an existing approved revision with a media failure, follow [the shared recovery contract and native qualification steps](production-reliability.md). Do not reimport the sealed package, clear checkpoints, change voices, or start a second worker to repair one failed scene.
