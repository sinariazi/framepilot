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
