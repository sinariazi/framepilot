# FramePilot

**From idea to motion.**

[![Status: Private local workflow verified](https://img.shields.io/badge/status-private%20workflow%20verified-0f766e)](#project-status)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

FramePilot is a local-first AI-assisted video production orchestrator for educational explainers, illustrated storytelling and long-form documentaries. It combines structured creative planning, measured narration, source-backed artwork and deterministic rendering.

## Project status

| Scope | Status |
| --- | --- |
| Running local release | `35fb48ec0f60`; unchanged |
| Functional baseline | `d1e40de6`, tag `fp060-technical-baseline`; fresh technical and psychology one-submission private exports passed |
| Independent documentary | 9m 56s / 64 scenes; render passed, editorial HOLD despite zero creative LLM calls |
| Reference-led visual baseline | `6578109a`; 9.23-second synchronous execution proof, owner accepted the direction |
| Shared execution preview | `d394c5e7`; 21/21 focused tests, static checks and asynchronous 19.63-second render passed |
| Progressive execution preview | `97da4037`; 20/20 focused tests, static checks and 589-frame render passed |
| Shared standard artwork | `8e8f3fc4`; 41/41 focused tests, static checks and 589-frame render passed; editorial and rights HOLD |
| Architecture and cache execution | `78a2f91b`, `f940ba72`; 44/44 and 48/48 tests, both formats rendered; editorial HOLD |
| Active development | Opt-in automatic execution director in measured manifest and production render paths; local qualification pending |
| Publication / activation | Not approved |

[todo.md](todo.md) is the sole active roadmap. [AGENTS.md](AGENTS.md) defines development and preservation rules. Historical qualification is evidence, not an instruction to repeat completed work. See [runtime details](todo.md#current-runtime).

## Architecture

```mermaid
flowchart TD
    C["Creator / Studio / CLI"] --> W["Durable orchestration and revisions"]
    W --> DB[("PostgreSQL and local artifacts")]
    W --> AI["Gemma 4 12B"]
    AI --> N["Validated script and storyboard"]
    N --> T["Measured narration and captions"]
    T --> V["Validated visuals and trusted assets"]
    V --> R["Remotion"]
    T -. opt-in candidate director .-> X["Caption-anchored execution plan"]
    X --> S["Shared deterministic lifecycle state"]
    S --> R
    R --> F["FFmpeg assembly and verification"]
    F --> Q["Editorial review and approval"]
    Q --> E["MP4 / SRT / VTT"]
```

The dotted route is opt-in candidate source integration, not an activated Studio/Worker capability. The maintained [local technical-video core](packages/video/python/framepilot_video/README.md) also supports source-backed graph scenes, D2/HyperFrames/GSAP and private native Manim rendering. Those optional local tools are not alternate production deployments.

| Location | Responsibility |
| --- | --- |
| `apps/studio`, `apps/worker`, `apps/cli` | Creator UI/API, durable jobs and command-line workflows |
| `packages/ai` | Structured creative planning and provider policy |
| `packages/schemas` | Zod contracts, continuity and execution state validation |
| `packages/timeline`, `packages/media` | Measured timing, frozen manifests, Kokoro speech and captions |
| `packages/video/src` | Remotion visual components and preview/export |
| `packages/storage`, `packages/runtime` | Persistence, queues, artifacts, configuration and diagnostics |
| `packages/video/python/framepilot_video` | Maintained optional local technical-video tools |
| `experiments`, `scripts`, `docs`, `e2e` | Retained research, qualification, operation and browser tests |

## Visual system

### Existing functional baseline

Both local short workflows preserve selected visual-source families. Technical scenes use exact standard catalog artwork where required; human topics use illustrated characters, storytelling, diagrams and typography. Not every retained catalog file is mapped or cleared for publication. The V1–V6 measured continuity contracts preserve compatible identities, inherited states, spatial slots, entrances, exits and traffic. A completed recovery probe is not proof of success; explicit narrated outcomes remain required. Historical readers and immutable revisions are preserved.

### Execution-driven explanations (active source gate)

The accepted private trace showed code, application state, moving requests and waiting work on one timeline. The new `packages/schemas/src/channel-execution-plan.ts` defines a reusable data-only plan: stable actors/routes, requests and operations, caption IDs rather than authored frame positions, independent client/work lifecycles, explicit causal actions, derived work counts and elapsed example time. The compiler allocates measured frame windows; deliveries change destination state on arrival. Queue acknowledgement is not successful processing, and client timeout does not imply work cancellation.

The existing `ChannelSemanticVisualFrame` can opt into `channel-execution` through the same private Remotion composition. `ChannelExecutionStage` projects the shared state into pseudocode, participant work/status, queue readiness, packet movement and timers, using locked channel assets. The original `SynchronousTrace` review now reuses the same lifecycle compiler. Historical preview remains deliberately bounded to landscape and one client/service chain. The opt-in `composition: "architecture-v1"` supports landscape and portrait, up to two clients sharing one service/dependency or service/queue/worker chain, up to four illustrative requests and eight operations. Stable topology, active-only pseudocode and internal queue contents use the same timeline; unsupported routes fail closed. Exact standard artwork retains its existing 2–4-node binding limit. Wider graph contracts are not yet a wider visual-layout guarantee. The opt-in candidate now uses the same layout gate and saved measured manifest; local qualification and actual Studio proof are pending. No production activation is implied.

The shared asynchronous benchmark passed at `d394c5e7`. Progressive actor entrances, selective emphasis and distinct control packets passed at `97da4037`, preserving the same 589 frames and encoded narration. The next source slice uses the existing exact catalog resolver and shared version-2 artwork component for execution actors. Unmarked plans retain historical glyphs. The standard artwork comparison at `8e8f3fc4` passed 41 focused tests, static checks and a 589-frame render; private editorial and rights HOLD remain. Historical reproduction only (do not repeat for the new composition):

```bash
python3 -B scripts/fp060-queue-motion-review.py --shared-execution \
  --standard-artwork --previous-run tmp/fp060-shared-execution-review-7yig9b9j
```

See [todo.md](todo.md) for exact evidence and acceptance criteria. These are authored private benchmarks, not automatic generation, and editorial approval remains separate. Artwork support is bounded to exact retained catalog roles; wider topology, cross-scene execution continuity and actual automatic production qualification remain outstanding.

## Local operation

For initial setup use Git, Node.js 22 LTS (>=22.13 and <23), the repository-pinned pnpm 12.25.1, Docker Compose, native Ollama, FFmpeg and the [media prerequisites](docs/local-operation.md).

```bash
git clone https://github.com/sinariazi/framepilot.git
cd framepilot
npm install --global --ignore-scripts pnpm@12.25.1
pnpm install --frozen-lockfile
```

Normal source qualification uses targeted tests and static checks during development; the full gate is reserved for a meaningful release boundary:

```bash
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm test:video:python
pnpm build
pnpm test:e2e:install
pnpm test:e2e
```

### Existing Studio

The protected local deployment serves [Studio](http://127.0.0.1:3000). Follow the accepted binding in [container deployment](docs/container-deployment.md); a Git pull does not activate a new runtime. Do not recreate the running containers from historical Compose examples.

```bash
curl -fsS http://127.0.0.1:3000/api/health
ollama list
df -kP .
```

Automatic private production accepts a topic and supported short duration (30–90 seconds). The worker advances durable generation, media and render jobs after one authorized submission. Detailed local short drafts support 5–120 seconds. Technical verification is not editorial or publication approval. Failed/cancelled jobs stop progression and retain evidence. The newer frozen candidate passed real fresh technical and psychology workflows; the deployed compact release is distinct.

The opt-in live browser test `e2e/fp060-production.config.ts` operates on the exact running or isolated candidate after preflight. It uses actual Studio submission, measured media and verified downloads. See [the active tracker](todo.md) and [test strategy](docs/test-strategy.md); do not rerun already-qualified scenarios just to establish visual quality.

### Maintained local technical-video CLI

```bash
pnpm video:local --help
pnpm test:video:python
```

The supported local core includes catalog verification/staging, architecture and graph-motion rendering. Use explicit private-review opt-in, validated data-only plans and pinned environments. See [core usage](packages/video/python/framepilot_video/README.md). Local speech synthesis is explicit; no hosted inference is implied.

## Models, assets and rights

Gemma 4 12B (`gemma4:12b`) is the only new local generation model for the current gate. Hosted generation requires separate fresh owner authorization, provider eligibility and budget; historical model identities are readback-only. See [AI providers](docs/ai-providers.md).

The private official catalog retains 30 pinned bundles and 4,489 candidate files. Authentic vendor artwork and original/appropriately licensed generic illustrations are preferred. Unsupported roles, unapproved visual assets and ambiguous provenance must not be silently replaced. All examples and simulated counters must be labeled as illustrative unless backed by real measurements.

Private architecture-first geometry review (distinct notification example, synthetic timed captions, silent; not a generated video): `python3 -B scripts/fp060-queue-motion-review.py --architecture-review`. Notification geometry rendered in both formats at `78a2f91b` (44/44 tests, 540 frames each). Editorial HOLD for readability. Cache-aside source now extends the same timeline with explicit record keys, database return, fill-on-arrival and later hit; branching layout and larger text/artwork. Local cache checks and actual cache playback pending (`python3 -B scripts/fp060-queue-motion-review.py --cache-review`). No new dependencies, rendering engine, model or asset downloads are required for the active execution preview. Blender/Snow/Cycles is retired. Source verification, editorial acceptance and usage rights are distinct.

## Development and safety

Work on `main` only. Preserve the frozen tag, accepted visual evidence, historical manifests, deployed/rollback images, database, media, catalog and backups. Maintain the scratch-adjusted storage floor (at least 20 GiB; higher gates where specified). Do not broadly prune Docker or delete unknown artifacts. Never execute arbitrary model-authored code or fetch arbitrary model-supplied assets.

FramePilot is intended for trusted single-user local operation. Public hosting, untrusted media ingestion, packaged redistribution and blanket commercial licensing clearance are not established. The repository uses the [MIT License](LICENSE); third-party assets, tools, weights, fonts and voices retain their own terms. Runtime activation and public publication require separate owner approval.

## Documentation

- [Active roadmap](todo.md) · [Contributor rules](AGENTS.md)
- [Local operation](docs/local-operation.md) · [Deployment](docs/container-deployment.md) · [Storage cleanup](docs/storage-cleanup.md)
- [Semantic visual planning](docs/semantic-visual-planning.md) · [Documentary generation](docs/documentary-generation.md) · [Editorial review](docs/editorial-review.md)
- [AI providers](docs/ai-providers.md) · [Test strategy](docs/test-strategy.md)
- [Security](docs/security-review.md) · [Dependency security](docs/dependency-security.md) · [Data lifecycle](docs/data-lifecycle.md)
- [Licensing](docs/licensing-review.md) · [Distribution compliance](docs/distribution-compliance.md)
- [Local technical-video core](packages/video/python/framepilot_video/README.md) · [Historical research](experiments/hyperframes/README.md)

### Automatic execution director (candidate source, default off)

`FRAMEPILOT_EXECUTION_DIRECTOR=1` opts an isolated worker into the bounded execution director on saved technical-artwork choices in the existing prepare-media path. The director selects an explicit execution contract or declines to existing choreography. It uses only Gemma 4 12B, exact approved diagram IDs/labels/routes and retained artwork, measured narration and caption anchors. Immutable execution bindings are validated by the manifest and projected by the existing master and illustrated renderers; edits and regeneration cannot silently drop them. Compatible adjacent worlds retain their existing continuity path until cross-scene execution state is supported. No live activation, fresh inference, or editorial approval is implied; initial source gate passed 256/256 but real Fast acceptance failed on the generated graph. Candidate qualification now guides script/visual planning upstream and requires a structurally ready independent worked example before narration; logs eligibility reasons and stops before render without actual selection. Second candidate source passed 260/260, but actual Fast authoring failed its bounded batch repair before speech. Execution authoring now preserves the valid base draft and requests only one model-selected independent example with catalog roles and unique directed-route slots. Targeted repair passed 91 source tests but real authoring failed earlier on invalid base-scene edges. The opt-in base planner and individual repairs now use the same unique directed-route slots with absent slots forced false; canonical scene validation remains strict. Real retained-script authoring passed at `20aca193` (95 tests, one eligible cache-aside example); surrounding graphs still fail semantic review. A bounded route-only reviewer can inspect the exact retained storyboard, protect the worked example and propose only model-selected relationships through the existing slot compiler. First reviewer passed 17 source tests at `fccf4926` but rejected a real correction. The revised contract uses explicit add/remove route keys, precise scene diagnostics and retains the provider-validated proposal before graph validation. Explicit patch review passed 21 source tests and real local review, but scene one's database remains disconnected. Reviewer stays unwired; no full-board semantic approval. The next engineering-only test measures the unchanged retained worked example with Kokoro/Whisper and the existing worker director, with no full regeneration or render. Actual measured attempt produced a 17.278s WAV and six timed cues but the director explicitly declined. The compact single-record cache authoring contract selects only model-authored lifecycle actions and caption anchors; existing graph, illustrative labels and canonical compiler remain authoritative. Compact source passed 50 tests; real replay selected the correct narrated milestones but omitted mechanical accept and database-read initiation. Semantic expansion passed 53 tests and actual retained proposal compilation at `9ad17d81`; fresh selection split a request into two groups while choosing the correct narrated outcomes. The flat semantic contract derives request boundaries from explicit sends/replies and expands only mechanical acceptance, lookup implied by an explicit cache outcome, and initiation of an explicit database result. Flat wire replay passed at `322e2bcb` (58 tests), but fresh selection inserted an unsupported early reply and failed. Private actual-render review passed at `8fe3853a` (`tmp/fp060-execution-render-review-BCKU4m`): the retained binding rendered with the exact measured WAV, standard artwork stage and production FramePilot composition, 1920x1080, 30 fps, 519 frames, 17.3 s H.264/AAC. Uploaded MP4 and manifest SHA-256 match the receipt; sampled frames show both request lifecycles, cache population and second-request database bypass. Editorial HOLD: tiny status/packet labels, visually disconnected idle routes, sparse fixed composition, indistinguishable service/cache icons, misleading ACTIVE PSEUDOCODE heading for plain operation labels, and incorrect burned-in transcription. No new inference or creative edits. Fresh selection and full authoring remain HOLD. Shared architecture presentation iteration adds visible participant boundaries, separate directed ports, larger record/request and transfer labels, catalog-preserving role distinction, state-derived active phase and honest operation headings. Legacy non-architecture execution is unchanged; no semantic or media edits. Presentation qualified at `58279f30` (51/51 tests, video static checks); exact retained rerender `tmp/fp060-execution-render-review-IDsBpE` verified. Uploaded hashes match, 12 paired frames show connected arrows and clear miss/hit focus; independently decoded PCM is byte-identical to the earlier render. Shared visual improvement accepted for engineering, not publication; fixed composition and small secondary text remain. Next review-only script-grounded caption reconciliation uses verified English synthesized narration, a bounded unique monotonic alignment, immutable measured cue IDs/times, raw and proposed records, and rejects weak/ambiguous alignments. Caption source and retained actual reconciliation passed at `194031b8` (21/21, media static checks); `tmp/fp060-caption-reconciliation-CUJHkW` corrected four cues with identical measured anchors and raw record preserved. No production wiring. Declarative cache authoring replaces arbitrary event lists with one complete hit or miss-filled declaration per read, explicit caption anchors, deterministic lifecycle expansion and the existing strict graph/state/timing compiler. Historical bindings and render evidence remain readable. Fresh isolated director review can reconcile raw captions before binding a new candidate; no new audio/alignment or mutation of old bindings. Declarative v5 source passed at `d1fb7db2` (89/89, static checks); actual fresh selection `tmp/fp060-execution-measured-leNPrI` explicitly declined unsupported-mechanism despite a supported graph and corrected cues. Do not retry event authoring. Opt-in mechanism-first cache script authoring now selects a fixed illustrative miss-filled then same-record hit mechanism before narration; model writes seven named natural-speech phases and other script segments, canonical graph is derived and preserved with authored scene metadata. Reconciled measured captions must match the complete authored narration, then deterministic phase alignment compiles existing execution without a second model call. No production activation. Mechanism-first source passed at `ec059e14` (193/193, workspace and E2E static checks); fresh script `tmp/fp060-mechanism-first-gTYwti` failed root custom validation before speech. Actual rejected JSON was not retained, so the exact failing constraint is unknown. Opt-in local Ollama structured-response evidence now records parsed creative JSON and domain issues even on rejection, without reasoning or raw model output in ordinary logs; the generation contract and retry budget are unchanged. Diagnostics qualified at `375c5687` (152/152, affected static checks); actual `tmp/fp060-mechanism-first-1DujLf` rejected `User_101` at the record-label guard, with no media work. The retained response also starts at the service instead of the browser and uses a fragment for hit response. Accept safe underscore identifiers and later-request wording, require client-led initiation and a response verb, reject narrow instantaneous-response claims. The optional `--repair-rejected` mode passes the exact preserved draft to one model revision, validates the same mechanism, preserves scene IDs/position/service role and records the source fingerprint; no downstream inference or manual prose replacement. Revision source passed at `7920257a` (157/157 and affected static checks); actual `tmp/fp060-mechanism-first-kgNHD4` corrected actor, record, hit prose and instant-response claim and passed domain validation. Full script pacing failed at 179 words (target 144, range 123–165), before media. Keep full pacing gate unchanged. Private `--review-paced-rejected-example` verifies retained raw and validated model result, exact source and pacing failure, then measures only the unchanged structured scene with zero new inference. No full-script acceptance. Retained mechanism-first measured review passed at `54b70a1d` (46/46, worker static checks), `tmp/fp060-mechanism-first-BXPgTa`: unchanged authored example, actual speech and reconciled captions, deterministic binding selected in 8 ms, zero inference. Existing private render review now supports this exact authored evidence type, verifies source fingerprints, scene/narration, measured WAV and reproduced caption reconciliation, and renders the existing FramePilot composition without new media or inference. Retained authored render passed at `337c97d6`, `tmp/fp060-execution-render-review-hAAssX` (533 frames, 17.766667s, 1080p30, SHA-256 `ead13be8d3ded2c8407562bee20a37e829ce1a89c24dc3a374a0585243550ba5` independently matched, complete decode passed; 12 sampled frames show correct miss/fill/hit, corrected captions; secondary labels and static composition remain editorial HOLD). New independent narration budgets reserve the frozen example's exact word count and assign the remainder to ordinary segments. Private pacing revision exposes only ordered ordinary scene IDs/narration, preserves all other fields and uses the existing full-script word gate; no new media or production changes. `apps/worker/src/mechanism-pacing-smoke.ts` reviews exact measured evidence with one local request; Independent pacing passed at `54d82527` (126/126 and AI/worker static checks), `tmp/fp060-mechanism-pacing-Jscf8D`: 179 to 147 words, frozen 47-word example unchanged, one local request. Private `mechanism-full-video-review.ts` continues that accepted script through the real storyboard, five new measured speech/caption records, unchanged retained example media and canonical plan, measured duration gate, and normal ordinary choreography. The shared private render review accepts the resulting six-scene evidence only after verifying all sources. Full retained-script continuation qualified at `db1f8174` (101/101, worker/CLI static checks): `tmp/fp060-mechanism-full-video-1YhsdO`, six scenes, 147 words, 61.233333s, 1 storyboard and 8 ordinary-motion requests, 5 new speech/Whisper passes, unchanged example media and local plan, zero script or authored-director requests. Export `tmp/fp060-execution-render-review-4EMMqd`, 1837 frames, 1080p30, SHA-256 `e9f9ae7e6e192e563cab9281a6f41beff39b107d8ee9d5ff7ab5b85c626138c3` independently matched and complete decode passed; eight reconciled caption cues. Editorial HOLD: sampled frames show latency depicted as blocked/failed components, misleading inherited failure states in cache strategy, post-example redundant introduction, weak population and consistency visuals. Retained accepted diagnostics confirmed explicit service/database `failed` states, disconnected database in strategy/population diagrams, reverse cache transfer during narrated population, and `ready` state during stale-data caveat. New opt-in mechanism-first ordinary scenes persist `visualIntent: conceptual-v1`; connected flat reveal diagrams, canonical cache-aside roles/service-centered relationships, narrated store coverage and narrow query/retrieval/population route checks. Cue schema and persistence permit highlights only and prohibit operational continuity/execution in these scenes. Historical unmarked scenes and authored worked example remain unchanged. `mechanism-full-video-review.ts <pacing> --reuse-measured <successful full preparation>` reuses all six exact WAV/caption/timing records, regenerates conceptual visuals only, and the shared render review checks that reuse. Conceptual source qualified at `348b15de` (278/278, workspace/E2E static checks); fresh visual review `tmp/fp060-mechanism-full-video-lBEcNv` failed storyboard validation at `props.edges (custom)` after three calls, no media or motion. Exact rejected local responses remain preserved. Replace redundant topology selection only for authored cache context with a bounded actor-subset/title wire; project available relationships from the already authored canonical graph using distinct stable conceptual IDs. Require explicitly narrated stores and preserve exact script/example; no generated edges or operational claims. At most two storyboard calls, then existing highlight-only motion with retained media. Canonical projection passed at `d49a38e3` (258/258, AI static checks), `tmp/fp060-mechanism-full-video-YgsTSk`: one storyboard and five first-attempt conceptual motion calls, all six WAV/caption/timing records reused, frozen execution unchanged; full export `tmp/fp060-execution-render-review-Z68THc`, 1837 frames, SHA-256 `a6a81a8cb2417660a59cd6a3806aab194365faaba29ca904b1e868f40a4326f6` independently matched, complete decode passed, decoded PCM byte-identical to prior video, 24 paired sampled frames confirm removal of false states and corrected connectivity. Editorial HOLD: static generic cards, cramped routes, late introduction and no latency/freshness-specific graphics. Shared cache conceptual renderer now aligns actor slots with execution layout, collapses reciprocal available relationships into double-ended lines, emphasizes exact measured highlights and uses existing staged artwork. No new creative inference or media. Renderer qualified at `0bd08a82` (48/48, video static checks), `tmp/fp060-execution-render-review-dC686n`: exact `YgsTSk` manifest, 1837 frames, SHA-256 `b0b8b0aa792ab417bf4dd1ee0b95a3e5f1e6505dadef857e88b4200fae41923a` independently matched, complete decode passed, decoded PCM byte-identical to prior render; 12 paired frames show consistent positions and clearer relationships. Editorial HOLD: static highlighting does not explain latency/freshness, late introduction remains. New optional explicit conceptual detail authoring selects a qualitative latency or possible record mismatch lens with a unique quoted narration anchor and required canonical stores. Caption-level reveal, no measured performance values or actual data-state claims. Reuse all measured media in the next private review; source qualification pending. Semantic visual qualification completed at `024f43dc` (300/300 and full workspace/E2E checks): `8KBZrB` selected both detail anchors with one storyboard/five first-attempt motion calls, six exact reused media. Render `0IIYwe`, 1837 frames / 61.233333s, exact MP4 hash `9661b8d58ef5f7cbfcdbdf2ee53067a1ab837bbf08ad14aa210b3062ddeba14e`, full decode and identical decoded PCM independently verified; both panels visible in sampled frames. Engineering reference frozen; editorial HOLD. Next opt-in private Studio Fast worker flag `FRAMEPILOT_MECHANISM_FIRST_REVIEW=1` via existing isolated runner `--mechanism-first`: distinct fresh cache-aside topic, bounded optional ordinary-only script pacing revision, preserve raw caption checkpoints while using derived reconciled cues, no automatic rewrite of protected scenes, exact authored execution binding required. Default off, no running production change; fresh qualification pending. Fresh Studio candidate `6a942edc` passed 187 tests, full static checks and isolated builds; `tmp/fp060-auto-review-7w58sp5w` / `fp060-studio-live-technical-xo4p8mw8` completed script (initial 192 words, bounded pacing correction), storyboard and six speech measurements, then stopped at 2003 frames (66.7667s; 1980 max), zero measured rewrite attempts, no media preparation/export. Production snapshots unchanged. Retained script shows correctly positioned Laptop/Catalog Service example, latency/freshness anchors, three unanchored ordinary scenes. Narrow recovery to protect authored example and explicit conceptual anchors; permit ordinary unanchored narration-only revisions with existing directional/qualifier bounds, unchanged scene metadata, explicit store-reference and overclaim/announcement checks. Re-measure only validated candidates, accept only improved timing; same duration gate. Synthetic regression represents observed aggregate, not measured per-scene evidence. Recovery source qualified at `2b5cd60e` (110/110, AI/worker static checks), isolated build passed. Fresh `tmp/fp060-auto-review-rni3f7pl` failed earlier at storyboard (unsupported illustrative detail on intro_catalog_scale, two rejected attempts); no measured recovery or render, production snapshots identical. Replace unrestricted detail type/anchor fields with scene-specific finite view enums combining permitted canonical actor subsets and unique exact spoken anchor candidates. Plain conceptual views remain selectable; no invented anchor, incompatible actor/detail pair or automatic fallback. Historical manifests unchanged. Source qualification pending; use targeted regression before one fresh isolated submission. Exact failed script/response not available in uploaded logs. The qualified illustrative latency/freshness panels are not a measured simulation or documentary-quality motion treatment; narrative continuity remains to be verified on a fresh output. No production activation, no fresh one-click claim. Run `apps/worker/src/mechanism-first-smoke.ts` to make one fresh script request, synthesize/measure only its structured example, reconcile captions and invoke the existing worker director with a guard against downstream inference. Remaining script scenes are not storyboard/editorial approved. The existing `scripts/fp060-private-auto-review.py` accepts `--execution-director --workflow fast|detailed`; the review must produce at least one frozen execution binding for technical topics and none for psychology.
