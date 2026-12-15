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
