# Frozen creator foundation — 2026-12-15

This record freezes the existing engineering-qualified implementation, not a new release, a blanket editorial approval, or a new production pipeline. Owner requested consolidation before further development. The active branch is main; future changes must preserve these contracts.

## Source and evidence anchors

| Scope | Exact source / evidence |
| --- | --- |
| Original functional baseline | `d1e40de6`; existing immutable tag `fp060-technical-baseline` |
| Owner-accepted technical direction | `467cd3e119130ae9e0e967a603ef3640bcef19ac`; existing immutable tag `fp060-technical-accepted-2026-12-14` |
| Detailed technical candidate | `817f51c6`; `tmp/fp060-auto-review-ylhn6h4i`, `tmp/fp060-studio-live-technical-8orcr8qe` |
| Fast technical candidates | `d70a6a16`, `26108d14`; `tmp/fp060-auto-review-mvnbrjq7`, `tmp/fp060-auto-review-xmxb8wet` |
| Unified creator DB/API/browser gate | `bf05a4e314ec5ecdd7d855e6ca538a21d425720a`; `tmp/fp060-channel-browser-74HUEFIO` |
| Branded Fast candidate | `0ee9e5b18ed22739a122af58cfc11676d857e74c`; `tmp/fp060-auto-review-k_we6qc8` |
| Original branded export | `tmp/fp060-studio-live-psychology-qkbtg4uy`; revision `d2dd32ad-52d8-4179-8b03-cdebcb9e9df6` |
| Pre-consolidation source/history | [`b7d367f6`](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/todo.md) |

The operator confirmed the annotated source tag `fp060-creator-foundation-2026-12-15` was created and pushed at exact branded candidate `0ee9e5b18ed22739a122af58cfc11676d857e74c` on 2026-12-15. Clean main, original video hash and exact candidate image IDs were verified. Never move existing tags.

Branded candidate image identities:

- Studio: `sha256:819e4a4c3bdc1607d989eb609af432ec36af5430a02f88550cfdff945f1f710a`
- Worker: `sha256:df637fa426f5a767f77d64dc7c0903cdb0108e4e3a9b5ae17072bfb7e48464d9`
- Original MP4 SHA-256: `52f952467437d163ad02ae2f2f409f402b1541ca9f337866e5cb4e7d87dc17df`
- Frozen manifest receipt SHA-256: `2c04918912e9534e6f1bdee592ed6d92cb7f30368a58233ca31fc937bca564a1`

The 194-suite regression run passed 2,290 tests (2 skipped); full TypeScript/ESLint, isolated migrations 024–025, real PostgreSQL API and both Playwright modes passed. Browser: 1 channel, 6 projects, 3 memberships, 4 native bindings, 2 queued Fast jobs, no worker or inference. Actual branded Fast: one normal Studio creation, 6 scenes, 1759 frames at 30 fps, 58.633 s video, 13.1-minute test, original export verified, exact brand settings and visible fade-in/captions. Two storyboard rejections and a read reset recovered. Production remained unchanged.

## Frozen contracts

- Existing Studio, worker, CLI, schemas, storage, measured timeline, media, renderer and durable job lifecycle remain canonical. No experimental parallel pipeline.
- Immutable channel membership, exact theme ID/version/digest and native project theme snapshot. Channel grouping and cross-channel standalone reuse remain independent. Existing unbound and authoring-only profile paths remain compatible.
- Existing native Fast and Manual creation, exact brand source validation, explicit palette copy, caption foreground/background/font/size and bounded cut/fade inheritance. No implicit upgrade or conversion. Fast 30–90s; native branded Manual short 5–120s. The real branded export was Fast only.
- Existing accepted technical visual policy, catalog/rights constraints, execution/continuity, measured media and numeric protections remain unchanged. Preserve exact prior technical candidates, manifests and exports.
- Existing psychology v1/v2 worlds and storybook v1 remain readable/renderable. Their engineering baseline is frozen; editorial quality is NOT approved. Future psychology visual work must use an explicit versioned opt-in path and retain historical output behavior.
- Do not claim pixel parity for unmarked technical outputs until the pending compatibility comparison passes. Preserve original evidence rather than regenerating it to manufacture acceptance.

## Retention and release

Git preserves code, not local Docker layers, ignored assets, databases, models, audio or videos. Keep the listed local evidence directories, candidate and rollback images, live data, private catalog and backups. Verify their hashes and identities on the Mac; no global prune, stash deletion or removal of uncertain dependencies. Retained research under experiments is not a competing runtime, and its regression dependencies are still required.

No runtime activation occurred in this consolidation. An earlier activation attempt stopped on security HOLD; the subsequent owner runtime inspection below confirms the earlier candidate is now running, but does not establish its activation/security receipt. See [dependency security](dependency-security.md) and [historical activation procedure and receipt](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/docs/creator-workflow.md#local-creator-studio-activation). The existing activation script is for the earlier b929669b candidate, not an authorization to deploy the new branded images. Any later activation requires exact-image security assessment, verified database/media backup, restored-copy migration/rollback, local-only exposure and explicit approval. The previous narrow CVE exception does not transfer automatically to the new images.

## Historical records (read-only)

- [Full pre-cleanup roadmap, all prior task IDs, qualification and failed-run receipts](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/todo.md)
- [Full pre-cleanup architecture and usage history](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/README.md)
- [Full pre-cleanup contributor and safety history](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/AGENTS.md)
- [Full creator, technical and psychology history including reviewed security exception](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/docs/creator-workflow.md)

## Observed local runtime — 2026-12-15 11:04 UTC

Owner terminal evidence after synchronization at dda210f5: Worker typecheck/lint passed; working tree clean; frozen production source diff empty and retired runner absent. Running Studio `sha256:eea47e508c0e8da50dd1b3642e551c603dd2f0ac14601e9975bfbf7bb57419ba` and Worker `sha256:0b07b91fb43caf0cfd7db2bde60514b95ee4b5168ec599919f5e9488a6eacf13` match the earlier b929669b candidate identities in creator-local-activate.py. PostgreSQL `sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a`; all three running. Migration query returned count 25, max 25; this is not a full migration checksum audit. Creator workflow enabled in both apps; Gemma 4:12b selected in both; hosted generation 0. Worker calibrated pacing and micro documentary flags 1, corresponding Studio flags unset. Execution director, modular documentary, channel authoring and illustration edit flags unset in both. Source feature presence is not runtime activation. Latest branded candidate 0ee9e5b1 is not running. Health reported nine OK checks and the expected container-visible storage warning; actual host capacity and real speech/alignment not tested by health. Inference/render concurrency one. Observation establishes current installed identities, not the missing activation/security/rollback receipt or a new risk acceptance. Do not rerun earlier activation/migrations 024–025. No runtime changes from this check.
