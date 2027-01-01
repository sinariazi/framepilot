# Natural narration — P0 owner directive (2026-12-22)

Status: requested, not implemented or qualified. Read current capability catalog, todo.md, production handoff and AGENTS.md before coding. This contract supplements existing work; it does not lift any editorial HOLD.

## Scope
Offer a selectable natural male English narrator for new revisions, with persistent voice identity per channel and standalone theme reuse where supported. Human-indistinguishable speech is an aspirational listening target, not a guarantee. Keep current Kokoro default and historical voice bindings until explicit qualification and activation. No mandatory paid inference. No new permanent authoring agent. Do not modify visual design, artwork, storyboard, Fast/Manual or channel/standalone workflow, approval, caption editing, rendering, publication, or existing saved media.

## Implementation order
1. Inspect actual shared media synthesis adapter, runtime configuration, voice selection, schema, revision bindings and tests; reuse existing extension points. Record exact current source and local runtime evidence. Avoid duplicate orchestration and unnecessary migrations.
2. Benchmark current Kokoro male voice, improved speech-oriented phrasing with Kokoro, Qwen3-TTS 0.6B and 1.7B, and Chatterbox Turbo where compatible. Check exact model/voice licenses for commercial use and Apple Silicon support before downloads. Use native local execution if qualified, one heavy workload at a time; honor host readiness and scratch floor. No paid calls.
3. Preserve canonical authored text and captions; normalize spoken technical terms in a separate deterministic representation with traceable mapping. Test SQL, API, HTTP, OAuth, Kubernetes, numbers, acronyms and code. Use paragraph-level context where supported, bounded natural pauses and emphasis; avoid unspoken markup, hallucinated words, artificial pitch effects and excessive compression.
4. Use identical representative technical script and male voice direction for blind listening comparisons; include a 60-second excerpt and a multi-minute passage for consistency. Record audio, model/version/voice settings, generation time, peak memory, swap, disk, duration, pronunciation errors, omissions/repetitions, clipping and listening scores. Owner listening acceptance is mandatory; automated scores cannot certify human likeness.
5. Integrate only the qualified winner as an opt-in provider through the existing media path. Expose male voice selection in existing configuration, pin provider/model/voice/version and settings in revision provenance, preserve legacy defaults. Fail clearly on unavailable selected provider; no silent identity substitution. Explicit Kokoro fallback only with owner choice. No automatic regeneration of old videos.
6. Reuse measured WAV duration, Whisper alignment, caption reconciliation, choreography and mastering. Invalidate only affected new-revision media and downstream timing bindings. Verify exact narration fingerprint and caption/motion bindings; preserve user-edited captions and immutable exports.
7. Test both orientations, Fast/Manual, channel/standalone, old revisions, retries/cancellation, missing provider, resource limits and normal Studio preview/export. Reuse unaffected qualification receipts. Qualify actual narrated export on Mac and owner listening review before activation; separate source, runtime, editorial and publication gates.

## Handoff
Update capability catalog, todo.md, README and the existing continuity and video-authoring skills with actual supported behavior and evidence as implementation advances. Do not claim a new voice is available until deployed and verified. Do not rely on chat memory. No change to existing seven-file authoring package unless a demonstrated compatible extension is explicitly reviewed.

## Owner listening decision — 2026-12-22
Native Kokoro comparison at source 4b60d850: five WAVs generated, four male presets available, zero clipped samples, zero swap before/after, 46 GiB free. Owner selected am_michael at 1x, rated human-sounding with no remaining issues. Michael sample 44.42 s, generation 8.68 s, SHA-256 51aaf9429e668fa81c816b4aa3c2ebc571e3a3d462827f8d92fcf4096655c13f. Evidence local tmp/narration-voice-review-mcgWFQ. This is initial sample acceptance, not production qualification. Defer additional engines unless representative playback fails. Preserve Sarah/Heart and existing defaults. Next gate: separate Michael training/holdout pacing calibration using canonical scene segmentation and actual model/voice fingerprints; never reuse Sarah's 162.22523884841604 WPM calibration or silently weaken its adapter fingerprint. Audit schema, Studio selector, storage migration 017 trigger, authored workflow/channel profile restrictions, worker cache and pacing bindings before atomic integration. Do not edit historical migrations or activate partial support. Existing editorial holds remain.

