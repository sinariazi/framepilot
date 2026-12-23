# Channel editorial identity and ChatGPT authoring

## Purpose

A channel is a recurring creative identity, not merely a palette and font. The normal Studio Fast/Manual workflow remains intact. External authoring now has a separate versioned editorial specification, linked to the exact channel and every selected existing theme version/digest. The new specification is descriptive data, not an arbitrary renderer program or a hidden automatic prompt.

Migration 026 adds `creator_channel_editorial_styles` with immutable append-only rows, channel FK, version, JSONB style, canonical SHA-256, created time and a trigger requiring the next version and the current exact theme roster/edit version. No existing table or preset bytes are rewritten. The canonical storage repository validates the full strict schema, verifies identity/digest on reads, and serializes appends with channel updates. A later channel edit marks previous styles stale for external authoring. Draft and approved rows are separate immutable versions; only an explicitly reviewed current approved guide is eligible. The channel workspace exposes a single read-only Channel Style Bible view (including installation/missing/draft/stale/approved status). Editing remains the reviewed consultant/CLI workflow; no competing editor or change to automatic generation.

## New channel onboarding from a screen recording

Use `pnpm --filter @framepilot/storage channel:authoring bootstrap <new-channel-id>` before a channel exists. It returns the same three private context files as the existing-channel export, with a null channel, proposed ID, existing channel names/IDs and latest preset versions. It refuses an existing channel ID and makes no database modifications. Use the context plus the screen recording to analyze the reference's actual visible/audio style, document uncertainty, and design an original channel identity. No YouTube URL is required if the supplied recording is sufficient.

Every new channel receives `content/<channel-id>/README.md`, `channel-setup.json`, `style/reference-analysis.md`, `style/style-proposal.md`, `style/production-requirements.md`, `style/visual-authoring-standard.md` (channel-specific supplemental guidance exported with the package), `video-package.md`, and any necessary native theme request files under `themes/`. After the existing local creator API persists the channel and exact themes, export its live context and create `style/channel-style-vN.json` and the matching Markdown with real saved theme references. No fabricated digest or channel record. Each requested video receives all seven completed production files in its own slug directory. See the style consultant skill for the exact contract; no empty placeholder video or automatic generation is required to create a channel.

## Retrieve fresh context first

Works against existing schema 25 (reports migration-pending) or schema 26. No migration or database changes occur during export.

```bash
cd ~/Projects/framepilot
git pull --ff-only origin main
pnpm --filter @framepilot/storage channel:authoring export systems-of-tomorrow
```

The command exports into a private ignored tmp directory:
- context.json: channel, exact presets and brand sources, latest style and status, source SHA, active Docker identities, schema ledger, recent channel project summaries (up to 30), registered image metadata (up to 10,000), source capability vocabulary and limitations.
- artwork-inventory.json: verified existing bundled/source catalog metadata, source families and shortlist, canonical concept vocabulary, staged receipt and live preview checks when available. No source artwork bytes, credentials, database connection string or media content. Source catalog HOLD is not publication permission.
- storyboard-wire-schema.json: supplementary current source wire contract. The strict domain schemas, production policy and deployed image capabilities remain authoritative.

Return these three files to ChatGPT before any new externally authored video or style update. If data are unavailable, disclose the gap. A large inventory may be searched/filtered; do not equate its size to eligible assets.

## Create and save a channel style

Use the [style consultant skill](../.agents/skills/framepilot-channel-style-consultant/SKILL.md). Analyze supplied reference samples with observed evidence, establish an original direction, and produce `content/<channel-id>/style/channel-style-vN.json` plus an explanatory Markdown file. JSON must pass ChannelEditorialStyleV1Schema. No style has been seeded without owner/reference review. Following qualified migration 026 installation, save with exact expected previous version:

```bash
pnpm --filter @framepilot/storage channel:authoring save \
  "$PWD/content/<channel-id>/style/channel-style-vN.json" PREVIOUS_VERSION --approve
```

The --approve switch is explicit operator approval of this version only. For unapproved proposals use --draft. Export again and verify status, exact version and SHA-256. Keep historical files and rows unchanged. Style review is not publication or rights approval.

