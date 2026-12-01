# FP-034 — Accessibility review

Status: source review and initial remediation, 2026-12-01. Browser verification pending. Use [WCAG 2.2](https://www.w3.org/TR/WCAG22/) as the reference for scoped checks, not a conformance claim. The Studio editing interface and the exported audiovisual content have distinct accessibility requirements. Prior functional and manual playback acceptance is useful evidence but not a full accessibility audit.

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
pnpm test:e2e -- e2e/studio-accessibility.spec.ts
pnpm test:e2e
git diff --check
```

Expected three new Playwright cases (27 total), unchanged 530 Vitest. Record actual outcomes, not expected counts. Inspect focused elements manually at desktop/narrow layouts; no new video golden required solely for the Studio CSS change.

## Remaining audit

- Exercise storyboard scene selection, editing/reordering, proposals and review/approval by keyboard, including focus after deletion, save/reload, confirmation or stage changes. Check meaningful names, logical focus order and live status/error announcements.
- Exercise media generation, voice preview, caption editing, timeline/player and export history. Check scrollable regions, focus clipping/obscuration, reduced-motion behavior, keyboard player controls and link/download semantics. Test at narrow layout and zoom; inspect with VoiceOver. Record limitations, avoid asserting screen-reader compatibility without manual evidence.
- Check normal/small text, meaningful status and controls for contrast. CaptionLayer uses white on opaque #191919 (calculated 17.58:1), a dedicated subtitle band and deterministic font fitting with overflow hidden. This is a source-level contrast observation, not a readability or clipping guarantee for arbitrary captions. Verify real landscape and portrait playback, cue timing, readable length/speed, labels and non-speech information where relevant. Review source narration and transcript; captions are approximate transcription requiring creator correction.
- Document editorial review checklist, factual claims, illustrative charts and publication rights. FP-052 retains broader factual checking scope. No accessibility certification until the actual audit evidence is recorded.

The initial source observations are not a completed FP-034 accessibility gate.
