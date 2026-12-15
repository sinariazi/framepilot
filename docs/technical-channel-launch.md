# Systems of Tomorrow — first documentary launch

Owner decision 2026-12-15: prioritize the first public technical video over further psychology development. Target: How Message Queues Actually Work, English, 900 planned seconds, landscape 1080p30. Use the existing Midnight theme and supported standard architecture artwork. Preserve frozen source/tag and production runtime.

## Private launch phases

The new host qualification harness delegates to existing modular authoring, verified Kokoro/Whisper media, measured technical choreography/execution selection, Remotion and the existing modular renderer. It is not a new production path, a native channel long-form brand binding or a deployed Studio feature. It is staged and requires local typecheck/lint and real media qualification.

Run from repository root with a single consistent run ID:

```bash
pnpm --filter @framepilot/worker exec tsx src/technical-documentary-launch.ts --author-pilot sot-queues-001
pnpm --filter @framepilot/worker exec tsx src/technical-documentary-launch.ts --render-pilot sot-queues-001
```

The saved first chapter is part of the actual full outline. Inspect script, visual concepts, real narration/captions and private MP4 before continuing. A missing outline after an interrupted request, exhausted or blocked chapter, unsupported artwork, reconciliation failure or motion failure is a HOLD; retain evidence, do not reset attempts or manually fabricate scenes. The local micro authoring engine uses many small calls and can take significant time. The existing technical motion compiler is reused, but the older documentary visual planner is not proven to produce the accepted style on fresh long-form topics.

Only after pilot acceptance:

```bash
pnpm --filter @framepilot/worker exec tsx src/technical-documentary-launch.ts --author-all sot-queues-001
```

Review full-script.json and full-storyboard.json before the explicit render phase:

```bash
pnpm --filter @framepilot/worker exec tsx src/technical-documentary-launch.ts --render-all sot-queues-001
```

All authoring and raw media records remain under ignored tmp/sot-queues-001; original exports are under data/cli/sot-queues-001-pilot or -full. Completed chapter checkpoints and unchanged measured WAV/captions are reused. The full motion plan is separately validated, not a claim of pixel-identical reuse of the pilot render. No paid inference, new model, DB mutation, production activation or upload. Verify rights, factual accuracy, continuous audiovisual review and YouTube publication requirements before the first public release.

## Opening chapter visual hold — 2026-12-15

At 1439d5e2, Worker typecheck/lint and 41 focused tests passed. The actual outline and first chapter for sot-queues-001 completed on the first chapter attempt. The original board did not contain an eligible standard-artwork diagram; the qualification stopped before media preparation or rendering. Preserve all original authoring evidence. The exact visual-only replan at 056c68a9 delegates to the existing standard-artwork storyboard planner on the retained chapter script (bounded to 120 seconds), validates unchanged scene identities, narration and planned durations, and saves separate intent and result records. It does not force an execution example unsupported by the narration or waive catalog eligibility. Execute --replan-pilot before --render-pilot. Local tests and actual output remain pending. A replan failure is a HOLD; inspect its evidence rather than resetting the intent or regenerating the outline. The full render is explicitly held until the approved technical pilot and equivalent later-chapter visual integration are connected. No production runtime changes or upload.

## Opening chapter editorial hold — 2026-12-15

The owner supplied the original outline and eight-scene chapter: six typography scenes, one comparison and one diagram (producer/user, consumer/server, queue), none artwork eligible. Five scenes substantially repeat synchronous blocking and latency; wording also overstates fire-and-forget and responsiveness. Preserve outline SHA-256 `b93623f957b8d286f453e8d7468a77e33158b7c81a2c72e1e64c47f8c9ef8748`, original script `ed271729a6dc97818e60721ef0d9802bf0f68506143036f00046f51e8aeadb1e`, storyboard `cb924246aad355b13be000fa10eef4b20bcceb23b4fb11cf8e937d3a646b1ca7`, checkpoint `c8b7442444d2e6da91397fa31b11f364826a9c6bc1d263f8ff327a614cfb3b4d`. Supersede the visual-only recommendation for this rejected chapter: run `--revise-pilot sot-queues-001`, review `pilot-revised-script.json`, then explicitly run `--replan-pilot` and review `pilot-revised-technical-storyboard.json` before `--render-pilot`. Revision uses existing bounded script generation with an explicit chapter brief and lexical overlap gate, not a manually authored script or overwritten checkpoint. Original and revised intents, authoring, visual and media receipts are separate. Revised scene durations are recalculated using calibrated planning; original master plan and total chapter target retained. Full authoring/render remains held until revised pilot acceptance and equivalent later-chapter integration. Staged source is not yet locally qualified. No new generation, rendering, deployment or publication from this review.

## V2 factual review HOLD — 2026-12-15

At 1abf4401 typecheck/lint passed, all four original evidence hashes matched, and the actual local Gemma 4:12b v2 script completed in one attempt (62.170s). Structure improved, but the e-commerce example conflates accepted work with fulfilled orders, implies independent delivery to multiple services from a single queue, and overstates responsiveness/durability. Retain the v2 script and receipt. The explicit `--correct-pilot sot-queues-001` phase at 15a89f4a uses existing script generation with a simpler report-job scenario (client, API, queue, worker), constrained factual instructions and lexical checks. It writes `pilot-editorial-v3.json` and `pilot-corrected-script.json` separately; review actual wording before `--replan-pilot` or `--render-pilot`. No manual narration substitution or guarantee of factual correctness from lexical validation. Corrected visuals, media and exports have separate paths; full documentary integration remains held. No runtime changes. Local verification and inference are pending.
