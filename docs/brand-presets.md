# FP-038 — Themes and reusable brand presets

## Slice 1 — Versioned contract and draft projection

The existing strict Theme v1 is embedded by value in every frozen VideoManifest. Workflow runs also persist a theme object, and the creative brief and storyboard must agree on its ID. These existing contracts remain unchanged in this slice. No migration or production runtime change.

The new BrandPreset v1 wraps a complete Theme v1, a positive revision number and bounded visual policies:

- Identity: stable theme ID and positive integer revision. Later persistence must enforce uniqueness and immutable published preset revisions.
- Colors and typography: existing hex colors and built-in sans, serif or mono fonts.
- Character: preserve existing selections, or explicitly select person or guide for compatible stick-figure scenes.
- Transitions: cut or a bounded fade of 100–1000 ms, expressed in time rather than frame rate.
- Captions: literal foreground/background colors, built-in font and compact/standard/large size choice.
- Intro/outro: optional bounded literal headline and subheadline. No arbitrary component, code, CSS, remote font or external media attachment.

The example in examples/brand-preset.json is a neutral qualification fixture, not a chosen channel brand.

The pure applyBrandPresetToDraft helper validates both inputs, rejects approved revisions, returns a detached preset snapshot, a detached legacy-compatible Theme, and a projected draft with synchronized brief/storyboard theme IDs. For an explicit character selection only compatible stick-figure character props change; scene IDs, action, pose, animation, narration, timing and other scene types are preserved. The preserve policy leaves all scene props intact. A draft without a storyboard stays without one. The helper does not save to the database or mutate the supplied inputs.

Only color/font selection and compatible character replacement are represented in this projection; caption styles, transitions and title cards are validated data only and are not applied by the renderer yet. No runtime route accepts the new preset contract. It must not be sent to the deployed FP-037 images.

## Remaining implementation gates

- Persist versioned presets with explicit creation/update lifecycle and unique identity, retaining immutable preset versions. Use transactional draft application with edit-version and workflow-state guards; never mutate frozen manifests, approvals or historical exports. Audit cache identity and media reuse.
- Integrate resolved visual settings into frozen render inputs, without changing legacy parsing, defaults or pixels. Render caption style and bounded transitions consistently in preview and export. Define intro/outro timing, duration accounting and narration policy explicitly before insertion.
- Build Studio management and selection controls, including contrast/accessibility checks and separate preview in both formats. No arbitrary CSS or asset paths.
- Verify isolated PostgreSQL integration, revision forks, immutable snapshot reproduction, cache and asset preservation, historical API/export compatibility and both orientation visual parity.
- Qualify exact new compiled images, security disposition, backup/restore and controlled deployment independently of FP-037 approval.

Slice 1 source verification pending. Production remains on the accepted FP-037 images and migration 12. Public distribution remains unauthorized.

## Slice 1 acceptance and Slice 2a — Persistent version history

Slice 1 accepted at 382d2c6: 37/37 focused, 778/778 source tests (84 files), five visual comparator tests, formatting/lint/typecheck and 9/9 evidence checksums passed; all production fingerprints unchanged. Evidence tmp/fp038-slice1-guSayXBt (maintainer transcript, not independently inspected local bytes).

Migration 013 adds one append-only brand_preset_versions table. Stable identity is theme.id; version starts at 1 and increments exactly once per append. The primary key prevents duplicates; a per-ID transaction advisory lock serializes concurrent writers and a database trigger rejects gaps. Updates, deletes and truncation are rejected by the existing snapshot guard (not protection from a privileged operator dropping/disabling schema objects). JSON identity/version constraints protect row binding; complete validation and canonical SHA-256 verification happen in the repository. No mutable head table. Reads use exact ID/version, latest for explicit selection only, or bounded descending history pages. The repository exposes no deletion. This slice does not yet bind a preset version to a workflow or approved revision; no automatic theme updates or UI/API route. No changes to existing migrations or data. The fresh/upgrade smoke will verify against disposable PostgreSQL only. Do not apply migration 13 to production or send new values to the FP-037 runtime.

## Slice 2a acceptance and Slice 2b — Transactional draft binding

Slice 2a accepted at f43e555: 53/53 focused, 782/782 source tests (85 files), five visual comparator tests, format/lint/typecheck, 7/7 source and 9/9 database evidence checksums passed. Fresh migrations 1–13 and isolated restored migration 12–13 passed, 17 historical application tables, 12 ledger entries and one sequence preserved; production unchanged. Evidence tmp/fp038-slice2a-source-xLzPiKWn and tmp/fp038-slice2a-cz2cgddk. Maintainer transcript only; local bytes not independently inspected.

