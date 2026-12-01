# FP-030 — MVP acceptance

## Slice 1: isolated Playwright foundation

The formal M4 gate separates deterministic browser tests from real provider and
artifact acceptance. The browser suite runs the actual Next Studio UI on a
dedicated loopback port (3101) with per-test in-memory, schema-checked HTTP
fixtures. It does not invoke PostgreSQL, Ollama, Kokoro, Whisper or Remotion
rendering. No production fixture records or runtime media are needed.

The config refuses to reuse an existing server, disables database access
(explicit empty DATABASE_URL), points Ollama at a nonproduction loopback
endpoint and directs runtime data to ignored tmp/playwright-data. Browser
service workers are disabled. All API requests are intercepted; unknown API
routes/methods or external origins fail the test instead of being forwarded.
The production Docker Studio/worker may remain running. Do not start another
native Studio using the same checkout while Playwright owns the Next dev server.

### One-time dependency setup (maintainer)

The existing workspace has no Playwright package or resolved lockfile entry.
This environment cannot reach the npm registry; do not hand-edit dependency
integrity hashes. From the clean repo root, use the existing pnpm toolchain:

```bash
pnpm add -Dw -E @playwright/test
pnpm test:e2e:install
pnpm install --frozen-lockfile
pnpm format
pnpm format:check
pnpm test:e2e
```

Commit the generated root package.json and pnpm-lock.yaml together with any
formatting-only changes after verification. The exact package version is
recorded by pnpm, not assumed by the implementation. Subsequent checkouts
use the committed lockfile and `pnpm test:e2e:install` once per machine/browser
version. Chromium installation requires network access (and possibly OS
dependencies on Linux). No additional browser engines are needed for the first
local smoke baseline.

### Foundation cases

- Empty project library.
- Project-list read failure and explicit retry.
- Create/reload a landscape draft; verify submitted 1920×1080 format and no
  duplicate creation after reload.
- Create/reload a portrait draft; verify submitted 1080×1920 format and no
  duplicate creation after reload.

Use `pnpm test:e2e` for this suite; `pnpm test` remains the Vitest unit/integration
suite. Test output and failed traces/screenshots are ignored by Git and Docker.
The fixture uses public schemas rather than a parallel undocumented response
contract. These tests are **not** evidence of real AI, database persistence,
audio synchronization or successful video rendering.

### Remaining slices

1. Extend fixture workflow coverage for generation failure/retry, editing,
   regeneration review/approval, prepared media/preview and export history.
2. Fresh real local topic-to-video runs in both 1080p orientations, including
   scene edit/regeneration and failed-stage recovery. Keep the acceptance
   database/fixtures isolated when running the existing API acceptance script.
3. Verify MP4/SRT/VTT downloaded bytes, full playback and narration/caption
   synchronization, unrelated asset reuse and historical revision isolation.
4. Record actual results and remaining limitations in todo.md; close M4 only
   after the formal FP-030 criteria pass.

Maintainer installed Playwright 1.65.1 and Chromium, verified frozen-lockfile installation and formatting, and ran the four foundation tests on 2026-12-01. Three passed; error recovery failed because the global alert locator resolved the Next route announcer and the intended application alert was absent. Development-mode effect replay can consume a one-shot failure; the fixture now holds the outage until the test restores service and scopes alerts to the project library region. The revised suite, dependency/lockfile synchronization and full regression verification remain pending.
