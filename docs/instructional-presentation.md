# Instructional evidence presentation

Opt-in shared `comparison-v2.presentation: "instructional-v1"` uses the
existing conceptual diagram, pinned actor artwork v2, measured comparison
windows, preview and export. No new scene family, renderer entry point,
database schema, model, arbitrary HTML or executable code is introduced.
Old comparison scenes keep their prior presentation.

## Authoring

Use one code or statement panel per phase. Statement panels use a prominent
theme-aware instructional callout. Code panels use an inert high-contrast
monospace editor treatment with explicit highlighted rows and basic lexical
coloring for SQL, Python, JavaScript, TypeScript and pseudocode. Other language
labels display plain text; the lexer is deliberately not a parser or validator.
Code is limited to six lines, 34 printable ASCII characters per line in this
opt-in presentation. Existing code limits remain unchanged on standard
comparisons. Split longer examples into narrated steps rather than shrink the
text. Code snapshots can introduce new lines at distinct measured phase
anchors; only the current phase's code and highlights are rendered, with
consistent row slots across phases. No additional unspoken line timings or
execution are inferred. Captions remain in their reserved region.

The top actor strip provides semantic context; this is not a freeform
diagram-plus-editor composition. Integrated arbitrary overlay placement,
animated editor keystrokes, automated code validation and full-language syntax
parsing remain out of scope. Use existing guided flow and mechanism board
scenes for actual route and state animation.

## Qualification

Use `bash scripts/qualify-composed-artwork.sh --instructional --source-only`
for focused schema, rendering, phase and measured manifest tests. Use
`--instructional` without `--source-only` for both native exports.
The 45-second fixture preserves the four guided scenes and adds two
unrelated code/statement sequences (cache and queue), with distinct role
identities and Python/JavaScript snippets. It uses synthetic silent audio,
not actual narrated production. Inspect the new phases at 30, 32.5, 35,
37.5, 40 and 42.5 seconds and their measured boundary images. Confirm
colors, line legibility, no premature future lines, readable statement
boxes, and no collision with captions; check prior four scenes too.

Source and rendered qualification do not imply editorial approval or
deployment. A real narrated Studio preview and export must still pass
the normal review before routine use. Preserve previous evidence and HOLD.

## Instructional presentation Mac qualification (2026-12-20)

- Evidence: `tmp/composed-artwork-review-wnc90QcE`.
- Focused tests: 163/163 passed.
- Full regression: 2545 passed, 2 skipped.
- Workspace and E2E typecheck passed.
- Native portrait and landscape: 1350 frames each.
- Landscape SHA-256: `eed2f95973a7cd932b21c156dfbde009ed208a7d2e4f0bfa6daf17e42dcf5ce3`.
- Portrait SHA-256: `c79c83cecf69057620a9a4e11e005bc582ef4c86c9163875c8bcfbf53e1bb442`.
- Uploaded render hashes verified.
- Code, text panels, phase highlights and progressive reveal
  visually sampled and verified.
- Previous guided motion and continuity remain functional.
- All four repository-linked global skills verified.
- No inference requests or production mutations.
- Remaining limitations: artwork scale, portrait code
  typography, unused space and integrated animation.
- Engineering baseline qualified; editorial HOLD remains.
