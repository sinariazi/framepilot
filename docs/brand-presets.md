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

Slice 3b attempt at 38a4a9a passed 800/800 source tests (87 files), 72/72 focused, five comparator and five evidence tests, formatting/lint/typecheck. The first landscape intro still passed; the first fade still failed the exact uniform background criterion. Retained failed evidence tmp/fp038-slice3b-stills-gVtdOXKd, 10/10 checksums and unchanged production fingerprints. Diagnostic decoded RGB: 2,071,840 of 2,073,600 pixels matched #101820, with 1,760 pixels #0F181F (maximum channel delta one; two edge columns x=177 and x=1742 across rows 0–879). This is consistent with a scaled-layer compositing seam, not title-card carryover. The branded composition now covers its visual surface with an unscaled opaque theme background only at global first frames of fades, below audio and caption overlays; underlying image loading is preserved. Added endpoint tests including subsequent scenes, cuts and cards. Exact uniform-background criterion unchanged; full still and legacy visual qualification must be rerun before acceptance. No migration or deployment.

## Slice 3b acceptance and Slice 3c1 — Branded subtitles and private video export

Slice 3b accepted at 1c23c34: 801/801 source tests (87 files), formatting/lint/typecheck, five comparator and five evidence tests, 12/12 branded stills, both fade starts exact (2,073,600 pixels each), 18/18 legacy visual comparisons with zero mean difference. Source, still and original failure manifests have 13, 32 and 10 verified entries respectively. Evidence tmp/fp038-slice3b-source-RdZ0kD1y and tmp/fp038-slice3b-stills-yhIofloa; original failure retained. Uploaded landscape and portrait stills visually inspected: no obvious clipping or overlap, caption overlay visible only in active burned-in cases, blank fade endpoints intentional. These are engineering fixtures, not final channel art. Production unchanged. Maintainer transcript, not independently inspected original PNG bytes.

Slice 3c1 serializes SRT/VTT from the validated brand plan and its global scene starts. Round each absolute scene start once to milliseconds (same convention as legacy exports); preserve measured cue offsets and text, escape VTT ampersands, reject unsupported narration or unsafe text, and never add title-card or pause cues. The adapter is private qualification only. The video gate will exercise both orientations and modes with a two-scene, ten-second fixture, synthetic PCM narration and the previously qualified retained illustration, without generating new assets or writing production. Actual Worker/Studio routing, durable publication, cache/retry semantics and contrast validation remain separate gates; the branded media/freeze block remains in force. Local source and actual MP4 qualification pending.

## Slice 3c1 acceptance and Slice 3c2a — Immutable branded plan storage

Slice 3c1 accepted at f4dc213: 73/73 focused, 808/808 full tests (88 files), five comparator and five evidence tests, four ten-second MP4s, 1200 decoded frames, four SRT and four VTT files, 11/11 source and 37/37 export checksums. Production unchanged. Evidence tmp/fp038-slice3c1-source-BatFqfBC and tmp/fp038-slice3c1-export-eZrfRE3Y (maintainer transcript). Independently inspected both uploaded burned-in MP4s: SHA-256 exactly matches qualified portrait and landscape exports, H.264/AAC, 300 frames each at 30 fps. Sampled visuals and all downscaled decoded frames confirm correct title/scene boundaries and caption palette intervals 75–119 and 165–209; decoded audio interiors silent or synthetic tone as expected. Illustration movement visible. No obvious clipping or overlap. Audio container duration 10.005 s due to encoding, within existing tolerance. Fixture palette and landscape illustration scale are not final editorial defaults. Real narration and sample-exact audio boundary acceptance remain pending.

Migration 015 adds a separate frozen_brand_plans table, storing the strict plan and canonical SHA-256 alongside its exact approved revision and immutable preset version. Database guards enforce approved storyboard, complete preset and registered asset metadata equality, and prohibit updates, deletes and truncation. Repository validates derived timing, exact reviewed content and canonical integrity, supports concurrent idempotent same-ID freeze and rejects conflicting content. The legacy frozen_manifests insertion path is explicitly blocked for bound revisions, preventing accidental unbranded rendering; existing historical rows are untouched. This is snapshot storage only, not a render job or exported publication. Asset byte/receipt verification, render capability validation, job routing and retry/publication integration remain separate gates. The storage layer has no video package dependency. The existing branded media preparation block remains. No production migration or deployment. Local isolated fresh and restored migration qualification pending.

Slice 3c2a attempt at 77ddbbd: 70/70 focused and 814/814 full source tests (89 files), five comparator and five evidence tests, formatting/lint/typecheck passed. Fresh isolated database smoke exited 1 before acceptance; exact failing assertion was suppressed by the original error handler. Retained failed evidence tmp/fp038-slice3c2a-urknopd0 (four checksum entries), no cleanup errors or retained infrastructure, production fingerprints unchanged. The diagnostic-only correction records bounded stage, error code and numeric test-source location, without logging raw SQL, error messages, assertion values or credentials. Migration 015, repository behavior and acceptance assertions remain unchanged. Root cause and database acceptance pending local retry.

