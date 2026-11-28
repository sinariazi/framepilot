# Artifact caching and invalidation (FP-020)

Migration 005 adds project-scoped speech/caption cache records with a canonical JSON checksum and workflow source revision links. Forks create a fresh draft from an approved revision atomically, preserve provenance and never copy old job/manifest/export pointers. Edit and explicitly approve the new draft before submitting media. New timeline and render are always compiled for the exact approved revision, even if every media asset is reused.

Speech keys contain exact narration, scene ID, language, voice, speed, provider ID and fingerprint. Caption keys additionally include the verified audio ID, hash and duration, and caption provider fingerprint. Visual-only edits and theme changes (same theme ID) do not invalidate speech. Fingerprints hash actual model/voice files, adapter source, Python synthesis script, Python package versions, executable bytes and FFmpeg version; platform/architecture included. Model files are streamed sequentially per preparation job. Relevant dynamically linked libraries are not exhaustively fingerprinted; bump fingerprint version after untracked runtime changes. Existing FP-019 records have no fingerprint and are not trusted/backfilled; first prepare after upgrade warms the cache. Fixed voice and speed currently remain worker defaults. No LLM generation or final MP4 reuse: new snapshots and renders are intentional.

A hit requires checksum-valid cache JSON, exact scene/settings, a verified local WAV (metadata/hash/PCM), matching registered asset, and valid caption binding. Missing/corrupt records or audio are rebuilt under a fresh asset ID. Checkpoints and cache writes share a lease-fenced DB transaction. Historical metadata and exports are never changed. Missing historical asset bytes cannot be restored by a new asset ID; old MP4 remains intact. Garbage collection and render integrity/cancellation are separate FP-021 work.

## Verification

Run frozen install, format, lint, typecheck, test and build. Run db:verify-workflow to apply 005 in the test DB, then repeat. Use an existing approved test revision as source:

```bash
pnpm --filter @framepilot/worker workflow --test fork <approved-revision-id>
```

Start project-scoped worker in test mode. Approve the inherited unchanged storyboard (version 1), prepare-media, capture manifest and worker media.cache events (first warm-up should miss). Fork that approved revision; edit exactly one scene's narration, approve version 2, prepare-media. Compare asset IDs and caption cues: edited scene miss/miss; untouched scenes hit/hit. New manifest and export must reference only the new revision and current audio. Render and check historic export and checksum. Corrupt cache metadata in test database only, or use a dedicated disposable test asset for missing/corrupt bytes; never overwrite a historical media file. Verify rebuild and unaffected reuse. Complete regression checks and apply migration to main DB only after acceptance.

Status: pending verification.
