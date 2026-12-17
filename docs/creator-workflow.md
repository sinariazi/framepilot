# Creator workflow and technical preservation

The current engineering baseline is frozen in [frozen creator foundation](frozen-creator-foundation.md). The original technical direction was owner-accepted on 2026-12-14 within its tested scope. Preserve the existing stored brands `systems-of-tomorrow` (Systems of Tomorrow) and `the-human-paradox` (The Human Paradox); do not rename stored IDs or rewrite profiles.

## Canonical creator contract

A channel groups videos and references exact versions/digests of existing themes. A theme is not a channel. Migration 024 adds channel headers, ordered preset references, exact default and optional project membership. Migration 025 pins the native production theme snapshot to a project. Standalone reuse never assigns membership. Successor versions do not mutate old projects or frozen manifests.

The existing registry stores distinct record kinds: legacy BrandPreset, authoring-only ChannelProfileV1 and production NativeThemeV1. NativeThemeV1 uses the ordinary Studio theme contract; the existing shared /projects/new form is reused. Fast submits one normal automatic private export (30–90s), Manual uses existing draft/edit/media/export controls (native branded shorts 5–120s). Existing authoring-only and ordinary project creation remain compatible.

Brand presentation phase 1 attaches an exact legacy brand version's caption foreground/background/font/size and cut/fade transition to the immutable native theme; an explicit separate action copies palette. Source digest and consumed fields are revalidated on save and project creation. Silent and measured timelines apply bounded scene-local fade without changing measured timing. Existing caption renderer is reused. Unmarked themes retain original behavior; no implicit upgrade. Intro/outro, character replacement and long-form brand presentation are not included.

## Qualification

DB/API/browser qualification passed at bf05a4e3, including grouped/standalone Fast and Manual queue paths, exact version history, drift rejection and disabled mode. Real branded Fast export passed at 0ee9e5b1; visible large serif captions and 400ms fade-in verified. Manual final export and unmarked technical audiovisual parity are still open. See [frozen evidence](frozen-creator-foundation.md).

## Psychology art direction

Keep a separate explicitly versioned original illustrated essay style. The present storybook renderer is engineering-qualified, not editorially accepted: the latest six-scene video uses a single room/group composition and lacks meaningful physical staging. Preserve original audio, narration, timing and output. Next develop narration-driven environments, props, shot framing and effective motion using retained evidence; no new parallel renderer or topic-specific production patches. Never copy a reference channel's characters/artwork or use generated final artwork.

## Local Creator Studio activation

No activation of the new branded candidate is claimed. Owner inspection on 2026-12-15 confirms the earlier b929669b images now running, creator workflow enabled and database count/max 25; see [observed runtime](frozen-creator-foundation.md#observed-local-runtime--2026-12-15-1104-utc). Do not repeat initial activation. Exact activation/security evidence remains to be reconciled. Prior activation at fc00ea78 stopped on security findings before any maintenance/backup/migration/replacement. The earlier exact b929669b activation procedure and narrow reviewed local security exception are retained in [the historical procedure](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/docs/creator-workflow.md#local-creator-studio-activation) and [dependency security](dependency-security.md). The existing script is not a deployment mechanism for the newer branded candidate without new exact-image qualification. Preserve local-only exposure, trusted media, database/media backup, restored-copy migration, rollback and explicit owner approval; no automatic exception transfer or publication.

[Complete historical creator workflow](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/docs/creator-workflow.md) retains all prior exact commands, decisions and qualification/security receipts.

## Channel editorial identity (migration 026, source staged)

The existing immutable preset registry and channel/theme contracts remain unchanged. The additive `creator_channel_editorial_styles` table stores complete channel-wide versioned editorial style guides, exact theme roster references and digests, independently of historical rendering settings. Use the local authoring CLI to export context and explicitly append reviewed style versions. No implicit application to old projects or automatic model generation. A changed channel roster makes the guide stale for new ChatGPT authoring until reviewed. See [channel editorial style](channel-editorial-style.md). Production migration and qualification remain pending.