## Complete video-specific output

Under `content/<channel-id>/<video-slug>/`, deliver research.md (claim/source/date/limitations), narration.md (full script and budget), scene-direction.json (each scene's composition, continuity, roles and visual beats), artwork-selection.json (exact IDs, provenance, eligibility, missing capabilities), animation-direction.json (explicit actions and unique spoken anchors), storyboard.json (existing native-video import request), and authoring-receipt.json (context SHA, channel style version/digest, exact theme reference, source/deployed identities, file checksums and validation results). These are separate creative evidence and executable input files: only supported fields in storyboard.json are consumed by the ordinary application. Any unimplemented visual direction is a blocker, not a silently discarded instruction.

Use the existing importer and approval/media/render lifecycle. The context check and style binding are external authoring discipline; the existing automatic application does not consume the style JSON. Actual creative quality still requires visual review. Technical documentary v1 currently restricts visual diversity; see the rejected first-film redesign. No full render or new inference is implied by installing editorial metadata.

## Mandatory chat-only YouTube publishing package

Every requested video includes the [YouTube publishing skill](../.agents/skills/framepilot-youtube-publishing/SKILL.md) alongside the ordinary production handoff, including chat-assisted Fast/Manual and standalone workflows. The assistant delivers upload-ready title and alternatives, description, researched keywords, tags, hashtags, first/pinned comment, text-only publishing metadata, relevant YouTube settings and a launch/review plan. Provisional packaging must be reconciled with the actual final export, exact chapter times, rights and current platform requirements. These deliverables are chat-only: no database fields, application UI, source content files or additional production package artifacts. The owner uploads manually; no publishing or paid tools without separate approval. This is external assistant workflow, not an unattended application feature.

## User-wide skill installation

For Codex on the Mac, run from the trusted FramePilot checkout:

```bash
cd ~/Projects/framepilot
git pull --ff-only origin main
python3 -B scripts/install-global-skills.py
python3 -B scripts/install-global-skills.py --check
```

This links the four named FramePilot skills into `~/.agents/skills/` (Codex user scope). It is idempotent and refuses unrelated existing paths. The original repository directories remain the source of truth; future git pulls update the linked instructions. Keep the checkout in place; if moving it, resolve old links before reinstalling. Restart Codex if discovery does not refresh; invoke via `$framepilot-project-continuity`, `$framepilot-video-authoring`, `$framepilot-channel-style-consultant` or `$framepilot-youtube-publishing`. Duplicate repository/user entries may appear in skill selectors; these are the same source, not a second production workflow. These skills remain scoped to FramePilot tasks, even in unrelated repositories.

This is not account-wide cloud ChatGPT installation. Where personal Skills are available in ChatGPT, use Plugins → Skills → Add (upload or create with editor) and install the reviewed skill there. Eligibility and installation/sync differ by product. The repository and this installer do not change the cloud account. See [OpenAI skill documentation](https://developers.openai.com/codex/skills) and [Skills in ChatGPT](https://help.openai.com/en/articles/20001066-skills-in-chatgpt). No app changes, migration, Docker build or paid usage is required.

## Qualification / rollout

Run `bash scripts/qualify-channel-editorial-style.sh` first (source typecheck/lint, focused tests and isolated 25→26 migration with ordinary project preservation, immutable history, concurrent appends and stale roster rejection). The script writes an exact-source qualification receipt. Only after it passes, with the owner explicitly approving a maintenance window, run `python3 -B scripts/install-channel-editorial-style.py --apply --qualification <returned-qualification-directory>`. This gated installer verifies the exact receipt, local idle stack, old ledger and resources, takes a private database dump, restores and migrates a shadow using the canonical migration runner, compares every historical table and sequence, then applies the exact additive migration and restarts the same original containers. It holds on verification failures; no rebuild, inference or asset changes. Current live database remains at 25 until this succeeds. The canonical deploy gate expects ledger 26 once the source extension lands and will refuse activation until the migration is installed; do not bypass it. Existing running images do not query the new table. No image rebuild is needed merely to export context or store editorial style from the local CLI after the additive migration.