Slice 3c2a diagnostic retry at a0e7e08: all 814 source tests, 70 focused tests, five comparator and five evidence tests, formatting/lint/typecheck passed again. Fresh database smoke failed at line 217 on the pre-migration-015 single-table TRUNCATE expectation (stage approve, ERR_ASSERTION). Migration 015 introduces a foreign key from frozen_brand_plans to revision_brand_presets. PostgreSQL's single-table TRUNCATE dependency check is expected to reject with SQLSTATE 0A000 before the immutability trigger can execute; the old assertion required 23514. Updated qualification now requires 0A000 for single-table truncation and 23514 with the exact immutable-snapshot error for an explicit two-table truncation, both before and after snapshot insertion, with exact binding and snapshot readback. The observed assertion did not expose the underlying SQLSTATE, so the new checks must confirm the diagnosis locally. No migration or repository changes, and no acceptance protection removed. Retain tmp/fp038-slice3c2a-ijksmgu8 (five checksums); production unchanged and no retained fixture infrastructure. Database acceptance pending.

## Slice 3c2a acceptance and Slice 3c2b1 — Supervised brand-aware render attempts

Slice 3c2a accepted at a6532e9: 814/814 source tests (89 files), 70/70 focused tests, five comparator and five evidence tests, formatting/lint/typecheck, all 21 fresh database assertions, fresh migrations 1–15 and restored upgrade 12–15, 17 historical application tables, 12 ledger entries and one sequence preserved. Both FK and combined-truncation guards confirmed. Source/database evidence tmp/fp038-slice3c2a-source-7Fyv6O3x and tmp/fp038-slice3c2a-27fy2m6w (11/11 and 9/9 checksums), two failed attempts retained. Production unchanged; maintainer transcript rather than independent local evidence inspection.

Slice 3c2b1 introduces an explicit brand-aware unpublished Worker attempt adapter. It validates the complete frozen plan digest and narrated capabilities, stages exact verified local WAV metadata/PCM and receipt-bound PNG assets, runs only the dedicated brand composition via the existing watchdog, generates globally timed sidecars, and verifies all eight artifacts including complete plan, exact props, approval binding, SRT/VTT, full branded duration and full A/V decoding. The existing legacy artifact verifier shares only its bounded media verification implementation and retains its prior return contract. Brand metadata uses brandPlanSha256 rather than pretending to be legacy export metadata. Attempt creation is exclusive; errors remove only the newly owned attempt directory. The trusted caller must choose a fresh private path and load the snapshot from approved storage; this adapter alone does not establish revision approval or register a queue lease. Durable job kinds, attempt registration/reconciliation, DB publication, preview/API routing and production migration remain disabled pending qualification. Local source and supervised private export checks pending.

## Slice 3c2b1 acceptance and Slice 3c2b2a — Durable branded queue and publication contracts

Slice 3c2b1 accepted at 780eaaf: 100/100 focused, 818/818 full tests (90 files), five comparator and five evidence tests, formatting/lint/typecheck, two supervised ten-second MP4s, 600 decoded frames, 16 verified artifacts and seven negative checks. Source evidence tmp/fp038-slice3c2b1-source-AGDlsQsS (10 checksums), render evidence tmp/fp038-slice3c2b1-render-Xm1h0WyD (28 checksums; manifest SHA-256 8ab20748a8a8430110a7dc5d5423fafe67ee7c698455d5797357764a5d69b02d). Maintainer transcript confirms unchanged production and no inference/publication. No fresh visual upload required for reused fixtures.

Slice 3c2b2a adds distinct render-brand jobs with exact plan identity/digest and caption mode, an active-per-revision uniqueness guard, separate brand_render_attempts and brand_exports registries, and a deferred transaction guard requiring an export for completed branded jobs. Legacy workflow stages, export tables and cleanup remain separate. This prevents old cleanup from deleting brand output. The registry validates exact snapshot, attempt lease and bounded metadata; actual verified files must be supplied by a trusted Worker callback. The new job kind is not exposed through Studio, and production handlers do not yet claim it. Qualification uses synthetic metadata to test DB semantics, not actual file publication. Worker wiring and actual isolated publication are the next gate. Production migration 16 not authorized.

Branded publication takes an attempt-row lock inside the queue completion transaction before insertion, fencing concurrent retirement. Qualification additionally exercises lease expiry and reclamation, stale owner rejection, and the cleanup disposition of four registered attempts (one published, three unpublished). No production files or real media are created by this storage smoke.

## Slice 3c2b2a acceptance and Slice 3c2b2b — Actual Worker publication