## Candidate pacing receipt — 2026-12-22
Owner Mac clean main 604b63bd, evidence tmp/michael-calibration-PB1z2z/calibration-report.json: eight training and five independent holdout passages per voice, 26 successful WAVs, zero clipping, zero swap before/after, 46 GiB free. Michael 126.99885006129838 WPM, holdout 82.65666666666667 s actual vs 74.64634518678162 s predicted, −9.691077323730754% error, mean absolute scene error 1.83034216954023 s. Sarah comparison 140.30949735029748 WPM, −8.915917141062279% error; do not replace existing Sarah documentary calibration. Model beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a, voices bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d, existing adapter 26ded66aebb66915ca8857f81bfbadd3dc1822eb1eaed37389f654423cd58b04. Direct native Kokoro measurement bypassed production adapter; candidate passes aggregate threshold only, not production qualification. Next implementation must preserve exact legacy adapter verification and bind a separately qualified Michael profile to generation and authored revision provenance, including forks, cache and storage constraints. No further model comparison needed unless actual playback fails. No paid inference or deployment.

## Adapter qualification and integration boundary (2026-12-22)

Current main 4575fcba retains the owner decision and native calibration. The exact upstream legacy adapter still hashes to 26ded66aebb66915ca8857f81bfbadd3dc1822eb1eaed37389f654423cd58b04. A single additive voice-allowlist change produces candidate 389d0e85f9ea0743b58798847f9cf65a6b2c9babac5b958335265eaba2c3252a. Neither the candidate nor Michael is activated.

The source-only audit identified the following linked constraints:

| Boundary | Canonical source and required correction |
| --- | --- |
| Candidate speech | `packages/media/python/kokoro_synthesize.py`, `packages/media/src/kokoro.ts` — both voice guards exclude Michael. Qualify an exact additive adapter candidate; preserve the immutable legacy adapter/fingerprint, using a versioned adapter binding instead of accepting arbitrary digests. |
| Public settings and old branded jobs | `packages/schemas/src/media.ts`, `packages/storage/migrations/017_brand_media_results.sql` — strict enum and original trigger. If extending branded support, create an additive migration replacing only the guard function; keep other conditions and historical migration bytes. |
| Planning and generation | `packages/schemas/src/projects.ts`, `packages/ai/src/pacing.ts` — single literal Sarah profile and hard-coded calibrated rate. Introduce a separate Michael profile/marker with its own exact qualified evidence and budget; existing Sarah marker and metadata remain unchanged. Review generated, hosted, section and modular profile consumers before enabling those paths. |
| Authored import and forks | `packages/schemas/src/creator-native-theme.ts`, `packages/storage/src/workflow.ts` — authored receipt and prompt version currently select Sarah; media gate enforces Sarah. Bind the selected qualified profile at revision creation, persist it in existing provenance, and derive the same identity from the parent on forks; a changed voice requires an explicit successor and fresh measurement. Do not select based on the submitted voice alone. |
| API and Studio | `apps/studio/lib/local-api.ts`, `apps/studio/app/projects/[id]/media-panel.tsx` — authored media controls are locked to Sarah. Derive controls and validation from the persisted revision/profile; do not unlock an unqualified choice. |
| Channel profile and context | `packages/schemas/src/channel-profile.ts`, `packages/storage/src/channel-authoring-cli.ts` — original documentary profile is strict Sarah and authoring capability text advertises Sarah. Version compatible profile and selection bindings; refresh actual channel context after activation. Keep standalone and other channels' existing settings. |
| Production and caching | `apps/worker/src/documentary-pacing.ts`, `apps/worker/src/production.ts`, `apps/worker/src/artifact-cache.ts` — verify the expected profile from provenance, provider/model/voices/actual adapter, language/speed, before and after synthesis; bind actual adapter and settings to cache and downstream timing. Correct regeneration and preview as well as ordinary preparation. Keep existing captions, manifest, mastering and exports immutable. |

