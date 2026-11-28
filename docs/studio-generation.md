# Creative generation UI (FP-024)

The saved creative brief is immutable; project creation captures topic, audience, tone, English language variant, theme, target duration, landscape/portrait and instructions. Minimal Ink stays the default; Midnight and Warm Paper are additional visual presets, not verified render quality claims. The project detail page adds generation through existing POST /api/v1/revisions/ID/jobs with kind generate-storyboard. Readback uses GET /api/v1/revisions/ID; current job state is polled every 1.5 seconds during active work, retries read errors at four seconds, and stops when terminal or unmounted. Progress and attempts are worker-reported. Cancel uses the durable job endpoint and respects pending cancellation. Mutations re-read the current revision first and uncertain failures block further actions until persisted state is reconciled. Navigation does not cancel jobs. No new API or migrations.

A generated storyboard is displayed read-only with title, scene order, narration, visual description, estimate and model/prompt provenance. Charts are marked as requiring editorial review; estimated duration is not measured speech. Editing/approval is FP-025. A worker must be started separately; health does not establish worker liveness. Current language capability is English, not arbitrary multilingual output.

## Local acceptance

Run workspace checks and API regression. Start the production Studio in one terminal. With the worker stopped, open the existing Studio shell smoke project 50bedb9e-194b-4821-a850-5fd43e762d31. Click Generate storyboard, confirm queued, reload and confirm job persists; click Cancel generation and confirm terminal cancellation. Click Retry generation; then start the actual application worker in another terminal:

```bash
pnpm --filter @framepilot/worker start
```

This worker processes application DB workflow jobs, not test DB jobs. Ensure no unintended queued application jobs/other worker. Confirm queued → running → completed, actual progress and storyboard cards, model/provenance, refresh persistence. No manual JSON or CLI generation. Stop worker when idle. Record screenshot/terminal output, cancellation and retry evidence, and any errors. Existing project data is retained. Real generation and active cancellation/retry subsequently verified.

## Acceptance — 2026-11-28

At a479fd6, 247 tests in 27 files, formatting, lint, typecheck, build and real handler regression passed. In the application database, Studio shell smoke project 50bedb9e-194b-4821-a850-5fd43e762d31 revision 7a302ec0-137a-4bc9-9552-d0bdccb2edd5 version 2 completed job 4fd1abd6-f55f-4997-9151-be3ab278ec4d, attempt 1, 100%. Browser displayed AI Boosts Daily Productivity, qwen3:4b, three typography scenes; persisted board CLI readback confirmed 10.7/10/9.3 s estimates and narration. On test_1 project 27884c57-2984-47fb-b3cc-cf4a35642d7a, active generation 09ba9e89-d33b-41ae-8eb9-617273281ed4 was cancelled at attempt 1/progress 5, separate retry dcaf4e7b-3d23-4781-b9e9-60ec635acd95 completed attempt 1/progress 100. Browser screenshots and SQL confirmed this. Queued-refresh in browser was not independently confirmed; queued cancellation is covered by existing API acceptance. Dashboard displayed eight available runtime checks ready. No new migrations. FP-024 complete. Additional themes remain render-unverified and generated visual diversity is FP-048.
