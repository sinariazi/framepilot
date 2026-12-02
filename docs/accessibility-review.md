# FP-034 — Accessibility review

Status: initial shell checks verified 2026-12-02; storyboard keyboard remediation pending browser verification. Use [WCAG 2.2](https://www.w3.org/TR/WCAG22/) as the reference for scoped checks, not a conformance claim. The Studio editing interface and the exported audiovisual content have distinct accessibility requirements. Prior functional and manual playback acceptance is useful evidence but not a full accessibility audit.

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
- No changes to scene semantics, approval policy, database, dependencies or rendered content. Expected 530 Vitest and 30 Playwright; actual verification pending. Use pnpm exec playwright test e2e/studio-editor-accessibility.spec.ts for focused tests.

## Remaining audit

- Verify Slice 2b and manually inspect keyboard order, focus clipping and screen-reader status announcements. Extend audit to proposal acceptance/rejection, async conflicts and cancelled approval; the scoped browser cases do not prove every editor path.
- Exercise media generation, voice preview, caption editing, timeline/player and export history. Check scrollable regions, focus clipping/obscuration, reduced-motion behavior, keyboard player controls and link/download semantics. Test at narrow layout and zoom; inspect with VoiceOver. Record limitations, avoid asserting screen-reader compatibility without manual evidence.
- Check normal/small text, meaningful status and controls for contrast. CaptionLayer uses white on opaque #191919 (calculated 17.58:1), a dedicated subtitle band and deterministic font fitting with overflow hidden. This is a source-level contrast observation, not a readability or clipping guarantee for arbitrary captions. Verify real landscape and portrait playback, cue timing, readable length/speed, labels and non-speech information where relevant. Review source narration and transcript; captions are approximate transcription requiring creator correction.
- Document editorial review checklist, factual claims, illustrative charts and publication rights. FP-052 retains broader factual checking scope. No accessibility certification until the actual audit evidence is recorded.

The initial source observations are not a completed FP-034 accessibility gate.
