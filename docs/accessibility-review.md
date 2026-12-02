# FP-034 — Accessibility review

Status: scoped automated and maintainer-reported manual accessibility checks passed on 2026-12-02. Not a WCAG conformance certification. Use [WCAG 2.2](https://www.w3.org/TR/WCAG22/) as the reference for scoped checks, not a conformance claim. The Studio editing interface and the exported audiovisual content have distinct accessibility requirements. Prior functional and manual playback acceptance is useful evidence but not a full accessibility audit.

## Slice 2a — Shell, keyboard entry and control boundaries

Source review at b04e5b5: Studio has html lang=en, labelled primary navigation, aria-current on active navigation, decorative SVGs hidden from assistive technology, a skip link to the focusable main landmark, visible global focus styling and labelled native form controls. A reduced-motion media query disables CSS transitions; it does not establish that all animated preview content respects reduced motion. Existing editor tests cover semantic role/label lookup and approval controls but do not by themselves prove keyboard accessibility.

The shared .field text input/textarea/select boundary was #41495d on #12151f, with surrounding panel #181b26: 2.03:1 against input interior and 1.91:1 against panel. The fields rely on their boundary for recognition. Increase this border to #737e96, measured 4.47:1 against field interior, 4.21:1 against panel, 3.79:1 against raised surface #202432. This is a scoped change to controls, not all decorative separators. [WCAG 2.2 SC 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast) requires sufficient contrast for meaningful component/state cues; use 3:1 for the tested boundaries and 4.5:1 for ordinary text. No theme, video renderer or data changes.

Added e2e/studio-accessibility.spec.ts using the existing isolated API fixture: desktop and narrow viewport skip-link focus, actual Tab/Enter activation and continued main-content focus, keyboard-only creation field order and submission, computed opaque sRGB boundary, text and focus contrast. The test asserts a single fixture mutation, not real provider or database integration. Existing Playwright setup starts an isolated dev server on port 3101, with live database/provider disabled and unexpected network requests failing the test. No dependency changes.

Run from repository root:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright test e2e/studio-accessibility.spec.ts
pnpm test:e2e
git diff --check
```

Maintainer verified at 67785e3 on 2026-12-02: format, lint, typecheck, build and diff checks passed; 530/530 Vitest across 56 files (4.19s). Both browser commands ran all 27 tests and passed (2.0m and 1.9m); the three new tests passed twice. Use pnpm exec playwright test with a file argument for future focused runs; the earlier pnpm script invocation with an extra -- did not filter the suite. Remotion license notification remains intentionally unsuppressed. Manual inspection and screen-reader testing are still pending. No new video golden required solely for the Studio CSS change.

## Slice 2b — Storyboard operation focus and keyboard review

Source review at 67785e3: scene list already uses native pressed-state buttons, native labelled fields and explicit confirmation dialogs. Production stage navigation already focuses its destination stage button and approved revisions advance to Media. Structural scene operations could leave focus on a now-disabled action button (including reordering to a boundary), and visual-review advisory navigation selected a scene but only scrolled to the editor heading. Saved status was conditionally mounted.

- Name the scene list and keep stable scene IDs as DOM data; after adding, duplicating, reordering or deleting, focus the selected scene button after React commits the updated selection. Scroll the focused scene into view within its scrollable list. A cancelled deletion does not change selection or request new focus. Advisory jumps focus the referenced scene button. Do not construct selectors from scene IDs.
- Keep a status region mounted, announce structural changes and preserve existing save/error messages. After a focused save/reload operation completes, recover focus if the initiating button is disabled or focus fell to the document body; do not steal focus from another control. Use the resulting status/error or the still-available initiating button. Existing async proposal and confirmation focus behavior is not comprehensively audited by this change.
- Add three isolated browser cases in e2e/studio-editor-accessibility.spec.ts: scene operations with keyboard activation and focus at 1280 and 390 widths, plus keyboard editing, stage switching, saving, explicit approval and focus on Media. Fixture creation uses the existing setup helper and targeted focus before Enter; not an end-to-end Tab-only proof for every editor control. Assert no unintended saved mutation during structural operations and explicit immutable approval.
- No changes to scene semantics, approval policy, database, dependencies or rendered content. Maintainer verified at e85d95e on 2026-12-02: format/lint/typecheck/build/diff checks passed, 530/530 Vitest across 56 files (4.20s), focused 3/3 Chromium (10.9s) and complete 30/30 Playwright (2.1m). Use pnpm exec playwright test e2e/studio-editor-accessibility.spec.ts for focused tests.

## Slice 2c — Caption editor focus, measured preview and export keyboard checks

Source review at e85d95e: media audio and export video have labelled native controls; the preview has explicit playback buttons, a native range input, labelled scene selection and keyboard-operable timeline buttons. It does not autoplay. The caption editor replaces the opening button with a form, structural cue changes can remove or disable a focused button, and successful saves replace the prepared-media subtree. These transitions need explicit focus handling. Frame-only slider values omit meaningful playback time and scene context.

- On opening subtitles, focus the first cue textarea (or the fieldset when empty). After split, add or delete, focus the new or remaining cue textarea, identified by stable cue ID; after discard, focus the restored edit button. Preserve existing cue validation and protected-edit navigation guards. On save failure, recover focus to the error when the initiating control had focus and focus was lost.
- On successful caption POST, pass the returned manifest ID to Media. Announce success only after the refreshed, matching frozen manifest is actually loaded. If focus was lost from the initiating save control, recover it to the persistent status region without stealing focus from another element. Keep manifest identity checks, snapshot replacement, existing refresh and retry behavior unchanged. If refresh fails, no success announcement is shown; the existing error/reconciliation path remains authoritative.
- Expose preview slider elapsed/total time, frame and scene position as aria-valuetext. Do not mark the per-frame playback time as a live region. No change to Remotion playback or render logic, scene animations, caption visual appearance, data contracts or dependencies.
- Add three isolated Chromium tests for keyboard media submission and caption operations at 390px, portrait preview seek and disclosure with keyboard, explicit render confirmation and export-link tab order. Assert no saved mutation on discard, one caption edit with unchanged approved revision/audio/original snapshot, and one explicit render request. The fixture uses silent WAVs and does not serve a real MP4: these tests do not establish native attachment download, audiovisual readability or actual speech playback.
- Initial maintainer verification at c3899a5 on 2026-12-02: format/lint/typecheck/build/diff passed; 530/530 Vitest across 56 files (4.16s). Focused Chromium 2/3 (34.2s): caption and export checks passed, preview restored frame 255 but lost disclosure-button focus after reopening. Full browser suite not run.
- Root cause identified in the pinned Remotion v4.0.547 source: Player.tsx defaults spaceKeyToPlayOrPause to true; [PlayerControls.tsx](https://github.com/remotion-dev/remotion/blob/v4.0.547/packages/player/src/PlayerControls.tsx) focuses its internal play button in an effect depending on playing and that option, including on mount. Set spaceKeyToPlayOrPause=false to disable this automatic focus transfer. Keep built-in controls and Studio native Play/Pause buttons; Space and Enter activate a focused native button rather than relying on Remotion's automatic play-button focus. No timeout or repeated forced focus, no license acknowledgement change.
- Preserved the failed disclosure focus assertion and extended the same case to check stage-button focus on initial mount and Space-based Studio Play/Pause with actual frame advancement and retained focus. Maintainer verified the correction at 2778e95 and pushed formatting commit bf062cb on 2026-12-02: format/lint/typecheck/diff passed, focused 3/3 Chromium (18.7s), 530/530 Vitest in 56 files twice (4.14s and 4.16s), production builds passed twice, and 33/33 Playwright twice (2.3m each). Initial disclosure failure is resolved in the tested environment. Remotion notice retained. The clean working tree has seven pre-existing stashes; do not apply or delete them during this review.

## Slice 2d — Manual accessibility and real caption review

Use the verified native source at bf062cb or its documentation-only successor, existing local PostgreSQL, and a previously accepted test project. Do not rebuild containers, submit new jobs, alter production revisions, or regenerate existing exports solely for this review. A native Studio session on port 3102 may use the isolated framepilot_test database and the existing media store; run no additional worker. Production Studio on port 3000 remains separate and can serve read-only copies of the verified production exports. Keep both bound to loopback. If any prerequisite is unavailable, record NOT RUN rather than switching to production for editing. No new test database or migration is required if the earlier acceptance fixtures remain present.

From the repository root, after the documentation format/diff gate, start the native Studio using its previously verified production build. Resolve the test database URL using the existing config and isolation helper and assert current_database before starting. Do not echo the connection string.

```bash
(
  set -e
  export FRAMEPILOT_ALLOW_REMOTE_OLLAMA=0
  export FRAMEPILOT_ALLOW_COMPOSE_TEST_DB=0
  export FRAMEPILOT_CONTAINER_STUDIO=0
  DATABASE_URL=$(pnpm --filter @framepilot/studio exec node --import tsx --input-type=module -e '
    import { loadRuntimeConfig } from "@framepilot/runtime";
    import { createPool, testDatabaseUrl } from "@framepilot/storage";
    const config = loadRuntimeConfig();
    if (!config.databaseUrl) throw Error("Database configuration missing");
    const url = testDatabaseUrl(config.databaseUrl);
    const pool = createPool(url);
    try {
      const result = await pool.query("SELECT current_database() AS name");
      if (result.rows[0]?.name !== "framepilot_test")
        throw Error("Wrong database");
    } finally {
      await pool.end();
    }
    process.stdout.write(url);
  ')
  export DATABASE_URL
  pnpm --filter @framepilot/studio exec next start --hostname 127.0.0.1 --port 3102
)
```

In another terminal, confirm the prior fresh test project is readable and the known production portrait project is absent from the native test session (HTTP 200 and 404 respectively), before opening the test Studio. Do not continue if these identities differ.

```bash
(
  set -e
  base=http://127.0.0.1:3102
  test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$base/api/v1/projects/61a07ec6-3635-450b-9dd5-6d3651a0f448")" = 200
  test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$base/api/v1/projects/fdb52784-030c-4a07-845a-000913c7e1ba")" = 404
  echo "Isolated Studio identity checks passed."
  open "$base/projects/61a07ec6-3635-450b-9dd5-6d3651a0f448"
)
```

Use the completed short test project for Media/Preview/Export inspection, the New project form without submitting for field labels and keyboard order, and any existing test draft for unsaved editor inspection if available. Discard local edits; do not submit new jobs or save new snapshots during this read-only review. Do not expose credentials or private project contents in logs. Stop only the native manual-review Studio with Ctrl+C afterward.

### Verified real output copies

Use the already verified FP-030 baseline landscape export b0dd3aa6-d39f-4459-89cc-19cec6588713 (906 frames, 30.2s, 1920x1080) and portrait export 73a3d33e-e21c-4863-b84a-55ad9c3107c3 (328 frames, 10.933333s, 1080x1920). Their original fingerprints and earlier complete decode/manual playback evidence are in [MVP acceptance](mvp-acceptance.md). Retrieve copies via existing production Studio with GET only; compare all six fingerprints before playback. No live project mutation.

```bash
(
  set -e
  umask 077
  mkdir -p tmp/accessibility
  review_dir=$(mktemp -d tmp/accessibility/fp034-XXXXXXXX)
  base=http://127.0.0.1:3000/api/v1/exports
  for orientation in landscape portrait; do
    case "$orientation" in
      landscape) id=b0dd3aa6-d39f-4459-89cc-19cec6588713 ;;
      portrait) id=73a3d33e-e21c-4863-b84a-55ad9c3107c3 ;;
    esac
    mkdir "$review_dir/$orientation"
    for name in video.mp4 captions.srt captions.vtt; do
      curl --fail --silent --show-error --max-time 30 \
        "$base/$id/files/$name" \
        --output "$review_dir/$orientation/$name"
    done
  done
  cd "$review_dir"
  shasum -a 256 -c <<'CHECKSUMS'
3ad25af232f46676c53301e148e0a3e3534695b1502054d7a86c33cd46cc987d  landscape/video.mp4
1426dc2fb1db27b88688c6da80d1b4fecd21c65b53572a41ba5d0a94531db262  landscape/captions.srt
27e19102d6c3f11402f7a9fca78e458bfcaa75cdc059d89958a19cbdcdc68fde  landscape/captions.vtt
6a823cae880967be6393ec243692fdd301a2115d7ede900bec0027cb03ee0e36  portrait/video.mp4
61843621e8334436eb50d8dafe6f1e832994b4d385ef6a1319bcb8b619e3f7c0  portrait/captions.srt
de038d9dfba1eb5b076982193943a6861b1909ecb5536ce0f5e91347dc2045e0  portrait/captions.vtt
CHECKSUMS
  echo "Verified private review copies: $PWD"
  open .
)
```

### Manual review record

Use PASS, FAIL, or NOT RUN per item and a short observation for failures and untested paths. Record browser/OS, zoom, tested project/export IDs and screen-reader status. Do not infer accessibility from the earlier technical decode or automated tests.

| ID  | Manual check                                                                                                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Tab/Shift+Tab/Enter/Space: bypass navigation, visible focus, meaningful labels, no trap, logical new-project form order without submission.                                                                                              |
| A2  | At 200% browser zoom and narrow viewport: essential labels and controls remain reachable; focused controls are not obscured by sticky stages or clipped scroll regions. Distinguish intentional timeline scrolling from page overflow.   |
| A3  | VoiceOver: headings, landmarks, labels, selected/current states and preview slider time/frame/scene announced meaningfully. Check live status/error announcements where safely observable; mark unavailable mutation-only paths NOT RUN. |
| A4  | Real prepared test project: keyboard select scene, inspect narration and subtitle table, operate native audio controls, move between Media and Preview without unintended audio overlap.                                                 |
| A5  | Preview: keyboard play/pause, seek, scene/timeline navigation and close/reopen; focus visible, position restored and no autoplay.                                                                                                        |
| A6  | macOS Reduce Motion enabled: check UI transitions, no unexpected autoplay; deliberate video animations still follow the approved composition. Restore the original OS preference afterward.                                              |
| A7  | Export: native video controls, labelled MP4/SRT/VTT links and historical export navigation; keyboard access, no unintended render submission.                                                                                            |
| C1  | Landscape: complete playback, readable high-contrast subtitles at normal and smaller viewing size, no clipping or covering essential visuals.                                                                                            |
| C2  | Portrait: same checks, including safe margins at phone-sized viewing.                                                                                                                                                                    |
| C3  | Both: subtitle wording matches narration, sufficient reading time, natural cue changes and no misleading omissions or synchronization problems.                                                                                          |
| C4  | Both: sidecars match the rendered subtitle content/timing and cue ordering; identify missing non-speech cues or visual-only information that needs description if present.                                                               |

Prior automatic caption alignment remains approximate. These representative samples do not certify every video, arbitrary custom themes, caption reading speeds, flashing content, audio description, or full WCAG 2.2 conformance. Manual proposal acceptance/rejection, async conflicts, voice sample generation and any not safely exercisable controls remain documented limitations unless independently checked. Retain all private copies under ignored tmp/; no raw output or personal data in Git.

### Observed manual acceptance — 2026-12-02

At documentation commit bf839e4, the maintainer explicitly submitted PASS for all eleven items: A1 keyboard navigation, A2 zoom and layout, A3 VoiceOver, A4 media inspection, A5 preview playback, A6 reduced motion, A7 export controls, C1 landscape captions, C2 portrait captions, C3 caption synchronization and C4 caption sidecars. No additional observations were supplied. This is human-reported acceptance of the stated checks, not independent instrumentation. The supplied results do not identify the exact browser/OS versions, test project or downloaded export identities, checksum command output, individual screen-reader announcements or whether any mutation-only subpaths were exercised. Earlier FP-030 byte verification remains separate. Do not infer new fingerprint evidence or comprehensive assistive technology coverage.

The scoped accessibility acceptance is satisfied by the 530 passing Vitest cases, 33 passing Chromium cases and eleven reported manual checks. No change to render output was required for the keyboard remediation.

## Residual limitations

- Broader assistive-technology/browser compatibility, detailed proposal acceptance/rejection and asynchronous error announcements, voice sample generation, long timeline focus/scroll and arbitrary zoom/layout combinations remain outside independently established coverage.
- CaptionLayer uses white on opaque #191919 (calculated 17.58:1). Reviewed samples do not certify every caption length, reading speed, theme, flashing-content threshold or audio description requirement.
- Automatic alignment is approximate; review text, timing and meaningful non-speech cues for each publication. See [editorial review](editorial-review.md).
- No full WCAG 2.2 AA conformance claim, automated factual verification or packaged distribution clearance follows from this result.

Slice 2d is complete within the documented local creator scope. FP-034 review acceptance is complete on 2026-12-02; the maintainer adopted the editorial checklist and confirmed repository asset rights. Public packaged distribution is planned but blocked by FP-055. The review does not certify accessibility of future installers or other platform builds.
