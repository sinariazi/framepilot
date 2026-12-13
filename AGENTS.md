# FramePilot contributor instructions

Read [todo.md](todo.md) first; it is the **sole active delivery queue**. [README.md](README.md) describes the architecture. Frozen trackers and historical qualification documents are evidence, not instructions to restart completed work.

## Delivery and duplication control

- Work on the first unfinished gate. The objective is repeatable, automated, low-cost YouTube-quality videos on fresh topics, not test-count growth or a manually authored film. No further speculative animation versions before actual technical and psychology video acceptance.
- Before adding any task, component, script, test suite or provider, search the existing implementations, completed task IDs and retained evidence. Reuse or extend the canonical implementation. Do not create a parallel pipeline or reopen a completed capability without a reproducible defect or missing acceptance criterion.
- For each new change, identify the concrete user-visible blocker or failed contract and its existing owner. Fix it in the current gate. Prefer removing redundant work and consolidating overlapping checks over expanding the roadmap.
- Use targeted regression during debugging; run the full workspace, static checks and relevant browser/media acceptance once at a meaningful release boundary. Do not repeat a passed check at the identical commit/configuration unless investigating nondeterminism. Retain prior valid evidence with its exact scope. A fixture/static SVG is not actual playback acceptance.
- Update todo.md only with current status, exact evidence, blocker and next gate. Replace stale status rather than append a new milestone for each test run. Keep detailed history in Git or retained evidence. Keep historical policy readers and immutable revision compatibility; do not delete working code merely because several versions exist.
- Normal production is Studio; terminal commands are for engineering qualification only. No topic-specific production code, hidden manual creative fallback, fixture output presented as actual model output, or extra model calls to fabricate quality.

## Runtime and data protection

- Keep Gemma 4 12B (`gemma4:12b`) as the only local generation model for this milestone. Use compact bounded non-thinking planning, measured Kokoro narration, Whisper captions and the existing Remotion renderer. Blender/Snow/Cycles is retired. No new dependencies, rendering engines, model/asset downloads, paid inference or infrastructure without an explicit owner decision.
- Audit storage per [storage cleanup](docs/storage-cleanup.md) before heavy work. Resource recovery is a prerequisite when the gate fails, not a recurring independent milestone. One heavy workload at a time; stop below the provisional scratch-adjusted floor or applicable build gate.
- Protect live database/volumes, registered assets, credentials, deployed and necessary rollback images, backups, approved models, source rights and evidence. No blanket deletion, `git clean -fdx`, global prune, Docker volume pruning or forced image removal. Preserve uncommitted changes. Identify exact targets; leave uncertain targets untouched.
- Keep provider authorization, cost ceilings, immutable revisions, provenance, source rights and human publication approval. No unauthorized paid requests, destructive DB/media actions, deployment or publishing.

## Canonical visual contracts

- Both automatic and detailed workflows use the same saved visual-source choices, independently of theme. Enforce those choices in the initial planner and preserve historical defaults. No silent substitution or unqualified capability claims.
- Prefer the pinned standard architecture catalog and reusable illustrated objects. Preserve asset identity, kind, layout, provenance and channel consistency; do not copy private vendor artwork into Git or distributed images.
- The LLM selects semantic actions, never coordinates, executable code or invented timestamps. Freeze measured motion against exact narration, audio fingerprint, caption anchors, scene and timing; reject stale bindings, preserve immutable exports and replan affected scenes only.
- Derive illustrated and technical state from frozen compatible adjacent scenes, not playback history. Keep historical unmarked behavior and V1–V5 technical contracts; regeneration preserves the stored policy. V6 uses the same canonical compiler and deterministic renderer. Reserve peak spatial capacity without showing future/removed nodes; retain shared geometry, state and route direction. No invented motion from graph differences alone.
- New-node entrances require derived identities; exits, draws and disconnects require graph eligibility and narrated intent. Enforce completed entrances/draws and no traffic during/after departure. V6 trial endpoints cannot carry ordinary traffic; a completed limited probe is attempt evidence, not success. Require a separate narrated outcome, preserve direct narrated restart and never invent queue metrics or failure propagation.
- Caption segments are coarse alignment, not factual or word-level proof. Actual technical and psychology video review, including landscape/portrait presentation, precedes activation.

## Verification and release

- Format only intended files using repository-pinned Prettier; run `git diff --check` and applicable tests/typecheck/lint. If working through a connector without an executable checkout, disclose unexecuted checks and require local verification. Do not report unexecuted checks as passed.
- Current accepted compact Studio/Worker source: `35fb48ec0f60`; recovered automatic export passed. Do not rebuild, restart, migrate or activate merely to qualify source. Prepare one cohesive exact candidate after resource preflight. Reuse existing qualification and live browser tooling; verify the runtime actually under test.
- Independent editorial review of actual technical and psychology videos is required. Separate owner approval for activation and publication. The owner explicitly requested single-branch development on main (2026-12-13). Merge source history without losing work; distinguish source integration from runtime activation. Continue private acceptance on main before activating a new runtime. Never claim a merge, deployment, actual render or local check not performed.