Migration 014 adds a revision_brand_presets relation to immutable preset versions. The workflow service applies an explicitly selected version (never latest implicitly) only to the current reviewed storyboard draft, under workflow, project and revision locks, with exact edit-version, stage and pending job/proposal guards. The brief, storyboard, workflow theme and binding change in one transaction. Explicit compatible character selection is an application-time edit, not a permanent constraint on subsequent creator scene edits. Ordinary theme-ID or workflow theme drift is rejected by database triggers; approved bindings cannot be edited or deleted. Forks inherit the exact binding and theme; explicit incompatible theme override is rejected. No mutation of historical frozen manifests, exports, media or cache. Pre-generation draft application remains unsupported by this persistence slice; the pure helper still supports it. Branded media submission and direct lifecycle freeze are blocked until complete renderer integration, to avoid silently discarding preset settings. The service is internal; no API or UI exposure yet. No production migration or deployment. Local source and isolated integration verification pending.

Slice 2b qualification at 24719be passed formatting, 64/64 focused tests, 782/782 source tests, five comparator tests, lint and type checking. The isolated database runner stopped before fixture creation because the source-only Slice 2a evidence was incorrectly passed to a runtime manifest verifier requiring production fingerprints. This is a qualification harness defect, not database acceptance. The corrected verifier checks the exact seven source files, their hashes, the prior acceptance flags and the separately verified database manifest binding; runtime evidence verification remains unchanged. Added focused Python regression tests. Retain the failed attempt evidence; local retry remains required. No production migration or deployment.

## Slice 2b acceptance and Slice 3a — Frozen visual plan contract

Slice 2b accepted at 650bc25: 64/64 focused, 782/782 source tests (85 files), five visual comparator and five Python evidence tests, format/lint/typecheck, 8/8 source and 9/9 database evidence checksums. Fresh migrations 1–14 and isolated upgrade 12–14 passed, ten binding checks passed, 17 historical application tables, 12 ledger entries and one sequence preserved. Evidence tmp/fp038-slice2b-source-Lg2zdqzt and tmp/fp038-slice2b-1bs3oc__. Production remains on migration 12 and exact FP-037 images. Maintainer transcript, not independently inspected local bytes.

Slice 3a introduces a separate strict BrandRenderPlan v1 candidate snapshot containing the unchanged measured content manifest, the complete selected preset by value, and derived global scene ranges. Complete theme equality is required. Each selected intro/outro is a fixed two-second silent title card outside the approved content scenes; neither adds narration, captions or assets. Title cards extend total duration and the intro shifts global content starts. Scene-local audio, caption timing, pauses, asset identities and source scene metadata remain unchanged. Global content transitions are either cuts or scene-local fades from theme background; round requested milliseconds upward to whole frames, clamp to scene duration, and use cut for a one-frame scene. No crossfade, no audio fading or duration borrowing. Preset transition selection overrides the content transition in the outer plan only. Validate every derived range, card frame count, and total duration against the preset and manifest, including the existing 1800-second maximum. The preset's caption style remains literal frozen data for the next renderer slice. Character changes are already materialized in reviewed scene props; do not reapply them to approved scenes.

This wrapper is intentionally not accepted as a legacy VideoManifest. The pure compiler does not persist or publish; it is a candidate snapshot for subsequent renderer integration. Both preview and export, subtitle sidecars and global time mapping must consume the same plan before the branded media/freeze gate can be opened. Existing cache identities and frozen manifests are untouched. No new database migration, runtime deployment, rendering or inference in this slice. Local source verification pending.

## Slice 3a acceptance and Slice 3b — Branded visual composition

Slice 3a accepted at b584a4f: 90/90 focused, 793/793 source tests (86 files), five comparator and five evidence tests, formatting/lint/typecheck, 10/10 evidence checksums. Production fingerprints unchanged. Evidence tmp/fp038-slice3a-GD5qkVaw (maintainer transcript, not independently inspected local bytes).

FramePilotBrand is a separate Remotion composition using strict BrandRenderPlan input. The content projection reuses the established illustrated renderer for all visual scenes, replacing only transition settings on a detached projection. A parent sequence shifts its start by the frozen intro duration. Narration uses individual global ranges and the existing validated WAV paths; cue timestamps stay scene-local. The existing independent image and narration capability checks are mandatory. Title cards use safe bounds, static literal text, theme colors and built-in typography; no animation, audio or caption on the cards. Burned-in captions use the existing reserved band, custom literal colors and built-in font, and compact/standard/large font-size ceilings 36/48/64 px with deterministic fit-to-band. Sidecar mode suppresses caption overlays; sidecar timestamp generation is not integrated yet. Legacy compositions and routing are unchanged. Contrast validation, actual browser/Worker routing, sidecar offsets, frozen persistence and export qualification remain pending. Branded workflow media preparation/freeze remain blocked. Source and isolated still qualification pending; no migration or production deployment.
