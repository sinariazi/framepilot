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