Run the narrowly scoped adapter qualification using the retained calibration instead of repeating voice comparisons or synthetic visual renders:

```bash
python3 -B scripts/qualify-michael-adapter.py --source-only \
  --calibration tmp/michael-calibration-PB1z2z/calibration-report.json
caffeinate -i python3 -B scripts/qualify-michael-adapter.py \
  --calibration tmp/michael-calibration-PB1z2z/calibration-report.json
```

This checks the original and candidate adapters' Sarah/Heart output bytes on one unchanged passage each, then synthesizes only Michael's five previously independent holdout passages through the actual candidate script interface. It retains PCM WAVs, digests and an aggregate receipt under tmp; it does not edit the installed adapter, update channel settings or invoke hosted inference. A byte mismatch, clipping, missing source/model or holdout failure blocks the integration until explained. It does not cover the full Node/Studio/worker path or justify editorial approval.

Integration gate after this receipt: implement one coherent versioned change with schema/revision provenance, allowed voice settings, exact fingerprint enforcement, cache selection, persisted channel preference, UI/API and current authoring context; test accepted and rejected voice/profile combinations, Sarah/Heart compatibility, new channel and standalone jobs, forks/regeneration, stale media/cache, migration on restored copy, and measured narrated export on the Mac. Use the existing pipeline and do not modify visual or publishing code for a voice-only change. The measured export and owner listening approval are required before making Michael the Systems of Tomorrow default. Do not reopen unchanged visual fixture gates.

## Separate adapter and authored profile integration (source candidate)

Mac report `tmp/michael-adapter-review-whcmj3x7/adapter-report.json` at 4575fcba:
Michael passed the independent holdout: 158 words, 82.574 s actual, 74.64634518678162 s predicted, −9.600667054058642% error, zero clipping. The original candidate gate **failed** because fresh Sarah and Heart outputs were not byte-identical; Sarah's duration was unchanged, Heart differed by 1.375 ms. This alone cannot establish cause or prove legacy equivalence. Retain the failed report unchanged. Compare repeated executions of the original adapter using the same input; do not treat newly synthesized PCM as an immutable asset. Existing saved asset hashes remain mandatory.

The architectural correction is to keep the legacy adapter bytes and digest unchanged and route only Michael through the exact tested candidate as `kokoro_synthesize_michael_v1.py`. No female production call uses that file. New profile `kokoro-am-michael-en-us-1.0-authored-v1` is separate from FP059 Sarah, requires explicit `authoredPacingProfileId` on a complete ordinary English authored native storyboard, and is guarded by `FRAMEPILOT_ENABLE_MICHAEL_NARRATION=1` in Studio/storage and worker. The import receipt and immutable prompt marker select the profile, including forks; voice settings cannot select an unrelated profile. Cache fingerprints bind the selected adapter and measured PCM; previous cached lookups may miss due to the changed provider source but retained outputs remain intact. Voice preview and scene narration regeneration share the same selection and checks. No change to captions, measured timeline, visual design, or mastering. No database migration: existing brand-specific migration 017 still restricts branded jobs to the two legacy voices. Automatic/hosted/modular generation retains its existing Sarah calibration and is not qualified for Michael by this change.

Use `michaelAuthoredWordBudget` for script planning: about 111–113 words for a 60-second six-scene Short after pauses. Actual PCM, captions and phrase anchors govern duration and motion; no speed forcing. Source-only context exposes the profile and opt-in separately from legacy voice choices. Keep current channel editorial style until measured private end-to-end export and owner playback review pass. Then append an approved channel style version with the selected voice and export a fresh context. New authored requests must carry the profile explicitly; old projects and forks keep their previous binding.