Slice 3c2b2a accepted at 4b08255: 93/93 focused, 818/818 full tests (90 files), five comparator and five evidence tests, 34 fresh DB acceptance checks, fresh 1–16 and restored 12–16 migrations, 17 historical application tables, 12 ledger entries and one sequence preserved. Source evidence tmp/fp038-slice3c2b2a-source-s3wuXDsy (11 entries), DB evidence tmp/fp038-slice3c2b2a-bxa0vqw8 (9 entries), DB manifest SHA-256 8d60c3a379313c634bddb281fc92df22d458ea39ba83e8a88908e100d2785708. Production unchanged per maintainer transcript.

Slice 3c2b2b wires a dedicated render-brand handler into the Worker entrypoint. It loads the immutable snapshot, registers a lease-specific attempt, renders into an exclusive pending directory under brand-exports, rehashes the eight artifacts inside the completion transaction, records the export with the attempt row locked, and atomically renames the pending directory. Failed or ambiguous completion is reconciled from the database, never by blindly deleting a target. Cleanup validates managed directory chains and preserves published targets. The old export paths and handlers are unchanged. Studio submission, branded media generation, API delivery and contrast/editorial gates remain separate. This does not claim power-loss durability, compiled image qualification or production deployment. Local actual Worker publication qualification pending.

## Slice 3c2b2b acceptance and Slice 3d1 — Branded narration preparation

Slice 3c2b2b accepted at 2cda9ac: 823/823 source tests (91 files), 65/65 focused tests, five comparator and five evidence tests, three actual render attempts, two successful MP4 publications, 600 frames and 16 artifacts; tampered publication rejected, retry, reconnect and cleanup passed. Source evidence tmp/fp038-slice3c2b2b-source-3ta3pnZb (11 checksums), publication evidence tmp/fp038-slice3c2b2b-bvwg3fxo (31 checksums; manifest SHA-256 3f696296c96cbf31f318075fa81c610c13a293b76ddb42fcba94af35c517a6bc). Historical data and production unchanged according to maintainer transcript.

Slice 3d1 adds explicit prepare-brand-media jobs with immutable preset identity and narration settings, shared validated narration/caption checkpoints, and an append-only brand_media_results link to the frozen plan committed in the same queue completion transaction. Legacy media submission/freeze stays prohibited for bound revisions. This stage targets the existing procedural narrated media pipeline; illustrated attachment and caption editing on branded prepared plans, Studio controls, real inference and compiled deployment are separate gates. Synthetic checkpoint qualification pending. Migration 017 is not authorized on production.

## Slice 3d1 acceptance and Slice 3d2 — Real branded media qualification

Slice 3d1 accepted at 17da35e: 828/828 source tests (92 files), 159/159 focused, five comparator and five evidence tests, 18 database acceptance checks, two synthetic checkpoints, 158 content frames plus 120 title-card frames, fresh migrations 1–17 and restored upgrade 12–17 with all 17 historical application tables, 12 ledger entries and one sequence preserved. Source evidence tmp/fp038-slice3d1-source-bt0h9zwX (11 checksums), database evidence tmp/fp038-slice3d1-ek35k8nq (9 checksums; manifest SHA-256 38533dd60f32163446f551b464c8609084ee6c5b5e2b037b194518dbb8e1e6ec). Production unchanged per maintainer transcript.

Slice 3d2 qualifies the actual source Worker media handler and branded publication handler using two independently approved two-scene procedural storyboards in a disposable database and private asset store. Landscape uses Sarah/1 and burned-in captions; portrait uses Heart/1.15 and sidecar captions. A neutral documentary preset and distinct caption palette are engineering fixtures, not channel branding. Actual Kokoro and Whisper execution is intended; no LLM storyboard generation, native illustration inference, production migration or deployment. Local execution, speech intelligibility and visual review pending. This does not qualify compiled containers, long-form throughput or public distribution.

### Slice 3d2 technical and visual review — 2026-12-05

Technically qualified at e9264b0af35f0dcc3f413d07855067de798edb40: 828/828 source tests (92 files), 177/177 focused, five comparator and five evidence tests, format/lint/typecheck, four new real Kokoro PCM assets and four Whisper caption records (all cache misses), two actual published MP4s (313 + 297 decoded frames), 16 verified export artifacts, fresh migrations 1–17 and restored upgrade 12–17, 17 historical application tables, 12 ledger entries and one sequence preserved. Source evidence `tmp/fp038-slice3d2-source-IgSTXzJd` (11 checksums); real-media evidence `tmp/fp038-slice3d2-tpio5mgi` (35 checksums, manifest SHA-256 `6cfdfe34411b33a3b67d0f64dd34b88f6b78dabe5805c037b617fb64c600d81b`). Production unchanged per maintainer transcript; no LLM/illustration inference or production migration/deployment.

Independent review of the uploaded files verified exact SHA-256 matches:

