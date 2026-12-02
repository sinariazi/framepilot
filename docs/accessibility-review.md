# FP-034 — Accessibility review

Status: shell and storyboard keyboard checks verified 2026-12-02; media keyboard remediation pending browser verification. Use [WCAG 2.2](https://www.w3.org/TR/WCAG22/) as the reference for scoped checks, not a conformance claim. The Studio editing interface and the exported audiovisual content have distinct accessibility requirements. Prior functional and manual playback acceptance is useful evidence but not a full accessibility audit.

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
- Preserve the failed disclosure focus assertion and extend the same case to check stage-button focus on initial mount and Space-based Studio Play/Pause with actual frame advancement and retained focus. Expected 530 Vitest, 33 Playwright. Focused command: pnpm exec playwright test e2e/studio-media-accessibility.spec.ts. Correction requires local verification.

## Remaining audit

- Manually inspect keyboard order, focus clipping and screen-reader status announcements. Extend audit to proposal acceptance/rejection, async conflicts and cancelled approval; the scoped browser cases do not prove every editor path.
- Verify Slice 2c. Inspect voice preview, native playback controls, player boundary actions, long timeline focus/scroll, export history, zoom, focus clipping/obscuration and reduced-motion behavior. Test with VoiceOver. Record limitations; avoid asserting screen-reader compatibility without manual evidence.
- Check normal/small text, meaningful status and controls for contrast. CaptionLayer uses white on opaque #191919 (calculated 17.58:1), a dedicated subtitle band and deterministic font fitting with overflow hidden. This is a source-level contrast observation, not a readability or clipping guarantee for arbitrary captions. Verify real landscape and portrait playback, cue timing, readable length/speed, labels and non-speech information where relevant. Review source narration and transcript; captions are approximate transcription requiring creator correction.
- Document editorial review checklist, factual claims, illustrative charts and publication rights. FP-052 retains broader factual checking scope. No accessibility certification until the actual audit evidence is recorded.

The initial source observations are not a completed FP-034 accessibility gate.