### First authored Michael Short — measured production feedback

Caching vs. Replication, project `28b6f0ba-f078-4811-badb-3830a19d0014`, revision `8db5c7bc-aa95-4c55-a91f-d85c4fe386e8`, profile `kokoro-am-michael-en-us-1.0-authored-v1`, speed 1.0. 111 words / 47.997 s of measured scene audio (138.76 WPM), 49.2667 s final duration (17.89% under 60 s). Per-scene audio durations: 5.719, 7.350, 9.500, 8.874, 9.364, 7.190 s. This is actual native production, not a universal recalibration; the independent training/holdout evidence remains unchanged. Roughly 135 words for a similar six-scene 60 s Short is a provisional estimate; measure prior to final export, adjust meaningful narration through a successor if necessary. No speed forcing or empty padding. First and final captions split phrases awkwardly, but no reliable word timing can be inferred from these cues; retain original measured boundaries and audit the raw recognition before changing caption grouping. Audio present but not listened to in this review; channel voice-default and editorial approval remain pending.

Native qualification (no production mutation): `scripts/qualify-michael-integration.py --calibration <retained calibration> --prior-report <failed candidate report>` performs repeated legacy synthesis plus Michael holdout and retains WAVs and report. `bash scripts/qualify-michael-api.sh` exercises the existing API on a throwaway PostgreSQL database, including opt-in, portrait channel and standalone landscape, exact persisted profile, wrong voice rejection and queued media settings. This is not a worker render. After those gates, restart the native Studio and Worker with the opt-in, import a new private authored production and verify actual audio identity, captions, measured timing, visual continuity, mastered export and listening. Persist that receipt and owner decision before changing the approved style. Do not claim runtime or publication approval based on tests alone.


## Native Michael integration qualification

- Workspace and E2E typecheck passed.
- All 75 focused regression tests passed.
- Native adapter passed: 82.628 seconds, -9.6597% prediction error, zero clipping.
- Legacy adapter fingerprint preserved; repeat synthesis is not byte-deterministic.
- Isolated API qualification passed.
- Native evidence: tmp/michael-integration-review-la0cmx1u
- API evidence: tmp/michael-api-review-wBGPccu5
- Actual narrated production and editorial acceptance pending.

## Protected caption multiplier equivalence

Treat equivalent written and spoken integer multipliers
such as hundredfold and 100-fold as the same protected
semantic value in the shared caption reconciliation
engine.

Preserve magnitude, units, negation, raw recognition,
audio identity and measured cue timestamps. Never
relax alignment thresholds to bypass a caption HOLD.

When media preparation stops after synthesis, inspect
the actual approved narration and recognized captions
before changing the script, voice or renderer.

Correct shared normalization defects through regression
tests and retry the existing revision using verified
audio and raw-caption checkpoints where available.

Michael remains the selected narration voice for the
authored production profile. Do not switch voices to
work around caption reconciliation defects.

## Cross-cue reconciliation

