# Original contextual artwork v1

The previous qualified clips used primarily Tabler outlines and Fluent objects. Sampled frames of the 75-second portrait and landscape editorial polish fixture show sparse actor illustrations, repetitive composition and text-heavy evidence. The clips decoded with 2250 frames each; exact SHA-256:

- Landscape: `c0dc7f92522908cbec6da75b58b6a3e3cd8880d39ad752ce320ae35580f91954`
- Portrait: `64e9d5c2312c24f53cdf885252dc57838deeeb5a8ac25384d41be62ade79e9c0`

This additive original illustrated family addresses lack of recognizable technical context; it does not by itself solve narrative shot variety or guarantee reference quality. Fifteen original vector illustrations use one palette and a common square art envelope: client at a workstation, browser, online storefront, application rack, API gateway, database, cache memory, cache record, message broker, worker, breaker controller, cloud endpoints, terminal, document and payload package. Original assets fall under the repository MIT license. They are static identity illustrations, not measured state or executable code.

## Shared contract

- `packages/schemas/src/contextual-artwork-v1.json` pins exact SHA-256, roles, family and provenance; source bytes live in `packages/video/src/contextual-artwork-v1.json`. `ActorArtworkSchema` and semantic validation accept exact role-matched entries only on v2 compositions; no mixed family within a scene. Historical v1 sequence catalog and all 28 earlier pinned identities are unchanged.
- `BundledArtwork` resolves bytes locally; no generation, external URLs, new dependencies or video-specific renderer. Existing actor-size, framing, and measured motion rules apply unchanged.
- Studio exposes role-compatible artwork in the already-selected family. A new family must be explicitly authored for all actors together in a valid draft. A one-actor switch to an incompatible family is not offered.
- Channel authoring inventory verifies exact original source bytes independently from the historical inventory; `authoredSelection` exposes verified candidates per role and fresh schema. Provenance is not editorial approval.
- The queue illustration does not declare occupancy; the controller does not declare open/closed state. Live state, routes, tokens and occupancy remain in the canonical measured contract. Select by actual meaning; no automatic replacement of existing authored work.

## Qualification

```bash
python3 -B scripts/verify-contextual-artwork.py
bash scripts/qualify-composed-artwork.sh --contextual-artwork --source-only
FP_ARTWORK_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  caffeinate -i bash scripts/qualify-composed-artwork.sh --contextual-artwork
```

The opt-in fixture binds the original illustrations explicitly to the existing ten-scene adaptive composition fixture. It runs historical regressions too, including legacy artwork sequence, source inventory and role selection. Both orientations exercise the same canonical authored and measured manifest path. The source gate does not produce native video. Review measured event frames, visual scale in real playback, contrast on both themes, label and caption clearance, and distinct subject/actor silhouettes. Real narrated Studio acceptance still requires full playback, audio and editorial review. Preserve HOLD and earlier evidence.

## Mac engineering qualification — 2026-12-21

- Full workspace and E2E typecheck passed.
- 228/228 regression tests passed across 15 files.
- 28 historical and 15 original artwork identities verified.
- Both native orientations: 10 scenes, 2250 frames, 75 seconds.
- Portrait and landscape stream decoding passed.
- Landscape SHA-256: ac2c0290469adbfcca37f3b8bf8a0efbfdea6b91e079d1b7c84d2daa5dacb5cd
- Portrait SHA-256: 4bd27381f504c8b837a033e055578c9fbbcac3dc815c4d916e2339fd8f9e07a7
- Evidence: tmp/composed-artwork-review-ByVfjABz
- Uploaded hashes independently matched and both streams decoded.
- Sampled visual review confirms clearer actor identity and improved
  route clearance at the previously problematic portrait checkpoint.
- Artwork scale, unused space and cinematic storytelling remain gaps.
- Silent engineering fixture; actual narrated editorial acceptance pending.
- Zero inference requests or production mutations.