- Landscape burned-in: `d65880246c34eefcac8aa750536eb9752ad873dad68f4390da005798fd913d15` (774106 bytes, 1920x1080, 313 frames at 30 fps, video 10.433333 s).
- Portrait sidecar: `304d37f0b86e7c6d6eb8fd2d041ccb1808c39b61e8bfafe4e8eaf098d4164cb7` (727460 bytes, 1080x1920, 297 frames at 30 fps, video 9.9 s).
- Portrait SRT: `66fb455859a97f6d80e717ef028dc87fcedf03a1959700f28b2d4bab1e0de23c` (155 bytes; cues 2.000–5.820 s and 6.300–7.870 s).

Both videos decoded independently. Sampled frames across intro, fade, caption, pause, character scene and outro show no obvious clipping or overlap. Quarter-resolution RGB checks over all 610 frames detect the distinctive caption background only at landscape frames 60–187 and 200–247 (inclusive), absent throughout portrait. Independent decoded mono 24 kHz audio checks confirmed zero peak in both interior title-card windows and nonzero narration RMS (landscape 0.070131/0.076119; portrait 0.056550/0.055839). Peak magnitudes 0.651258 and 0.504558, respectively; no decoded full-scale clipping detected. Visual and technical acceptance passed. Direct subjective listening was not possible in the assistant environment; maintainer confirmation of intelligibility, pronunciation, pacing and synchronization is still required before full Slice 3d2 closure. The portrait caption starts its second sentence with a lowercase letter, a minor editorial issue, not a timing failure. Neutral engineering fixtures are not final channel branding or long-form editorial acceptance.

For subsequent qualification runs requiring file uploads, create a private upload folder outside the sealed evidence tree, copy only required artifacts under descriptive unique names, verify their bytes against registered hashes, print exact filenames and open the folder in Finder using `open`. Do not modify the original evidence. On failed qualification, request only terminal diagnostics unless a specific file is needed.

### Slice 3d2 closure and Slice 4a — Studio preset API

Maintainer confirmed the audio is acceptable on 2026-12-05 after reviewing both published fixtures. Slice 3d2 is fully accepted within the short procedural fixture scope. No regeneration is required. Subjective long-form editorial quality remains outside this gate.

Slice 4a exposes bounded local preset listing, creation, append-only version history, exact-version lookup and draft binding through the existing same-origin JSON API. Version selection is explicit; stale mutations return 409, absent resources 404, malformed requests 400. No delete, overwrite, arbitrary CSS, remote fonts or upload surface is introduced. Existing migration 17 and Worker handlers remain unchanged. This is the API foundation only: visual controls, branded preparation/render submission and export delivery are later slices. Local qualification pending.

### Slice 4a acceptance and Slice 4b — Studio preset controls

Slice 4a accepted at 6e283e3: 831/831 source tests (92 files), 97/97 focused, five comparator and five evidence tests, nine database API checks, fresh 1–17 and restored upgrade 12–17, 17 historical application tables and 12 ledger entries preserved. Source evidence `tmp/fp038-slice4a-source-RGR0BX1M` (11 checksums), database evidence `tmp/fp038-slice4a-5vr6k0x9` (9 checksums; manifest SHA-256 `d3cff6d8f86cf57497cd8aaaddfc5f945f37b388760937dfad244fe494379d0a`). Production unchanged per maintainer transcript.

Slice 4b adds a preset library and full literal-field editor, paginated exact-version selection, draft binding with optimistic version fencing, saved storyboard refresh and approved binding readback. The legacy media panel is withheld for bound revisions and while binding identity is unavailable. The style sample is not a render or contrast certification. Branded job submission and delivery are still separate gates. Browser qualification pending.

### Slice 4b acceptance and Slice 4c1 — Branded production API

Slice 4b accepted at 1f4c053: 831/831 source tests (92 files), 55/55 focused, five comparator and five evidence tests, 45/45 Chromium fixture tests, format/lint/typecheck and 30 evidence checksums passed. Evidence `tmp/fp038-slice4b-7vvt6exx`. Production unchanged. Visual review of the two supplied WebP screenshot derivatives confirms the intended controls and saved historical binding; original PNG hashes were verified locally, not against the converted uploads. Minor UX follow-ups: make historical-version editing restrictions clearer and verify the sidebar position in a normal viewport (full-page screenshot may displace a sticky sidebar).

Slice 4c1 adds explicit approved-revision branded media submission with expected preset digest, frozen plan readback, exact-plan render submission with caption mode, current render status and scoped job detail/events/cancellation. The legacy job submission contract stays separate. Only prepared workflow plans are exposed; unrelated directly frozen qualification plans cannot be submitted through this API. Concurrent render submission is fenced by the existing database unique index. No new migrations. Actual Worker rendering and export-file delivery are not exercised by this slice; synthetic checkpoint API qualification pending.

### Slice 4c1 acceptance and Slice 4c2 — Verified branded export delivery

Slice 4c1 accepted at `6a2d9da4b1f9883695cdb495e37eee271a4da07b`: 833/833 source tests (92 files), 45/45 focused, five visual comparator and five evidence tests, 26 database acceptance assertions, 16 evidence checksums, fresh migrations 1–17 and restored upgrade 12–17, all 17 historical application tables, 12 ledger entries and one sequence preserved. Evidence `tmp/fp038-slice4c1-80_spcoa`. Production unchanged; no inference or rendering. Synthetic publication metadata was intentionally used.

