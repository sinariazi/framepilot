# FramePilot — active delivery roadmap

Updated: 2026-12-13. **One active objective: turn the frozen automatic production foundation into a publishable technical motion-design workflow.** This is the sole execution queue. Preserve completed capabilities and historical evidence; do not reopen them for speculative development.

## Frozen foundation — complete under its tested scope

Application baseline: [`d1e40de6`](https://github.com/sinariazi/framepilot/commit/d1e40de6fd7d6ca5cb2bea079bea1410015e677c). Proposed permanent tag `fp060-technical-baseline` (local creation/push remains unverified). Pre-motion-design roadmap and editorial evidence: [`b9cd3556`](https://github.com/sinariazi/framepilot/blob/b9cd35565f26c4d1fa2c78b2d42efdfa3732a813/todo.md).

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

Owner's style reference: [system design explainer](https://www.youtube.com/watch?v=AhPWujejHCs), message-queue chapter at 23:42. Exact moving-frame analysis of the external reference is not yet available; do not claim a visual match based on metadata or chapters. Use the user's explicit rejection and retained outputs as evidence.

## Active gate — motion design, not generation troubleshooting

| Priority | Demonstrated issue | Existing owner and action |
| --- | --- | --- |
| P0, active | Static queue icons and packet highlights cannot convey accumulating/delayed work, processing capacity or draining. | Extend existing Remotion component vocabulary with explicit, validated internal object behavior. First proof: one continuous queue simulation on retained chapter audio. |
| P0 | Disconnected slide compositions; insufficient progressive disclosure and meaningfully changing states. | Extend existing cinematic mechanism/visual-beat components and measured choreography; preserve identities, caption anchors and semantic causality. |
| P1 | Sparse canvas, L-shaped layouts, weak focus/camera direction. | Existing layout and camera/motion helpers; use larger readable compositions and purposeful focus without clipping active routes. Preserve old contracts. |
| P1 | Unsupported recovery outcomes, missing demonstrated fallback, repetitive character composition and inaccurate captions. | Reuse existing visual/storyboard and caption preparation contracts; distinguish conditional outcomes and actual events; correct transcript alignment without invented word timing. |
| P2 | Quiet narration and limited finishing. | Existing mastering and channel presentation, no separate audio pipeline. |

### Current implementation — first controlled visual A/B

New private `QueueMechanism` consumes authored illustrative arrival/completion rates, durations and a bounded tile scale. It derives conserved backlog, preserves one persistent composition, pauses the simulated clock for scaling/bottleneck discussion, and shows accumulation/drain as internal behavior rather than icon highlights. Reuses `DiagramObjectGlyph`, `CaptionLayer`, channel palette and existing cinematic motion helper. Registered only in the existing private Remotion review entry as `FramePilotQueueMechanismReview`; no production schema, planner, renderer entry or runtime changes.

Run targeted queue mechanism regression, video typecheck/lint and [the retained chapter review](scripts/fp060-queue-motion-review.py). Source is the exact original chapter (frames 11078–12724, half-open; 1,646 frames / 54.87 s; twelve caption intervals). Actual uploaded source hashes, caption frame conversion and 1,316,800 decoded narration samples verified independently. The runner extracts that narration, encodes it once and copies the same AAC track into both the old and new visual treatments; it does not claim bit-identical AAC to the original full export. No creative LLM, TTS, ASR, full documentary re-render, Docker build, asset download or deployment. Local TS checks and the actual new render are pending. Compare the two real MP4s, not static screenshots alone. Landscape-only private proof; portrait and general automatic planning are not qualified.

**Acceptance:** visible backlog evolves from 0 to 400 to 1,200 then drains to zero under the original illustrative rates; no fabricated count/rate or implied production telemetry; 1,200 remains during the capacity discussion; same measured narration/caption clock and exact output frame count. Owner evaluates whether the treatment is a meaningful improvement toward the desired style. Do not mark the visual gate passed until actual playback is accepted.

## Next gates (sequential, not parallel projects)

1. After the A/B, correct only demonstrated visual deficiencies. Reuse/extend existing motion, camera and editorial components; no new rendering engine or topic-specific production rules. Integrate accepted behaviors into canonical automatic and detailed workflows, with explicit semantic inputs and measured timing. Qualify affected contracts and preserve historical readers; do not keep an alternate production pipeline.
2. Review one fresh independent technical and psychology reference after the cohesive visual change; landscape/portrait, factual and caption accuracy, pacing, channel identity, narration/mastering. Prior technical and psychology editorial HOLD findings are preserved in the pre-motion-design roadmap.
3. FP-040/FP-041/FP-060: publication package and distinct-topic repeatability, including longer modular video and independently edited Shorts. Record cost, time, scratch use and review effort.
4. FP-063/FP-043: controlled release, scoped security/backup/rollback checks, separate owner activation and publication approval. Inventory and remove only verified superseded images/artifacts after retained baseline and rollback dependencies are confirmed.

## Cleanup and working agreement

Closed development gates, repeated full-video trials, speculative versions, prior prototype comparisons and duplicated qualification tasks are removed from the active queue. Existing code remains until a dependency/compatibility audit demonstrates it is unused and a verified replacement exists. No indiscriminate removal of experiments, private catalog files, local media, caches, DB or Docker volumes. Preserve historical policies, immutable exports and rollback. See [storage cleanup](docs/storage-cleanup.md).

Gemma 4 12B only for authorized local creative inference; no inference is needed for the A/B. No new dependencies, rendering engine, paid requests, asset downloads, deployment or publishing. One heavy workload at a time. Only targeted tests while debugging, one consolidated full regression at release. A valid export, passing tests or manually authored preview do not establish professional editorial quality or arbitrary-topic reliability.

Deferred: FP-039 multilingual, FP-042 advanced timeline, FP-062 provider management, FP-064 special recovery optimization, FP-055 distribution. Blender/Snow/Cycles remains retired.

## Historical records

- [Pre-motion-design editorial review and frozen short-video acceptance](https://github.com/sinariazi/framepilot/blob/b9cd35565f26c4d1fa2c78b2d42efdfa3732a813/todo.md)
- [Full frozen tracker and completed task IDs](https://github.com/sinariazi/framepilot/blob/42f8bb13c0c8ddf05d51cf8b73cd798a76026ff4/todo.md)
- [Prior December 12 tracker](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/todo.md)