The shared English caption reconciler now has a bounded v5 lexical compound boundary path for exact raw cue splits. See [caption alignment](caption-alignment.md#measured-cross-cue-lexical-compounds-script-reconcile-v5) for the actual long-form failure, source evidence, safeguards and pending native retry. No narration model, speed, profile, stored audio or timing change is involved. Keep the existing approved revision and retain the original measured checkpoints.

## Qwen voice candidate — owner-approved listening, integration in progress

On 2026-12-29 the owner approved the cloned voice after the eight-scene
native benchmark at source `fa3cab8a5ef9de4277bfeb196a5a232f1df02257`.
The approved local model is
`mlx-community/Qwen3-TTS-12Hz-1.7B-Base-4bit`, snapshot
`37e955a1deb861c088ae5f3a67043185f3d1a60c`. Keep the recording and model
outside Git. Reference SHA-256:
`a6002dc2acdf4fc1b67945234110bc7a3313b7aaa4749f216fbbeee8d2794e78`.

The retained report has 687 words, 31 bounded requests, 312.680 seconds
of combined listening audio and 157.080 seconds of generation wall time.
Initial swap was zero; peak new swap was 135.56 MiB. The lexical review
identified recognition differences including seat/seed, OAuth/auth, and
technologies/tech; existing measured caption verification still applies.
Listening acceptance does not waive transcript checks on later media.

Source candidate: `packages/media/python/qwen_synthesize_v1.py` and
`packages/media/src/qwen.ts` provide the offline adapter with one model per
batch, maximum 32 whitespace-delimited words per request, 100 ms internal
pause, 512 MiB MLX cache limit, per-segment cache cleanup, host
pressure/swap/disk guard, cross-process Qwen lock, cancellation and PCM
verification. Ollama must be idle. The ordinary authored profile
`qwen-sina-clone-en-us-1.0-authored-v1` binds the local voice ID
`sina_clone_v1`, English and normal speed in the immutable import receipt
and revision marker. Existing Sarah/Michael and brand/automatic settings
and cache fingerprints remain unchanged. No database migration or channel
default change is included.

The normal Worker media path now selects the bound provider, identifies
missing scene speech using existing checked cache keys, synthesizes
bounded batches (at most eight scenes and 4800 narration characters),
leases/checkpoints every completed batch's assets and releases MLX before
Whisper alignment. Failed batches are retried; previously committed
speech and raw-caption cache entries remain reusable. The normal single
scene regeneration and voice preview use the same provider selection.
The Studio media panel displays the locked imported clone; selecting it
for a new ordinary authored video is explicit via the authored import
profile field, not by changing a historical revision. The existing
global managed-job slot and native workload reservation are retained.

### Private runtime qualification

No package downloads or model fetches are required. The native candidate
requires these explicit private environment variables:

- `FRAMEPILOT_ENABLE_QWEN_NARRATION=1` (opt-in only).
- `FRAMEPILOT_QWEN_PYTHON_PATH`: already installed native MLX Python.
- `FRAMEPILOT_QWEN_MODEL_PATH`: local exact approved HF snapshot directory.
- `FRAMEPILOT_QWEN_REFERENCE_PATH`: approved corrected private reference WAV.
- `FRAMEPILOT_QWEN_RUNTIME_SHA256`: exact fingerprint reported by the
  qualified native smoke. It binds the actual model snapshot file contents,
  reference digest, adapter source, Python version and dependency versions.
  Worker fails closed on a missing or changed fingerprint; do not silently
  update the digest in a production environment.

With the native app and other heavy workloads idle, use the existing
branch source and installed deps: `pnpm --filter @framepilot/worker exec
tsx src/qwen-runtime-smoke.ts`. For this private smoke only, set the first
four variables; it computes the fingerprint before and after generation,
produces two test passages in memory, reports verified PCM measurements
and does not register media or alter the database. Review that receipt
before setting the fifth variable on a candidate worker. The existing
isolated native API smoke accepts `FP060_TEST_QWEN=1` to validate disabled
and enabled profile import, saved settings and media submission (no
inference). Never point isolated API qualification at the live database.

Source evidence: Python contract 4/4; five focused Vitest suites 49/49
(including batch checkpoint/cache reuse via a synthetic WAV); scoped
TypeScript source check passed using exact upstream files plus the new
source and existing workspace dependencies. Full workspace typecheck/lint,
native MLX invocation and process memory/cancellation evidence, isolated
API/DB qualification, actual Studio preview/media/export and owner
editorial review remain pending. The prior five-minute benchmark is not
an authored Studio export. No new paid inference requests or production
activation.

### Qwen production acceptance — 2026-12-29

- Model: Qwen3-TTS 1.7B Base 4-bit MLX.
- First production: Why Distributed Systems Fail in Unexpected Ways.
- Channel: Systems of Tomorrow.
- Production: 15 scenes, 762 words, 334.9 seconds.
- Owner voice similarity review: Very similar.
- Owner naturalness review: Natural.
- Owner-reported voice issues: None.
- Native runtime, API integration, caption reconciliation and export: Passed.
- Full regression: 256 test files, 2869 passed, 2 skipped.
- Paid inference requests: Zero.
- Approved for new authored productions.
- Historical narration configurations remain immutable.
- Private voice references remain outside Git.
- Channel default activation and publication approval are separate decisions.
- Visual composition improvements remain outstanding.

### Activate the channel preference (local database)

The owner selected Qwen for new ordinary authored Systems of Tomorrow
videos. The shared storage CLI supports appending an approved narration
preference to the exact approved style version without touching prior
styles, projects, media, or other channels. From the Mac checkout, using
the already-qualified private runtime environment:

```bash
cd ~/Projects/framepilot
source ~/.framepilot-runtime
pnpm --filter @framepilot/storage channel:authoring prefer-narration systems-of-tomorrow 3 qwen-sina-clone-en-us-1.0-authored-v1 --approve
pnpm --filter @framepilot/storage channel:authoring export systems-of-tomorrow
```

Version 3 is the last observed approved style version. If the version or
roster changed, inspect the live style rather than retrying blindly.
The command uses the canonical immutable style repository, checks the
selected opt-in, and creates a successor only if the expected version and
exact channel roster still match. No inference or migration. The fresh
context exposes `preferredAuthoredNarration` with its exact profile,
settings, style version and CLI opt-in status. That status does not
verify the native worker or private runtime fingerprint.

New complete authored requests explicitly bind the selected profile.
An omitted profile still means legacy Sarah, preserving historical
imports. A missing, stale, draft, unsupported or disabled preference is
not permission for fallback. Explicit owner-selected alternatives remain
available under their own eligibility and runtime gates. The actual
first Qwen long-form export corresponds to roughly 136.5 words/minute
including scene pauses; this is film evidence, not a universal pacing
rate. Qualify actual Shorts separately. No publication approval implied.


## Qwen resumable media and resource deferral (2026-12-30)

Observed at Mac source `310e4532`, Systems of Tomorrow project
`f3607b6d-5840-4953-a668-cc567dda4afc`, revision
`55266c25-e24c-424c-a765-895fec711dd8`. Job
`dd6b6bdd-0235-4c8a-93c5-17cf8504e5df` failed three attempts at
qwen-speech-batches; original Python exception was discarded. Short native
smoke passed (18.56 s audio/12.995 s wall, runtime fingerprint
`4ea780238d44e3ec8c613804e931fefa6ca8681f0ba1c6affcfe3a3c585ca717`).
Standalone production first batch: 5 scenes, 4,533 characters, 713
words, exit 0, 304.4 s valid 24 kHz mono 16-bit PCM, swap 3,877 →
4,186.19 MiB and memory-pressure free 67 → 63%. It passed the active
growth limit but is ineligible for another batch at that reading. Source
defect reproduced at the sequential baseline boundary; original error
not conclusively identified. The diagnostic files do not carry a
canonical job/asset/cache receipt; retain privately, do not register
them under a new runtime fingerprint or bypass Whisper.

Candidate behavior (not installed):
- The same native adapter checks its existing 25% memory, 25 GiB scratch,
  <= 4,096 MiB baseline swap and <= 1,024 MiB growth limits. The starting
  resource codes are stable and sanitized. Busy Qwen/Ollama, initial
  memory, swap or scratch constraints defer the existing ordinary Qwen
  media job for 60 s without spending an attempt, releasing the lease
  and global execution slot. Cancellation remains available. A high-swap
  Mac may remain queued until resources genuinely recover; no automatic
  purge, forced model termination, swap-limit increase or reboot.
- Active resource breach, unknown diagnostics, invalid PCM, runtime
  failure and synthesis/timeout failures stop rather than repeat a
  potentially deterministic failure. Atomically finalized, valid prefix
  WAVs are validated and checkpointed through the original lease before
  propagating the failure. No partial WAV, hole, cancelled/stale lease or
  arbitrary external audio is published. A retry of the same approved
  revision uses exact registered identity and cache key, then continues
  missing scenes. Captions start only after every speech record exists.
- Keep the measured existing max eight scenes/4,800 characters batch
  boundary; observed five-scene synthesis completed successfully.
  Smaller batches or changes to the resource budget require actual
  multi-batch Mac evidence, not speculative configuration increases.
- Health runs the same native lightweight adapter baseline only when
  Qwen is enabled; it does not load the model or certify the runtime
  fingerprint. Studio reports the specific durable code and stored
  speech/caption counts. Migration 029 broadens only the two job-error
  constraints; earlier migrations, rows and historical media stay intact.

Native rollout (after exact source review and local commit, no automatic push):
1. Stop idle Studio and Worker normally; PostgreSQL alone in Docker.
   Run `bash scripts/qualify-qwen-recovery.sh` for focused checks and
   isolated migration 28 → 29/queue lease, resource defer, cancellation
   and failure tests. Retain the exact source receipt.
2. After explicit owner maintenance approval, use the existing
   `scripts/install-channel-editorial-style.py --apply --target 29
   --qualification <exact qwen-recovery-qualification directory>`.
   Native branch verifies source and idle exclusive DB, takes a private
   backup, restores/migrates a shadow database, checks old rows, sequences,
   ledger and media, and then migrates the unchanged live database.
   It leaves native app processes stopped. Never run a live migration
   merely on pull or against the production DB for a test.
3. The adapter/provider source changed and therefore the private fingerprint
   must change. With native apps idle, use the existing
   `pnpm --filter @framepilot/worker exec tsx src/qwen-runtime-smoke.ts`.
   Inspect PCM and stable fingerprint; explicitly update the private
   `FRAMEPILOT_QWEN_RUNTIME_SHA256` only after successful native
   qualification. Do not silently accept the new digest or import old
   diagnostic WAVs as new provenance.
4. Start native Studio/Worker from the reviewed checkout; confirm health
   and selected provider, single worker. Open the existing project and
   retry media once. Observe completed narration count, deferred state,
   same-revision cache hits and captions; if swap remains over the limit,
   close heavy apps or perform controlled restart only when needed. Finish
   actual measured preview/export and independent listening/editorial
   approval before publication. No new paid calls, no duplicate project.

Source-only tests do not establish native database migration, actual
long-form synthesis, caption quality, renderer correctness or publication.

### Successor resource policy

The active relative swap growth rule above is historical. The successor preserves the 4,096 MiB starting limit, 25% pressure-free minimum, 25 GiB scratch floor and previous worst-case 5,120 MiB active absolute limit. It does not stop merely because macOS has swapped 1,024 MiB more than an initially low reading. See [production reliability](production-reliability.md) for telemetry, checkpoint preservation and rollout. Native qualification of the changed fingerprint is required.

### Pronunciation and final-cut review

The database-indexing Short demonstrated that independent ASR acceptance of an
exact numeric meaning is not proof that the cloned voice pronounced it naturally.
A user-reported listening defect remains an editorial HOLD even after a passing
caption gate. Rephrase an illustrative expression that is repeatedly unclear in a
same-project editable successor, preserving meaning and synchronized anchors.
Review the new actual recording. Do not silently change the approved voice,
relabel an old audio asset, edit a cue to disguise mispronunciation, or mark the
new cut approved based solely on recognition. The ordinary authored closing
hold is a visual duration policy in the measured timeline, not a speech-model
or caption correction, and must not be used to mask missing words.