Slice 4c2 adds GET brand-exports/:id and GET brand-exports/:id/files/:filename for completed, workflow-prepared branded exports only. The existing bounded, hash-verified streamer uses a fixed branded namespace, with no caller-controlled filesystem paths, preserving legacy delivery. Both full and range delivery are subject to recorded file identity, size, SHA-256, media signature, and safe directory checks. Metadata is explicitly branded, rather than misrepresenting the plan as a legacy manifest. Local qualification uses disposable database records and deterministic byte fixtures, not a new actual render. Browser playback and production UI remain later gates; no new migrations.

### Slice 4c2 acceptance and Slice 4d1 — Branded production workspace

Slice 4c2 accepted at `6de3663f6dd88c999b943d3fb109a42d64ac5858`: 834/834 source tests (92 files), 58/58 focused, five comparator and five evidence tests, 36 true database checks, 26 evidence checksums, all eight full and range artifact responses, historical upgrade and unchanged production. Evidence `tmp/fp038-slice4c2-bdznog1_`. Deterministic transport fixtures only; no actual decode, inference or deployment.

Slice 4d1 connects the existing approved-revision workspace to branded media preparation, read-only measured plan review, exact-plan render submission, progress/cancellation and scoped published video and subtitle links. The current published output is shown for the selected revision; historical branded export browsing, live composition preview, editable branded media and actual browser decoding remain separate work. Browser fixtures qualify UI routing only, not rendering or playback. No new migrations.

### Slice 4d1 acceptance and Slice 4d2 — Real browser playback

Slice 4d1 accepted at `f5397ca46e13c501b54f2c33f4ad780acadab286`: 834/834 source (92 files), 58/58 focused, 45/45 Chromium fixture tests, five comparator and five evidence tests, 32 evidence checksums. Evidence `tmp/fp038-slice4d1-ztkr8t4i`. Production unchanged. Visual review of uploaded WebP derivatives passed within fixture scope; original PNG hashes were verified locally. Follow-up UX issues: narrow native progress bar, legacy render history showing an empty list after a branded export, sidebar displacement in a full-page screenshot. Synthetic video player blank by design.

Slice 4d2 uses copies of both accepted real-media exports from Slice 3d2 (610 frames, 16 files) and the existing branded production UI. Fixture-backed project/revision/export metadata is combined with the actual branded file verifier/range responder through an isolated same-origin loopback HTTP transport. Metadata requests remain intercepted; artifact playback and native downloads use genuine HTTP responses. Browser decode, playback progress, seek, sidecar cues, range bytes and all six MP4/SRT/VTT downloads are acceptance gates. This is not a real database-to-Next HTTP end-to-end or compiled deployment test. No new generation, rendering or migrations.

### Slice 4d2 acceptance — Real branded browser playback

Slice 4d2 accepted at `0a540b0c6df815aa7a05cedf2922036db538b7c8` on 2026-12-05. All eight technical gates passed: formatting, TypeScript, 58/58 focused tests, 834/834 source tests (92 files), lint, five visual comparator tests, five evidence tests and 47/47 Chromium browser tests.

The isolated same-origin artifact HTTP transport and scoped Next.js HMR WebSocket forwarding resolved the native download and Studio initialization blockers without changes to production application code.

Both retained real MP4s decoded without browser errors: landscape 1920x1080, 10.453 seconds; portrait 1080x1920, 9.920 seconds. Playback progress, seeking, explicit byte ranges, portrait active subtitle cues, reload persistence and six native MP4/SRT/VTT downloads passed. Downloaded bytes matched the registered SHA-256 fingerprints.

Official sealed evidence: `tmp/fp038-slice4d2-8epj4kif`. Manifest SHA-256: `f5335409e07a8ebc82c64003753ff3b1d8acc21ab5548ba0befc102f82d56941`.

Supplementary visual evidence: `tmp/fp038-slice4d2-du7w7qmq`. Both instrumented browser tests passed and all six downloads were independently rehashed. The exact qualified source was restored afterward.

Functional visual acceptance passed after review of four uploaded WebP screenshot derivatives covering both video elements and production panels. Original PNG hashes were verified locally, not against the converted uploads. Separate review receipt: `tmp/fp038-slice4d2-review-1f7l6pdg`.

Non-blocking UX follow-ups:

- Constrain portrait video and native subtitle presentation to the intended portrait viewport.
- Prevent sticky production stage navigation from obscuring published output during scrolling.
- Review caption safe areas against native playback controls.
- Evaluate burned-in caption contrast without the control overlay before changing preset colors.
- Improve completed progress indicator width.

