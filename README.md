# FramePilot

**From idea to motion.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

FramePilot is a local-first AI-assisted video production orchestrator for educational explainers, illustrated storytelling and long-form documentaries. It combines structured planning, measured narration, source-backed artwork and deterministic rendering.

## Start here

Read [AGENTS.md](AGENTS.md), the [active queue](todo.md#active-queue), the [operating procedure](docs/production-handoff.md) and [latest engineering evidence](docs/development-handover.md) in the newest verified checkout. The Mac can be ahead of GitHub. Start with read-only checks. Never infer approval from a commit. See [production reliability](docs/production-reliability.md) for the shared authored media recovery contract and native acceptance gates.

**Active priority: Systems of Tomorrow.** Reuse the existing technical production path; read [the channel-specific video package](content/systems-of-tomorrow/video-package.md), its visual standard and the live approved style before authoring. No new engineering cycle for supported videos.

**The Human Paradox is suspended.** Both authored videos and shared illustrated work are preserved under the [suspension checkpoint](docs/human-paradox-suspension.md); publication remains HOLD. Resume only after actual Systems of Tomorrow profit and explicit owner authorization. Development cleanup does not prove historical media are still playable; see [latest handover](docs/development-handover.md).

The four [repository skills](.agents/skills) cover continuity, channel style, video authoring and publishing. On the Mac run `python3 -B scripts/install-global-skills.py` to install missing links, then `--check` to verify them; global ChatGPT skills are synchronized separately. The current repository is authoritative. Agents without installed skills can read the corresponding SKILL.md files directly.

## Earlier qualification evidence

**Connected semantic mechanisms:** additive shared state-board presentation with visible gated links, measured illustrative packets and explicit occupancy. [Contract and qualification](docs/connected-mechanism.md); source-qualified, Mac render and editorial review pending.

**Instructional presentation Mac qualification (2026-12-20):** See [qualification record](docs/instructional-presentation.md).

Guided visual direction and persistent actor compositions are engineering-qualified. See the [qualification record](docs/persistent-mechanism-board.md). Editorial HOLD remains.

[Capability catalog and current operation](docs/capability-catalog.md) is the authoritative feature inventory: existing UI routes, source owners, qualification scope, opt-in gates and remaining gaps. Read it before proposing a new feature or following historical run instructions.

Michael and the owner-approved Qwen clone are available for explicit opt-in authored narration. Systems of Tomorrow uses the approved Qwen preference after the versioned local style activation; new packages bind the exact profile from fresh context. Review each actual export by ear. See [narration quality](docs/narration-quality.md). For Qwen long-form resource deferral, bounded recovery and reviewable wording successors, follow the current [native acceptance gate](docs/production-reliability.md#reviewable-spoken-wording-and-successor-checkpoint-retention); do not change voice or bypass checkpoints.

## Project status

| Capability | Status |
| --- | --- |
| Core Studio, worker, CLI, media and rendering | Engineering-qualified |
| Technical architecture video direction | Owner-accepted within tested scope; frozen |
| Channel and standalone creation | Database, API and browser qualified |
| Native themes and brand presentation | Engineering-qualified; actual branded Fast export and visual presentation verified |
| Psychology storybook | Engineering-qualified; editorial HOLD |
| Long-form documentary | Actual 64-scene, 900-second storyboard completed; same-revision recovery and adaptive pacing live-qualified; original editorial HOLD |
| Local runtime | Native Studio and Worker, PostgreSQL in Docker. Verify running versions separately. |
| macOS production resources | Native host service and stage-boundary gate live-verified; substantial swap pressure persists with the local 12B model |
| Publication | Not approved |

Preserve the [Systems of Tomorrow foundation](docs/technical-channel-launch.md) and earlier exports. Use the active queue for current priorities.

See [frozen creator foundation](docs/frozen-creator-foundation.md) for exact commits, evidence and preservation contracts. [todo.md](todo.md) is the sole active roadmap. [AGENTS.md](AGENTS.md) defines contributor rules. Historical logs are evidence, not active work.

## Architecture

```mermaid
flowchart TD
    C["Studio / CLI"] --> W["Durable orchestration and revisions"]
    W --> DB[("PostgreSQL and local artifacts")]
    W --> A["Gemma 4 12B"]
    A --> S["Validated script and storyboard"]
    S --> T["Measured narration and captions"]
    T --> V["Validated visuals and choreography"]
    V --> R["Remotion"]
    R --> F["FFmpeg assembly and verification"]
    F --> Q["Editorial review"]
    Q --> E["MP4 / SRT / VTT"]
```

| Location | Responsibility |
| --- | --- |
| `apps/studio`, `apps/worker`, `apps/cli` | Creator UI/API, durable jobs and CLI |
| `packages/ai`, `packages/schemas` | Structured planning, provider policy and validation |
| `packages/timeline`, `packages/media` | Measured timing, immutable manifests, Kokoro speech and [Whisper captions with bounded English notation reconciliation, exact recognition fallback, batch review, verified checkpoint restoration and bounded automatic or owner-verified recovery](docs/caption-alignment.md) |
| `packages/video/src` | Shared Remotion renderer and previews |
| `packages/storage`, `packages/runtime` | Persistence, queues, artifacts and configuration |
| `packages/video/python/framepilot_video` | Maintained optional local technical-video tools |
| `e2e`, `scripts`, `docs` | Qualification, operations and contracts |
| [Retired research](https://github.com/sinariazi/framepilot/tree/e6207a2d4dfea14ffb6fd925f769ce4f5ebf5e6a/experiments) | Git history only; excluded from the active checkout and runtime |

## Creator workflow

Channels group projects and reference one or more exact versioned themes. Standalone videos can reuse compatible saved themes without joining a channel. Native themes pin immutable visual settings to the project. Legacy brand presets can explicitly supply caption styling and cut/fade transitions; palette copying is separate. Fast (30–90 seconds) runs the existing automatic private export; Manual uses existing draft/review/media/export controls (native branded shorts 5–120 seconds). The current real brand export qualification covers Fast, not a complete Manual export. AI theme choice, unified management, intro/outro, character replacement and long-form brand presentation remain future work.

A separately authored technical documentary can be supplied as an explicit native creation package (source implemented, local qualification pending). See [Systems of Tomorrow authored edition](content/systems-of-tomorrow/README.md). It starts as an ordinary review draft without a fabricated generation job or automatic approval and uses the same media/render workflow. The original automated benchmark remains unchanged.

Technical explainers use the shared artwork and execution/continuity direction; new authored technical videos prefer the corrected composed artwork policy after qualification, with legacy designs retained only for existing videos. Publishing handoff includes copy-ready text and a personalized thumbnail for every new video. Psychology uses a separate opt-in original illustrated style; current storybook output is not editorially accepted. No AI-generated final artwork or unapproved third-party assets.

### Video retention (source-staged)

Videos → Trash keeps the existing Restore action. Migration 028 adds explicit Delete permanently and Empty Trash for ordinary projects after a measured export-file preview, exact confirmation and idle checks. Database records and verified standard exports are removed; the shared registered media pool and backups are retained. Qualified and deployed locally at 3798c89d (image source 1fbc09ee); no live project was purged during release. See [data lifecycle](docs/data-lifecycle.md) for scope and pending asset ownership/archive work.

## Local operation

Check host pressure with `python3 -B scripts/host-resource-manager.py --check`. Follow [native startup and readiness](docs/production-handoff.md) before running jobs. The following installation commands are for new checkouts only.

Use Git, Node.js 22 LTS (>=22.13 and <23), repository-pinned pnpm 12.25.1, Docker Compose, native Ollama, FFmpeg and [media prerequisites](docs/local-operation.md).

```bash
git clone https://github.com/sinariazi/framepilot.git
cd framepilot
npm install --global --ignore-scripts pnpm@12.25.1
pnpm install --frozen-lockfile
```

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:video:python
pnpm build
pnpm test:e2e:install
pnpm test:e2e
```

Run targeted tests for changed behavior. Studio runs at http://127.0.0.1:3000. A Git pull does not activate a new runtime. Keep Docker limited to PostgreSQL.

Optional maintained technical-video CLI:

```bash
pnpm video:local --help
```

Use local generation only when requested. Hosted generation requires separate owner authorization and budget. Verify media rights before publication.

## Documentation

- [Frozen foundation and evidence](docs/frozen-creator-foundation.md) · [Roadmap](todo.md) · [Contributor rules](AGENTS.md)
- [Creator workflow](docs/creator-workflow.md) · [Creator workspace](docs/creator-workspace.md) · [Brand presets](docs/brand-presets.md)
- [Local operation](docs/local-operation.md) · [Deployment](docs/container-deployment.md) · [Storage cleanup](docs/storage-cleanup.md)
- [Semantic visual planning](docs/semantic-visual-planning.md) · [Documentary generation](docs/documentary-generation.md) · [Editorial review](docs/editorial-review.md)
- [AI providers](docs/ai-providers.md) · [Test strategy](docs/test-strategy.md)
- [Security](docs/security-review.md) · [Dependency security](docs/dependency-security.md) · [Data lifecycle](docs/data-lifecycle.md)
- [Licensing](docs/licensing-review.md) · [Distribution compliance](docs/distribution-compliance.md)
- [Local technical-video core](packages/video/python/framepilot_video/README.md) · [Historical research](https://github.com/sinariazi/framepilot/tree/e6207a2d4dfea14ffb6fd925f769ce4f5ebf5e6a/experiments)

Historical development logs: [pre-consolidation README](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/README.md).


## Approved visual baseline

Preserve the owner-approved visual baseline recorded in `docs/approved-visual-baseline.md`. Reference clips are approved; automatic production qualification and activation remain separate gates.

Open semantic composition v1 extends the connected mechanism with borderless actors, actor-attached routes and explicit measured phase focus. See [contract and qualification](docs/connected-mechanism.md#open-composition-v1). Older presentations remain available; the new treatment is engineering-qualified on Mac; editorial HOLD remains.

Adaptive composition v1 and integrated open focus framing add centered actor layouts, fitted measured camera groups, and compact code/diagram focus to the existing shared presentation contracts. [Contract and qualification](docs/connected-mechanism.md#adaptive-composition-v1). Source and Mac render qualified; sampled visual review completed. Real-film editorial acceptance pending.

Editorial presentation polish: bounded caption sentence-tail grouping at new composed-diagram media preparation, adaptive guided request markers and settled inventory emphasis. The actual Cache Stampede export passed stream decoding; sampled visual review identified remaining contextual storytelling, reading-time and hierarchy gaps. See [visual authoring workflow](docs/visual-authoring-workflow.md#editorial-shot-design-and-real-film-polish). Mac engineering qualification passed with 228/228 cumulative tests and both native fixture orientations. Real narrated editorial review pending.

Foreground composition v1: [shared boundary audit and contract](docs/foreground-composition.md). Actual contextual Cache Stampede successor reviewed with remaining layout gaps; additive foreground framing source and both measured manifests qualified (243 tests), native rendering qualified; actual narrated editorial acceptance pending.

New authored shots should use topic-led scene selection and stable camera framing (action-only policy when supported); see docs/visual-authoring-workflow.md. Historical manifests and editorial review requirements remain unchanged.

### Creator-authored illustrated production

The shared native production pipeline supports
`authored-native-illustrated-v1` with compatible
psychology storybook themes.

- Short and long-form English production.
- Creator-authored character expressions and poses.
- Deterministic binding to measured narration captions.
- Validation of authored motion provenance and integrity.
- Existing storyboard approval and render workflows.
- Existing technical production policies retained.

Source regression qualification passed on 2026-12-23.
Actual narrated production and editorial approval remain
separate qualification gates.

### Authored semantic visual planning (3A)

Explicit opt-in local authoring step for manual illustrated native requests. Run `pnpm --filter @framepilot/ai exec tsx src/editorial-semantic-cli.ts /absolute/input.json /absolute/new-output-directory`. Uses the existing Ollama provider and approved local model. Only undirected solo/journey scenes with one actor and existing authored anchors are eligible; existing direction is preserved. Review the new request and report before using the existing native import command. No automatic import, approval, render, or hosted inference. Motion timing and visual quality remain separate qualification gates.

<!-- framepilot-4e-checkpoint -->

### 4E — Illustrated production checkpoint

Shared illustrated production uses the existing Studio/Worker path, explicit reviewed draft creation and measured choreography. See docs/editorial-capability-qualification.md and docs/capability-catalog.md. Technical regression gate: PASS (typecheck, lint, Vitest and Python tests). Static integration references: present. Prior 4D.7 still-image qualification: five orientations rendered; body perspective and continuous animation remain limited. Prior 4D.6 private export: 3999 frames, 133.3 seconds, artifact hashes and decode passed, mastering -16.09 LUFS / -1.97 dBTP. These are retained qualification results, not a new long-form acceptance. Live creation, durable diagnostics, channel preferences and historical byte-identical reproduction are not certified by this gate. Editorial approval: false. Publication: HOLD.

<!-- /framepilot-4e-checkpoint -->

For completed illustrated storyboards, use **New video → Review authored illustrated draft** with creator workflow enabled. Local planning is optional. [Review and import instructions](docs/production-handoff.md).

Personalized thumbnails: follow the mandatory owner-photo thumbnail policy in `framepilot-youtube-publishing` for every new landscape or portrait video. Ask for a reference photo if unavailable; deliver the rendered image outside the seven-file production package.
