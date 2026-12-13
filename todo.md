# FramePilot — active delivery roadmap

Updated: 2026-12-13. **One active objective: turn the frozen automatic production foundation into a publishable technical motion-design workflow.** This is the sole execution queue. Preserve completed capabilities and historical evidence; do not reopen them for speculative development.

## Frozen foundation — complete under its tested scope

Application baseline: [`d1e40de6`](https://github.com/sinariazi/framepilot/commit/d1e40de6fd7d6ca5cb2bea079bea1410015e677c). Permanent tag `fp060-technical-baseline` created and pushed successfully by the owner (2026-12-13). Pre-motion-design roadmap and editorial evidence: [`b9cd3556`](https://github.com/sinariazi/framepilot/blob/b9cd35565f26c4d1fa2c78b2d42efdfa3732a813/todo.md).

| Frozen capability / evidence | Result |
| --- | --- |
| Studio, Worker, PostgreSQL, measured Kokoro/Whisper, captions, immutable revisions, source selection, continuity V1–V6, Remotion, modular assembly, MP4/SRT/VTT | Functional qualification complete; preserve FP-056–FP-059 and other closed task IDs. Full earlier source gate 2,042 passed, 2 skipped; later 116/116 measured choreography and 84/84 generation tests, applicable static checks. |
| Fresh technical | PASS, one submission, 8.1 min, 54.83 s, 6/6 architecture artwork bindings; `tmp/fp060-studio-live-technical-ykb7_jg5`, candidate evidence `tmp/fp060-auto-review-gfu6u0em`. |
| Fresh psychology | PASS, one submission, 15.4 min, 55.63 s, 6 scenes; `tmp/fp060-studio-live-psychology-fv3qfwvz`, candidate evidence `tmp/fp060-auto-review-yg45edw4`. |
| Exact frozen Studio image | `framepilot-studio:fp060-review-d1e40de6`, `sha256:b2092a10910e10a9c4281339c640d4559400404aada2183c777b09c9b84df9ef` |
| Exact frozen Worker image | `framepilot-worker:fp060-review-d1e40de6`, `sha256:0433a70e2054f31e6ba9e83a84e5ae8896434c476beabf439d945e8c531d26ab` |
| Artwork library | 30 pinned bundles, 4,489 retained catalog files; rights and editorial approvals remain separate. |

### Current runtime

Running compact release remains `35fb48ec0f60`; Studio `sha256:a544dc9a8df638b110090b020c3f86500f4d615225808c2412a82c93bfc6d2b6`, Worker `sha256:4530c107a046703418fc7b0f70f77836d5b009f15b9cbfe4363568b049f6bc99`, PostgreSQL `sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a`. Studio `http://127.0.0.1:3000`. Preserve deployed images, frozen pair, rollback, live data/media, backups, catalog, model and evidence. No activation or publishing.

### Independent ten-minute benchmark — complete, editorial HOLD

Retained exact exported reference `data/cli/sot-queues-reference-20261213-191430/narrated-exports/14fb45e31cd0b860630aa87cc343a0e3349110d62e632a9233bd3a6e31329c6f-burned-in`. Manifest SHA-256 `14fb45e31cd0b860630aa87cc343a0e3349110d62e632a9233bd3a6e31329c6f`; MP4 SHA-256 `de81f4a4dd26819da90b266ccf6afc267e12a1e66eaa45a4f9fdf981a434619c`. Actual 64 scenes, 36 standard artwork bindings, 86 authored action cues, 17,888 frames at 30 fps (596.27 s), zero creative LLM and ASR calls. All eight modular episodes passed rendering and assembly. Owner rejected visual quality: still the same presentation style, only longer. This establishes that stronger creative inputs alone are insufficient; it does not prove that AI planning quality is universally solved. Retain the source inputs, WAVs, export, receipt and original frames; never regenerate or overwrite them for comparison.

Owner's style reference: [system design explainer](https://www.youtube.com/watch?v=AhPWujejHCs), message-queue chapter at 23:42. Owner supplied a 41.09-second screen recording on 2026-12-13; reviewed sequential sampled frames including the system overview, notification example and timeout. Reference-led observations below; no claim of pixel matching or exact original production technique.

## Active gate — shared execution preview qualification

### Closed visual exploration

Owner's accepted direction: `6578109aadf481df31b5fa13fde5f46cf64c7346`, 277 frames / 9.23 s, 3/3 tests and video typecheck/lint passed; actual render/decode verified. Evidence `tmp/fp060-execution-trace-review-oo98ywd0`; trace MP4 SHA-256 `f82cb7914eac84fed293728a13a8b2727ca80f3a05a2b96c624706b37a94f710`. Identical comparison AAC; no new inference/speech. Owner confirmed the direction is much better, not publication approval. Dashboard experiments remain closed. Reference recordings and their observed design principles are preserved in [reference analysis](https://github.com/sinariazi/framepilot/blob/f531a49d537558234019a1b4cfb226a3ce21bcc9/todo.md). Do not repeat them.

### Implemented in source — qualification pending

- `packages/schemas/src/channel-execution-plan.ts`: strict data-only actor/route/request/operation contract, caption anchors, deterministic event scheduling and frame projection. Separate client and work states, explicit send/accept/call/wait/enqueue/acknowledge/request-work/start-work/process/complete/reply/fail/timeout. Validate identities, routes, acting participant and lifecycle; apply delivery on arrival. Queue acknowledgement is not successful work; timeout does not cancel work. Derived counts and elapsed example time, no invented performance measurements. Bound engine to 12 actors / 8 requests / 96 events.
- Existing `SynchronousTrace` adapts its historical frame-authored private inputs to the same lifecycle compiler; retains prior output projection. No second lifecycle implementation.
- `ChannelExecutionStage` is an opt-in plan in existing `ChannelSemanticVisualFrame` / `FramePilotChannelSemanticPreview`, with locked profile assets, inert active pseudocode, moving requests, client status, ready-to-receive queue, processing states, counts and timers. Current layout deliberately accepts landscape, one client/service chain and dependency or queue/worker, up to 4 requests / 8 operations. No arbitrary graph layout, progressive topology changes, production manifest or AI planner integration yet. Historical semantic plans and production pipeline remain unchanged.

### Immediate acceptance — one short shared-engine proof

Run focused tests (`packages/schemas/src/channel-execution-plan.test.ts`, `packages/video/src/channel-semantic-visual-frame.test.ts`, `packages/video/src/synchronous-trace.test.ts`), schema/video typecheck and lint, format only intended files, then use the existing runner:

```bash
python3 -B scripts/fp060-queue-motion-review.py --shared-execution
```

Actual retained source is the same fingerprint-locked documentary. Two noncontiguous excerpts: `episode-01-scene-07` frames [1583,1889), `episode-02-scene-03` [2714,2997). Four original caption intervals remapped to the joined timeline. Independently verified source SHA-256, audio cut at 24 kHz mono / 471,200 samples and original video cut at 589 frames / 19.63 s. Illustrative Order A is published, acknowledged, then polled/received by the worker and starts processing. No completion invented. Both comparator MP4s share one newly encoded AAC track from retained audio; trace captions sidecar. Actual new render, local TS tests and editorial review pending. This is a new reusable engine exercise, not another manually animated failure example or an automatic model result. No new LLM/TTS/ASR, Docker build, model, dependency or runtime mutation.

Acceptance: after acknowledgement the client timer freezes while the work remains queued and later runs; no premature completion, no lost/duplicated work; active code and route state reflect the same frame; exact measured timing; readable composition with meaningful visual progression. Review `trace.mp4`, `original.mp4`, `verification.json`. If this gate passes, proceed without another identical render.

## Next gates (sequential)

1. Extend the accepted execution layout and semantic contract for progressive architecture construction, stable before/after topology, approved internal object behavior (data/queue/cache), grouped users, selective emphasis and portrait layout. Reuse existing visual components and measured choreography; do not make separate subject-specific renderers.
2. Integrate the validated plan into the same AI fast and detailed workflows, enforcing existing source selection, channel assets, exact measured narration/audio/scene/revision binding and immutable manifests. Add bounded model-facing grammar and targeted regressions. Review actual fresh technical and psychology videos after the cohesive change. No publication claims from a private preview.
3. FP-040/FP-041/FP-060: distinct-topic repeatability, longer modular video, Shorts, caption accuracy, mastering, publication package and editorial approval.
4. FP-063/FP-043: controlled release, security/backup/rollback gates, separate owner activation and publication approval; inventory and remove only verified superseded images/artifacts.

## Cleanup and working agreement

Closed development gates, repeated full-video trials, speculative versions, prior prototype comparisons and duplicated qualification tasks are removed from the active queue. Existing code remains until a dependency/compatibility audit demonstrates it is unused and a verified replacement exists. No indiscriminate removal of experiments, private catalog files, local media, caches, DB or Docker volumes. Preserve historical policies, immutable exports and rollback. See [storage cleanup](docs/storage-cleanup.md).

Gemma 4 12B only for authorized local creative inference; no inference is needed for the A/B. No new dependencies, rendering engine, paid requests, asset downloads, deployment or publishing. One heavy workload at a time. Only targeted tests while debugging, one consolidated full regression at release. A valid export, passing tests or manually authored preview do not establish professional editorial quality or arbitrary-topic reliability.

Deferred: FP-039 multilingual, FP-042 advanced timeline, FP-062 provider management, FP-064 special recovery optimization, FP-055 distribution. Blender/Snow/Cycles remains retired.

## Historical records

- [Pre-motion-design editorial review and frozen short-video acceptance](https://github.com/sinariazi/framepilot/blob/b9cd35565f26c4d1fa2c78b2d42efdfa3732a813/todo.md)
- [Full frozen tracker and completed task IDs](https://github.com/sinariazi/framepilot/blob/42f8bb13c0c8ddf05d51cf8b73cd798a76026ff4/todo.md)
- [Prior December 12 tracker](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/todo.md)