This gate qualifies actual retained-media decoding and verified artifact delivery through genuine HTTP with fixture-backed metadata. It does not certify a live database-to-Next browser workflow, compiled deployment, live branded composition preview or commercial long-form documentary quality.

Production remained unchanged. No additional generation, rendering, migration or deployment was performed. The original sealed technical outcome remains immutable; human visual acceptance is recorded separately.

### Slice 4e1 — Live branded composition preview

The Studio Preview stage reuses BrandComposition and the frozen branded plan directly through Remotion Player. The preview retains the original global timeline, title-card offsets, content transitions, narration asset URLs and selected caption delivery mode.

The Player is opened explicitly, remains paused on reopening, and is disposed when leaving the Preview stage or when prepared production identity becomes unavailable. Playhead restoration is scoped to the current immutable plan identity and the mounted workspace; it is not persisted across browser reloads.

The caption mode is shared with the pending export selection, or locked to the submitted render mode when applicable. Sidecar mode deliberately excludes burned-in caption graphics. The browser does not submit a media or render job merely to preview a plan.

Targeted qualification exercises landscape and portrait fixture playback, silent PCM media delivery, global frame seeking, caption visibility, mode changes, close/reopen, stage navigation and read-only behavior. Actual retained speech, visual parity, full regression qualification and compiled deployment remain separate gates.

No migrations, new inference, renderer replacement or production deployment.

### Slice 4e1 acceptance — Live branded preview

Accepted at `919ec224cbdc654a4d66867bf55dde0d4547ed75` on 2026-12-05.

All eight technical gates passed: formatting, TypeScript, 76/76 focused tests, 834/834 unit tests (92 files), lint, five visual comparator tests, five evidence tests and 49/49 Chromium browser tests.

Both live preview orientations passed the frozen global frame clock, intro/outro navigation, caption visibility, caption mode changes, playback and pause, frame stepping, playhead restoration and Preview-to-Export caption selection. The preview submitted no unintended render jobs.

The previously accepted published real-media playback regression also passed. All six native MP4/SRT/VTT downloads were independently rehashed.

Official sealed evidence: `tmp/fp038-slice4d2-git3vkm6`. Manifest SHA-256: `af6c822a12d686b5a03846a5ed31b906b6e039476e2c8a332cb23e6cf909f179`.

Functional visual acceptance passed after reviewing four uploaded screenshot derivatives. The original PNG fingerprints were verified locally. Separate review receipt: `tmp/fp038-slice4e1-review-iuiywt9u`.

Sticky production stage navigation overlaps the preview in three screenshots. This remains a UX follow-up and must not be hidden or confused with clean composition-to-render visual parity.

The live preview browser fixtures use silent PCM WAV files. Original retained narration delivery, audible speech synchronization and unobstructed visual parity remain Slice 4e2 acceptance requirements.

Production identities and data remained unchanged. No additional inference, media rendering, migration or deployment was performed. Compiled deployment qualification remains pending.

### Slice 4e2 acceptance — Real narration and visual parity

Accepted at `0184b8b3dbae67637fbe2272a1c2532af0eb6bfd` on 2026-12-05.

All twelve technical qualification gates passed. The full regression comprises 834/834 unit tests (92 files), 76/76 focused tests, 51/51 Chromium tests, five visual comparator tests and five evidence tests. Successful earlier formatting, TypeScript and unit regression evidence was recovered after a test-log parsing failure against identical source.

All four original, plan-bound narration WAV files were verified through the existing asset storage and response implementation, decoded as non-silent audio in Chromium and observed during actual preview playback. Browser metadata and narration transport remained fixture-backed and intercepted.

Sampled narration timing deviation averaged 18.77 ms, with a maximum of 27.10 ms against the configured 300 ms tolerance. These observations do not constitute continuous frame-level synchronization measurements.

Eight sampled preview frames matched the corresponding retained MP4 frames within the existing global and local visual comparator thresholds. Both landscape 1920x1080 and portrait 1080x1920 captures used native dimensions without image resizing. Workspace navigation overlays were temporarily excluded for the controlled composition comparison; the production navigation overlap remains unresolved.

All six native MP4/SRT/VTT downloads passed independent SHA-256 verification through the previously qualified real HTTP artifact transport.

The maintainer subsequently listened to both original exported videos and their complete live Studio previews. Both orientations passed subjective speech clarity, continuity, pacing and perceived synchronization acceptance. Both headed browser sessions completed, all expected narration assets were delivered and no unintended production jobs were recorded.

Official technical evidence: `tmp/fp038-slice4e2-htfa7gfa`. Manifest SHA-256: `7a896e256011c728264303ae376bbd7d0a4bbdb803d95e7901c926a9dd9eac76`.

Separate manual listening evidence: `tmp/fp038-slice4e2-ssqcwzbn`. Listening receipt SHA-256: `b25469a0e55bea1d3201b138648ddebdfe7e353eef9eeaa7e99ebe1ee526febc`.

