# Media provider contracts and local asset storage (FP-010)

The Node-only @framepilot/media package defines SpeechProvider, CaptionProvider and ImageProvider interfaces. Providers return typed media bytes and descriptions or timed captions, not filesystem paths or remote URLs. No speech, alignment or image engine is implemented here. Provider input/output runtime checks beyond asset storage are the responsibility of future adapters.

LocalAssetStore.create accepts an absolute trusted data directory (the smoke command uses FRAMEPILOT_DATA_DIR via runtime config). The repository allocates UUID asset IDs and derives the filename exclusively from validated MIME type. On disk:

```text
data/assets/<asset-id>/asset.json
data/assets/<asset-id>/content.wav
```

Other extensions are derived from the existing AssetSchema. The schema metadata records kind, MIME, size, SHA-256, timestamp, provenance and relevant dimensions/duration. No paths are stored in asset metadata. The store accepts a bounded 64 MiB byte snapshot (not a streaming store), checks lightweight signatures, and writes metadata plus payload in a temporary sibling directory before publishing with a same-filesystem rename. Uncommitted staging directories are not addressable by ID. Assets are immutable through this API; duplicate bytes get independent IDs. The store does not deduplicate or garbage collect yet.

Resolution validates IDs, checks directories and regular files, rejects symlinks and hard links, validates metadata and recomputes SHA-256 on every read or resolve. No URL fetch or arbitrary path resolution is exposed. The configured root itself is operator-trusted and canonicalized (including macOS /var aliases). This is a local single-user store, not a security boundary against a malicious concurrent process with write access to the same directory; a resolved path is a snapshot check, not a durable file handle. Atomic publication is not power-loss durability; no fsync, recovery journal or database transaction yet. A crash can leave a staging directory for later cleanup. Metadata duration/dimensions are producer-supplied, signature checks do not prove codec validity, and FP-012 will perform trusted decoding/probing.

## Verification

From repository root:

```bash
pnpm --filter @framepilot/media smoke
```

Expected: status verified, one new built-in 250 ms PCM WAV asset (8044 bytes) persisted, reopened by ID, hash verified, unsafe traversal/URL and missing IDs rejected. The command prints the actual resolved file path. With default storage it is under data/assets/<uuid>/content.wav. Verify independently with ffprobe using the printed path; expected pcm_s16le, 16000 Hz, one channel, duration 0.250000 seconds.

Unit tests exercise real temporary filesystem writes, invalid paths, missing assets, symlinks, hard links, tampering, metadata and signature checks. No external dependencies added. Keep assets out of Git; if overriding FRAMEPILOT_DATA_DIR ensure that directory is private and ignored where appropriate.

Status: FP-010 verified. All 147 tests and workspace checks passed after media TypeScript DOM lib correction. Real smoke stored and reopened an 8044-byte WAV and verified its hash, traversal/URL rejection and missing IDs. Independent ffprobe confirmed pcm_s16le, 16000 Hz, mono, 0.250000 s.
