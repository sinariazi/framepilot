# Foreground composition v1 — shared production correction

## Evidence and scope

Actual Cache Stampede successor: SHA-256 `a47692f8b5cd25815868e2b9ff976481683c881d44c2fcc4717b5cd0a9309aba`, 59.433 s, 1080 × 1920, H.264 / AAC, 30 fps. Full decode passed. Sampled visual review 2026-12-21 (audio present, not audibly reviewed): at 0–10 s and 50–59 s foreground subjects remained small in enclosing flow cards; at 10–29 s adaptive connected actors were more prominent; at 29–39 s the simple count comparison taught the contrast but lacked richer narrative; at 39–50 s the two-line code was readable but separated by large unused gaps. The original storefront and cache illustrations, stable code and grouped captions appeared in the actual export. This is a material improvement, not owner editorial acceptance or proof of long-form quality.

Root cause: `AuthoredRoutedFlowVisual` fits an obstacle-aware graph into the protected viewport, then caps artwork to a fraction of each actor card and allocates its lower part to inventory; changing the asset cannot change this layout. Integrated presentation independently allocated fixed actor sizes and centered a short code block in the remaining evidence region. The explicit storyboard, measured phase windows, original artwork bindings and frozen scene are not the cause of those observed geometry limits.

## Canonical boundary audit

| Boundary            | Source / evidence checked                                                                                                                                                | Required invariant and remaining verification                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Style and channel   | Channel authoring CLI, metadata source and exported style v3, verified 43 eligible identities, current skill contracts                                                   | Exact style/asset digests, no silently updated theme, no stale runtime; fresh export after clean commit                                                   |
| Story and artwork   | Seven-file Cache Stampede successor, actual visual frames                                                                                                                | Contextual subject is an actual actor, real causal action, coherent payoff; comparison remains authored illustrative 3 vs 1, not benchmark                |
| Import and edit     | Scene/Storyboard/CreateNativeVideoRequest schemas; Studio scene properties / local API, revision fork/edit                                                               | Opt-in survives strict parse and persisted draft; never overwrite approved revision, no duplicate project                                                 |
| Narration / caption | Existing production worker media/caption reconciliation and timeline compilation                                                                                         | Listen to Kokoro, verify Whisper/manual cue text, phase boundaries and subtitle-safe viewport; no new timing algorithm                                    |
| Motion / continuity | Existing flowWindows, flowFrame, measured-choreography, comparisonWindows and connected board contracts                                                                  | No new phases, IDs, transfers, outcomes, coordinates, or inferred occupancy; preserve prior continuations                                                 |
| Layout              | AuthoredRoutedFlowVisual, IntegratedInstructionalVisual, ConnectedMechanismVisual, authoredContentViewport, object-diagram-layout                                        | Shared foreground lane envelope, fixed route obstacles, pulse envelope, code readability, both orientations; new explicit framing only on eligible scenes |
| Render / export     | compileAudioTimeline, planMeasuredChoreography, validateNarratedManifest and selectNarratedRender in worker and existing MasterComposition / SceneCanvas / DiagramVisual | Canonical frozen manifest and caption modes, unchanged standard/modular mastering; no alternate engine or per-video fork                                  |
| Acceptance          | Prior clip hashes, real successor, cumulative source gate                                                                                                                | Actual native frame review, complete narration listening and final export hash, factual/rights review and owner publication decision remain independent   |

Automatic, brand, illustrated, psychology, and historical unmarked technical production are not converted to this authored-only option. No assertion that they were newly editorially qualified. Use existing treatments for unsupported shapes and document genuine gaps. New renderer changes must not be used to correct an ordinary wrong creative choice.

## Contract

- `flow-v2` + `direction: "guided-v1"` + `framing: "foreground-v1"` requires exact actorArtwork v2. Same obstacle-aware graph, groups, measured reached actors, token conservation, arrival and captions. Open actor rows (portrait) or stacked subjects (landscape) use reserved artwork, role/label and inventory regions. Artwork size reserves maximal pulse scale. Moving tokens still use the existing safe corridor and clearance; do not make route tokens artificially larger than obstacles permit. Avoid duplicate active-transfer text; initial reached actors are visible rather than faded.

Opening actor existence: optional `initialActorIds` on guided flow-v2 selects 1–4 distinct existing graph actors visible from frame zero, including opening holds. Other actors follow the existing participation reveal; token introduction, motion windows and arrival remain unchanged. An actor can be initially visible as context without a token/transfer. Omission retains historical behavior; the Studio guided-direction toggle clears dependent fields when disabled. A fresh channel wire export and source/runtime qualification are required before new use.