The previous interrupted manual review remains preserved at `tmp/fp038-slice4e2-g3k2p5ib`. The successful review omitted unrelated screenshot assertions and used explicit Terminal confirmation instead of the Playwright Inspector.

Remaining integration and UX follow-ups:

- Investigate four Local API operation failed messages recorded during the extended landscape listening session. Their cause remains unverified; they did not prevent successful narration delivery or listening acceptance.
- Correct sticky production navigation overlap and portrait caption presentation.
- Preserve the existing caption safe-area, contrast and progress indicator follow-ups.
- Qualify the integrated compiled Studio, Worker, database and verified asset delivery workflow separately.

Production fingerprints and health remained unchanged. No additional inference, MP4 rendering, migration or deployment occurred. The technical outcome and listening receipt remain separate immutable evidence records.

Slice 4e2 is accepted within its defined scope. FP-038 remains open for final integration and compiled deployment qualification.

### Slice 4f1a acceptance — Workspace presentation

Accepted at `0bb550455c11cc08310d3e577182a5be4d7d642b` on 2026-12-05.

All nineteen qualification gates passed, including 834/834 unit tests across 92 files, 51/51 Chromium tests, five visual comparator tests and five evidence integrity tests.

Preview and Export stage navigation is no longer sticky. The four targeted visual review screenshots demonstrated unobstructed live compositions, correctly proportioned published landscape and portrait video elements, and portrait sidecar subtitles constrained to the actual video area. Branded job progress indicators passed the full-width browser assertion.

The retained landscape and portrait videos displayed at 896x504 and 283.5x504 CSS pixels respectively in a 720-pixel-high browser viewport. The source MP4 files and underlying composition renderer were unchanged.

All eight newly sampled native-resolution preview frames have SHA-256 fingerprints identical to the accepted Slice 4e2 captures. Their corresponding render references and previously measured visual comparator results were preserved. All six native MP4/SRT/VTT downloads were independently rehashed successfully.

Four original narration assets were decoded and sampled during preview playback. Average sampled audio timing deviation was 14.33 ms, with a maximum of 21.50 ms. All four samples were within one frame at 30 fps. Continuous frame-level synchronization remains uncertified.

Both extended diagnostic sessions completed playback and approximately 30 seconds of idle observation each. All 120 sampled states retained the open and visible Preview workspace. Thirty successful idle polls and 140 successful HTTP responses were recorded. No diagnostic HTTP 5xx, server API errors, JavaScript runtime errors or unintended production jobs were observed.

The earlier diagnostic's synthetic HTTP 503 was explained by incomplete fixture coverage for published export files. The corrected diagnostic uses verified retained media responses with intercepted API metadata. It is not a compiled database-backed integration test. The unexpected historical transition to Export and four earlier local API error messages were not reproduced; their root causes remain unverified.

Ten aborted browser requests were recorded during initialization and media loading. The corresponding resources were subsequently delivered successfully.

Official full regression evidence: `tmp/fp038-slice4f1a-ma6tuqup`.

Manifest SHA-256: `a6733eca0e90b4d5e3e059ec467cb744697e2a39d038e8802d1efc88b8421299`.

Targeted qualification and visual review: `tmp/fp038-slice4f1a-e8lx50e2`.

Successful extended diagnostic: `tmp/fp038-slice4f1a-rc9em6wg`.

Previous interrupted diagnostic evidence: `tmp/fp038-slice4f1a-b7kzvej2`.

Remaining follow-ups:

- Slice 4f1b: provide unobstructed published caption review without altering exported files.
- Slice 4f2: qualify the compiled Studio, Worker, isolated database and real asset delivery workflow.
- Retain the historical API and stage-transition observations for investigation if reproduced.
- Review Remotion licensing eligibility before commercial deployment.

Production identities, data and health remained unchanged. No additional inference, MP4 rendering, production migration or deployment occurred.

Slice 4f1a is accepted within its defined scope. FP-038 remains open.

### Slice 4f1b acceptance — Unobstructed published caption review

Accepted at `1698d5e5b66810324f6190e1557192a593621255` on 2026-12-05.

All twenty-five qualification gates passed, including 834/834 unit tests across 92 files, 51/51 Chromium tests, five visual comparator tests and five evidence integrity tests.

Published branded exports now default to a dedicated caption-review player with external play/pause, position, volume and mute controls. Sidecar exports additionally expose an accessible caption toggle. Optional native browser controls remain available.

Both retained real MP4 cases passed playing and paused control-mode switching without replacing the video element. Current position, mute and volume were preserved. Seeking through the position slider and keyboard interaction passed. The portrait case verified sidecar caption activation, deactivation and active cues.

Both review control groups were separated from the video picture by 12 CSS pixels. Landscape and portrait aspect ratios remained unchanged. Mobile containment passed at a 390x844 Chromium viewport.

Six uploaded screenshot derivatives received assistant visual acceptance. The corresponding retained PNG fingerprints are recorded in the visual review receipt. Uploaded derivatives were not treated as byte-identical PNG originals.