Actual Caching vs. Replication production (49.267 s, SHA-256 `6b4f8f6e6b7530dc4ae7a979795638b79dc2a896628d818f9caca874b18cce41`): sampled frames at 6–8 s and 24–27 s show headers/captions but no diagram actors during the opening holds. `reachedFlowActors` originally derived existence solely from token introductions/transfers. The shared opt-in fixes that independently of action, not by inserting fake traffic or changing phase timing. Two captured measured scene shapes exercise both themes/orientations and all frame token states; cumulative synthetic native fixture includes both hold shapes (12 scenes, 2625 frames per orientation). Source gate 258 tests passed; native pixels and actual successor editorial review pending. Preserve the old film and its HOLD.
- `comparison-v2` + `presentation: "integrated-v1"` + `framing: "foreground-v1"` uses the existing two-actor directed edge and explicit phase focus with stable code/statement region. Larger subject envelope, closer portrait evidence, no executable code. Prior open-focus-v1 remains unchanged.
- Unmarked, standard, guided-v1 without framing, and open-focus-v1 use their original layout rules. Connected adaptive-open remains the preferred state-only layout; no arbitrary camera/free coordinates or new animation grammar. Select the most specific treatment, not foreground everywhere.
- Studio selection is explicit; turning guided direction off clears its dependent foreground framing. Channel export describes source support, not runtime activation. A changed schema export is required before authoring newly opted-in content.

## Qualification

Use `bash scripts/qualify-composed-artwork.sh --foreground-composition` (or add `--source-only` for source/manifest checks). Existing cumulative fixtures and regression cases stay; two unrelated flow graphs, both orientations / contrasting themes and integrated phases are exercised. New flow bounds, six slots, full frame movement clearance, first/last actor/token visibility, legacy default and measured native manifest persistence are checked. Inspect event and phone-width images, then one real narrated successor via normal Studio before any editorial approval. Do not generate another fixture for every video.

Source gate passed 243/243 tests in assembled source (Node 24.24.0, versus supported Mac Node 22); 10 scenes / 2250 frames per orientation, zero inference requests and no production mutation. Cloud browser still rendering was attempted but the Chromium executable was missing; subsequent native Mac rendering passed; see evidence below. Existing editorial HOLD retained.


### Native macOS qualification — 2026-12-21

- Evidence: composed-artwork-review-6ZqwjLo1.
- Workspace and E2E typechecks: passed.
- Regression tests: 243/243 across 16 files.
- Artwork integrity: 28 bundled and 15 original identities verified.
- Both orientations: 10 scenes, 2250 frames, 75 seconds.
- Stream, decode and frame checks passed.
- Landscape SHA-256: `cce3725a82dff362925627b3c7cc1f3268b3965622c024fcc3c5e8c89675e991`.
- Portrait SHA-256: `190b976d5a1ae9ab06bb509457251caec2b5b41ffe23ca18cf756549fd2662f9`.
- Uploaded clips match native qualification hashes.
- Sampled portrait response corridor, progressive actor visibility,
  connected mechanisms, code and text presentation reviewed.
- Remaining gaps: portrait spatial utilization and visual richness.
- Actual narrated foreground production and editorial acceptance pending.
- Zero inference requests or production mutations during qualification.
- All four repository-linked global Codex skills verified.

### Native opening actor qualification — 2026-12-22

- 258 regression tests across 16 files passed.
- Workspace and E2E typecheck passed.
- 151-frame exact FFmpeg selection regression passed.
- Both orientations: 12 scenes, 2625 frames, 87.5 seconds.
- Full decoding and frame extraction passed.
- Evidence: `tmp/composed-artwork-review-I1OZgM3e`
- Landscape SHA-256: `df84c3bfa3ec2cf72a5ba9d7848e8ebcc01e1b6b0271f56cb759e5aa9b577b50`
- Portrait SHA-256: `e7fcc3d6a533332c24a1428b88acdda7c011eecaf466e70a1ef3333288cb68c9`
- FFmpeg expression-depth failure corrected through balanced selection.
- Interrupted review resumed without regenerating completed media.
- No new inference or production mutation.
- Native engineering qualification passed.
- Actual narrated editorial acceptance remains pending.