The previous native control obstruction is corrected in the default caption-review mode. Optional native controls may still obscure burned-in captions.

All six native MP4/SRT/VTT downloads were independently rehashed. All eight sampled native-resolution live preview captures have fingerprints identical to the accepted Slice 4f1a captures. No composition renderer or exported artifact changes were required.

Four original narration assets passed identity, decoding and playback sampling verification. Average sampled timing deviation was 22.09 ms, with a maximum of 51.02 ms against the existing 300 ms tolerance. Continuous synchronization remains uncertified.

The initial implementation encountered a React Hooks immutability lint error, corrected by isolating the browser-owned TextTrack mutation in a dedicated helper. A subsequent Playwright browser-context assertion failure was corrected by explicitly serializing the expected playback position. Both interrupted qualification records remain preserved.

Official full regression evidence: `tmp/fp038-slice4f1b-61e3yqyl`.

Manifest SHA-256: `83b0db14c58358d3416d7c4b00c8d01602fe87d338547a8357c7931e8832c934`.

Targeted qualification and screenshot evidence: `tmp/fp038-slice4f1b-b564p0fe`.

Visual acceptance receipt SHA-256: `bd8ee83a18f7a6c869c73261271b4f498a5c9f0a36b0de64e0e1db71214206c7`.

Remaining follow-ups:

- Slice 4f2: qualify the compiled Studio, Worker, isolated database and real asset delivery workflow without relying on intercepted API metadata.
- Defer minor mobile burned-in caption readability, portrait sidecar bottom spacing and selected-state styling refinements.
- Retain the historical API error and unexpected stage-transition observations; their root causes remain unverified.
- Cross-browser compatibility remains uncertified beyond the tested Chromium configuration.
- Review Remotion licensing eligibility before commercial deployment.

Production identities, data and health remained unchanged. No additional inference, MP4 rendering, production migration or deployment occurred.

Slice 4f1b is accepted within its defined scope. FP-038 remains open for final compiled integration qualification.

### Final compiled FP-038 acceptance — 2026-12-05

Technically qualified at `c38bb0b7953d6888f0295e98c9f2c3c598f082e6`.

All 51 combined compiled-infrastructure, workflow and security collection gates passed: 13/13 in Slice 4f2a, 24/24 in Slice 4f2b and 14/14 in Slice 4f2c.

The source qualification retains 834/834 unit tests across 92 files, 51/51 Chromium tests, five visual comparator tests and five evidence integrity tests.

The exact candidate images passed fresh migrations 001–017 and an isolated upgrade from migration 12 to 17. All seventeen historical application tables, twelve migration ledger entries and one sequence were preserved.

Actual compiled Studio and Worker integration passed with two deterministic approved storyboard fixtures, exact historical brand preset binding, two real speech/caption preparation jobs and two real render jobs. All four production jobs completed on their first attempts.

Four actual narration assets, two immutable measured plans, two published H.264/AAC MP4s, sixteen artifacts, 610 decoded frames, six native browser downloads and durable service restart persistence were verified. No intercepted API metadata was used for the compiled browser qualification.

Six screenshot derivatives and eight sampled video frames were visually accepted. Both uploaded MP4 fingerprints matched and both complete video/audio streams were independently decoded.

Maximum sampled audio synchronization deviation was 59.98 ms against the 300 ms tolerance. Subjective listening of these compiled exports, continuous synchronization, exact cross-platform pixel parity and commercial editorial quality remain uncertified.

Evidence:

- Compiled infrastructure: `tmp/fp038-slice4f2a-foyf8u00`.
- Actual compiled workflow: `tmp/fp038-slice4f2b-sg99vfeo`.
- Security collection: `tmp/fp038-slice4f2c-recovery-y7hpl1ay`.
- Final security manifest SHA-256: `0d4d4c11c70a98fef2a26a303947636c862f71db373162c7fd3af813b9b1c5e3`.
- Exact candidate identities and unresolved findings: [dependency security](dependency-security.md).

Both images have zero reported critical vulnerabilities and zero reported fixable critical/high findings in the filtered SARIF reports. Six residual high CVEs per image and two failed scanner policies per image remain documented.

FP-038 is implemented and technically accepted for its verified feature scope. This is not maintainer acceptance of residual runtime risks, production deployment authorization, public distribution clearance or commercial licensing approval.

Production remains on the previously approved FP-037 deployment, with migration 12 unchanged. FP-038 migrations 13–17 have been verified only in isolated databases.

Before any FP-038 production deployment, obtain explicit maintainer approval for the exact image identities and residual risks, refresh applicable security findings, qualify a current backup and restore, preserve historical exports, establish rollback readiness and execute post-deployment regression.

Continue FP-056 source development and isolated qualification without changing the existing production deployment. FP-039 remains deferred. FP-055 remains mandatory before public packaged distribution.

Minor presentation refinements, historical API/stage observations and broader browser compatibility remain follow-ups.
