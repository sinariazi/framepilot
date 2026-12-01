# FP-033 — Performance and hardware benchmarking

## Scope and measurement protocol

Started 2026-12-01 after FP-032 local security acceptance. The target is a trusted local creator workstation. Do not treat successful short exports as proof of long-form performance. Keep the existing single heavy-workload slot and default render concurrency until measurements justify a change.

Slice 1 adds opt-in telemetry to the real HTTP acceptance harness. It uses a fresh dedicated project in framepilot_test, verifies the database sentinel before mutations, runs the actual generation/media/render workflow, and preserves the existing acceptance checks. No new dependency, schema migration or production runtime setting. A resumed prepared revision is rejected in benchmark mode because generation and media would not be measured in the same run.

### Metrics and limits

- Job timings come from persisted queue events: submission to first claim, first claim to completion (includes retries and backoff), submission to completion and attempt count.
- Overall elapsed time uses the monotonic process clock from telemetry startup through acceptance cleanup. The renderer's own elapsed measurement is recorded separately.
- A bounded, sequential ps snapshot approximately every second samples the acceptance process and descendants, including detached descendants still linked by parent PID. Recognizable local Ollama processes and their descendants are counted separately without double counting. No process names, command lines or arguments are emitted by the sampler.
- Sampled sums of RSS are not physical memory usage: shared pages may be counted multiple times, short-lived or reparented children can be missed, and GPU/unified memory and external services are not fully represented. A container cannot see the host Ollama process; zero identified processes is not proof of zero usage. CPU percentages are ps-reported values (platform-dependent, may exceed 100), not integrated CPU time or total host utilization. Reported free memory is an OS observation, not available memory or a cgroup limit.
- Peaks are observed samples, not exact maxima. Combined RSS uses simultaneous samples, not the sum of separate peaks. Sampling phase is assigned at snapshot start. Sampling errors are counted and yield a partial report; a successful application acceptance is distinct from a measured benchmark.
- Record total verified asset and export bytes, free disk before/after, measured duration and frame count. Free disk change includes other activity and is not project disk usage. Record workspace data size separately with du -sk data. Cache hit/miss counts remain available in the existing worker media.cache events.
- Short workflow uses examples/creative-brief.json and examples/theme.json, currently a 30-second target and qwen3:4b. Generated content and measured duration vary. This is a real workflow baseline, not a deterministic cross-platform render comparison.

## Native short baseline

Run from the repository root with native Ollama and PostgreSQL running, installed verified models, an existing framepilot_test database, and a built Studio. Verify no queued or running production jobs before stopping only Studio and worker; no native worker or Studio dev server should be running. Do not stop or remove the database volume. Keep the Mac awake, on power if possible, with lid open. Use a private, ignored log directory. Do not commit raw logs or generated artifacts.

```bash
(
  set -e
  set -o pipefail
  umask 077
  mkdir -p tmp/benchmarks
  log_dir=$(mktemp -d tmp/benchmarks/short-native-XXXXXXXX)

  pnpm build
  du -sk data
  caffeinate -i env FRAMEPILOT_BENCHMARK=1 \
    OLLAMA_BASE_URL=http://127.0.0.1:11434 \
    OLLAMA_MODEL=qwen3:4b \
    FRAMEPILOT_ALLOW_HOST_OLLAMA=0 \
    FRAMEPILOT_ALLOW_REMOTE_OLLAMA=0 \
    pnpm --filter @framepilot/studio api:acceptance \
    2>&1 | tee "$log_dir/acceptance.log"
  du -sk data
  printf 'Private benchmark log: %s\n' "$log_dir"
)
```

On Linux omit caffeinate and ensure the machine stays awake. Do not use the test database concurrently with other test workers. Do not enable Ollama cloud for local-only tests; FramePilot endpoint selection alone does not enforce Ollama server egress policy.

A successful run must contain api.acceptance status verified, benchmark.artifacts and benchmark.summary status measured. Partial reports retain diagnostic value but must not be reported as complete measurements. Capture hardware, runtime/model versions, cache events, output size and actual video duration along with the report. Compare production counts against the verified idle baseline; row counts are not full data equivalence.

## Planned subsequent slices

1. Verify sampler unit tests and the first real native short baseline. Record measured evidence and any sampling limitations.
2. Add deterministic reviewed short/long fixture strategy with explicit cache and snapshot identity, then measure comparable native and container workloads. Collect Docker resource limits/host observations separately.
3. Exercise an 8–12 minute prepared project with actual measured narration duration, full export validation and bounded failure handling. Record long-generation limitations rather than silently relaxing existing contracts.
4. Evaluate concurrency/cache tuning using repeated comparable trials. Document realistic supported hardware limits, failure behavior and operational recommendations.

FP-033 completed on 2026-12-01; the verified evidence, configuration guidance and remaining limitations are recorded below.

## Slice 1 — Verified native short benchmark

Maintainer verified at ab0a3ae on 2026-12-01.

- Hardware: Apple M4, 10 CPU cores, 16 GiB unified memory,
  macOS 27.2.1 ARM64.
- Runtime: Node 22.15.1, pnpm 11.29.0, Ollama 0.40.19,
  qwen3:4b (359d7dd4bcda), FFmpeg 9.1.
- Docker VM: 10 CPUs, approximately 7.75 GiB RAM.
- Verification: seven focused tests, 517/517 Vitest
  across 54 files (4.03s), formatting, lint, typecheck,
  workspace builds and diff checks passed.
- Real acceptance: framepilot_test, fresh project,
  all reported assertions passed, no pending migrations.
- Generation: 35.631s submission to completion.
- Media preparation: 9.035s submission to completion.
- Render job: 36.606s submission to completion.
- Renderer elapsed: 35.639s.
- Total workflow: 84.893s.
- All three jobs completed on attempt one.
- Three speech and caption cache misses.
- Output: 619 frames, 1920x1080, 30 fps,
  20.633333s H.264 video, stereo AAC at 48 kHz.
- Render throughput: approximately 17.37 fps.
- Resource samples: 83, zero failed samples.
- Peak process-tree RSS: 2110177280 bytes.
- Peak detected Ollama RSS: 3296952320 bytes.
- Peak simultaneous combined RSS: 3533029376 bytes.
- Minimum OS-reported free memory: 70811648 bytes.
  Not a measurement of memory pressure or exhaustion.
- Audio assets: 966018 bytes.
- Export package: 1152128 bytes.
- MP4: 1139276 bytes.
- Workspace data increased from 92836 to 94948 KiB.
- Host free disk decreased by approximately 3.00 GiB;
  this cannot be attributed solely to the workflow.
- Target 30s; actual 20.633333s. Duration targeting
  remains best-effort.

Frozen manifest SHA-256:
bdd674469b0ad31d1c5fc2394e41f8d643eba211a8aaf8ba7e8f32d7d6477df6

MP4 SHA-256:
cf914ece7abb27aa4b67bce1d67a20b00fb19ba0eb73ccb752ec0c10235496bf

The short native baseline passed. These measurements do
not establish total physical memory consumption,
cross-platform equivalence or long-form capacity.
Retain existing concurrency pending controlled benchmarks.

## Slice 2 — Identical-input render replay

Slice 1 export 71b0b91e-ac82-46be-bbd9-4aa018101239 passed reconciliation and all eight fingerprints; production row counts remained unchanged (maintainer commit ab598ec). Use this verified test export as the fixed short fixture: 619 frames, 1920x1080 at 30 fps, canonical manifest hash bdd674469b0ad31d1c5fc2394e41f8d643eba211a8aaf8ba7e8f32d7d6477df6 and manifest-file hash faff37e9dfa81042baadb0192580ee977955284b87e932e97a4be18ba50513fd.

The test-only render-benchmark entry point checks framepilot_test, dedicated acceptance project identity, registered source fingerprint set and expected canonical hash; it closes the database connection before rendering. It reuses the exact manifest bytes and the existing content-validated audio assets. No generation, synthesis, queue job submission, revision change or export registration occurs. Each trial uses a new private data/cli UUID directory, the existing watchdog/renderer, and worker export verification including full audio/video decode. The source fingerprint set is rechecked afterward; manifest, render props and SRT/VTT fingerprints must equal the source. MP4 and verification report bytes may differ across platforms. Retain the trial directories for inspection; they are not registered jobs or reconciled exports. Do not delete the source or reset the database.

Use the same concurrency (initially 1), same source export and runtime versions already recorded. Run one native and one disposable container trial as a pilot; repeat identical inputs for meaningful comparative results in later tuning. No production service should run during these trials. Keep the host awake and the model unloaded; no model-release call is included because this is render-only, not complete workflow acceptance.

Linux sampling uses the installed Python 3 standard library to read procfs RSS and lifetime-average CPU; it does not require installing procps in the scanned image. Per-process races or inaccessible processes may be skipped. macOS retains the existing ps sampling. The render-only summary requires successful verification, render samples and zero failed snapshots, not generation/media job timings. Neither sampling method measures GPU memory or precise physical memory, and CPU observations are not directly comparable across OSes. Container cgroup memory.max, memory.peak and memory.events (when exposed) are separate measurements that include container-wide accounting; they are not equivalent to RSS. Report missing values as unavailable.

For the pilot reuse the existing hardened Worker image and mount only the new render-benchmark entry point and updated benchmark-metrics module read-only; the production renderer and verification code are unchanged. Record the image ID, Node/Chromium/FFmpeg versions and actual commands. On native macOS capture vm_stat and sysctl vm.swapusage before and after each trial; these host-wide observations are not workload-exclusive peak pressure. Store logs privately under tmp/benchmarks. See the tracker for remaining verification; no results are assumed before execution.

### Slice 2 — Verified controlled render pilot

Maintainer verified at b499f40 on 2026-12-01.

- Focused tests: 10/10 (171ms).
- Full regression: 520/520 Vitest across 54 files (3.97s).
- Formatting, lint, typecheck, builds and diff checks passed.
- Identical frozen manifest, narration assets and concurrency 1.
- Native trial: cd56316b-85a2-4de7-a9b3-efc4ba9f61fe.
- Container trial: d7fad54a-638b-4783-a6fc-4e5257076576.
- Worker image: 64fbf35fac54.

| Metric                        |     Native |  Container |
| ----------------------------- | ---------: | ---------: |
| Renderer elapsed (ms)         |      35724 |      58020 |
| Sampled elapsed (ms)          |      36217 |      58911 |
| Frames                        |        619 |        619 |
| Render FPS                    |      17.33 |      10.67 |
| Peak process-tree RSS (bytes) | 1701462016 | 3306897408 |
| Maximum process count         |         14 |         17 |
| MP4 bytes                     |    1139276 |    1144269 |
| Samples                       |         36 |         59 |
| Failed samples                |          0 |          0 |

Both outputs passed full audiovisual decoding.
Manifest, render props and SRT/VTT fingerprints matched.
Source export fingerprints remained unchanged.
Native MP4 was byte-identical to the original.

Native MP4 SHA-256:
cf914ece7abb27aa4b67bce1d67a20b00fb19ba0eb73ccb752ec0c10235496bf

Container MP4 SHA-256:
92becac73c5e84bd4ed458ca9b6d33fc761d74f475d9fe71001064e41926f800

Container cgroup memory peak: 2704580608 bytes
against a 6442450944-byte limit (42%).
No memory-limit events, OOM events or OOM kills.

Host swap was already approximately 11 GiB before
the trials. Native swap-out counter remained unchanged.
Container trial overlapped approximately 791 MiB of
host swap-outs and 2953 MiB of swap-ins.
These are host-wide measurements, not exclusive
FramePilot resource attribution.

Container filesystem free-space observations do not
represent physical macOS disk capacity.

Native throughput was 1.62 times container throughput.
This is one trial per environment with different
runtime/browser/encoder versions, not a statistical
benchmark or isolated virtualization measurement.

Production row count comparison passed.
Retain concurrency 1 and prefer native long-form trials.

## Slice 3a — Bounded long-form render deadlines

The controlled pilot (maintainer commit 927e8ed) verifies both output sets and unchanged production counts. The current short-input renderer rate suggests a 10-minute 30fps native render could exceed the old 900s ceiling, and the previous 1100s supervisor/1200s watchdog/1100s export metadata cap would also constrain long exports. Extrapolation is not a long-video measurement.

Use a shared pure frame-based policy in the schema package. Renderer budget: min(3600000, max(900000, 120000 + frames * 120)) ms. Each decode: min(600000, max(120000, frames * 20)) ms. Supervised renderer: render budget + audio decode budget + 80000 ms overhead (4280000 ms maximum). Worker full audio/video decode has its own separate budget. Keep FFprobe at 15s, silent rendering unchanged, byte/scene/duration limits unchanged, and queue lease/heartbeat and cancellation unchanged. The frame count must be an integer within schema limits; the absolute independent watchdog ceiling is synchronized and tested. Existing metadata stays readable, and new metadata remains bounded by the maximum supervision budget. No new dependencies or migrations. A 10-minute 18000-frame input gets 38 minutes render, 6 minutes decode, and 45m20s supervised child budget; these are protective deadlines, not performance estimates. A 30-minute/60fps project can still exceed the cap; no promise of support until measured.

Five policy tests and one direct watchdog cap regression added. The existing metadata boundary test is updated to use the new shared ceiling. Full static/regression verification and a short real replay using the new production renderer remain required before the long-form test. This changes runtime code; a container image rebuild and security scan/real regression will be required before deploying these runtime changes. Do not mix the old image with the new long deadline policy by selectively mounting production code.

### Slice 3a — Verified deadline regression

Maintainer verified at c0c7f05 on 2026-12-01.

- Focused tests: 49/49 across five files (4.08s).
- Full regression: 526/526 Vitest across 55 files (4.16s).
- Formatting, lint, typecheck, builds and diff checks passed.
- Watchdog deadline, cancellation, descendant termination
  and worker-kill regression tests passed.
- Real native acceptance completed in framepilot_test.
- All three workflow jobs completed on attempt one.
- Three fresh speech and caption cache misses.
- Generation: 39.864s submission to completion.
- Media preparation: 8.787s submission to completion.
- Render job: 37.504s submission to completion.
- Renderer elapsed: 36.878s.
- Total workflow: 88.890s.
- Output: 639 frames, 1920x1080, 30 fps,
  21.3s H.264 video, stereo AAC at 48 kHz.
- Render throughput: approximately 17.33 fps.
- Resource samples: 87, zero failed samples.
- Peak process-tree RSS: 1951186944 bytes.
- Peak detected Ollama RSS: 3300163584 bytes.
- Peak simultaneous combined RSS: 3566944256 bytes.
- All eight export fingerprints verified.
- HTTP range requests and restart persistence verified.
- Export reconciliation and production count comparison passed.

Export ID: b3a01723-6c59-4a34-9eda-a7bc231cef66

Canonical manifest SHA-256:
d5391de31a334f7822f56ab9b6d033d66dc4adbf2eb3e70cb50573a0dcbd3cbb

MP4 SHA-256:
09e7596e723426a05a4513d520e9d4cd326f36e16e347ec7924b79df490dbf20

Short-video behavior remains verified. Extended
long-form deadlines have not yet been exercised.
Container rebuild and real container regression remain
required before deploying the updated runtime.

## Slice 3b — Long-form fixture and measured media gate

The short deadline regression passed and was recorded at f713d9e. The fixed, locally authored educational fixture in examples/long-form-benchmark.json contains 26 scenes, 1343 words, three supported visual component types and a 600-second plan at 1080p/30 fps. Actual duration is determined by Kokoro narration and measured timeline, not the plan. Review the fixture before passing --approve-fixture. This is a technical test fixture, not a polished publication or a long-form LLM benchmark.

The test-only native preparation runner uses the existing 120-second-limited workflow's fork operation on a dedicated, completed HTTP acceptance revision in framepilot_test. It edits the new draft through the existing lifecycle with the fixed 600-second brief and storyboard, records explicit fixture provenance (no model), approves via WorkflowService, submits a real prepare-media job with one attempt, and runs the normal project-scoped durable worker. It refuses a non-idle test database and uses the existing native test database guard (no Compose opt-in). The production create/AI brief cap remains unchanged. This intentionally tests the longer downstream pipeline, not user-facing long-generation support. Do not run competing test workers.

The media-only sampler records actual completed queue timing and phase resource samples. The runner validates the frozen manifest, scene identity and stored assets and reports measured narration, timeline frames, cue count, bytes and derived deadlines. It does not submit a render. If measured duration is outside 480–720 seconds it reports duration-out-of-range, retains the approved prepared revision, and exits nonzero. No padding or silent truncation to meet the benchmark target. Inspect the result before rendering; a subsequent test-only render runner will use the actual frozen identity. The 30-minute media-runner abort budget and single attempt bound this experiment. Keep host awake, production services stopped, and test DB idle. Source acceptance revision f838e79c-4c45-4618-9286-ac7902009527 (verified export b3a01723-6c59-4a34-9eda-a7bc231cef66). Native verification pending; container images remain on previous verified runtime.

### Slices 3b–3d — Verified long-form media preparation

Maintainer verified at b91617e on 2026-12-01.

- Focused tests: 14/14 across two files (236ms).
- Full regression: 530/530 Vitest across 56 files (4.17s).
- Formatting, lint, typecheck, builds and diff checks passed.
- Fixed educational fixture: 1343 words, 26 scenes,
  600-second planned duration, 1080p at 30 fps.
- Kokoro af_sarah, speed 1, real Whisper alignment.
- All 26 speech and caption cache accesses were misses.
- Media job completed on attempt one.
- Queue wait: 11ms.
- Media submission to completion: 141.256s.
- Sampled elapsed: 141.312s.
- Actual narration: 508963ms.
- Frozen timeline: 15458 frames, 515.266667s.
- Duration within the required 480–720 second range.
- 26 verified audio assets, 24431024 bytes.
- 195 caption cues.
- 138 resource samples, zero sampling failures.
- Peak process-tree RSS: 1193377792 bytes.
- Peak simultaneous combined RSS: 1226784768 bytes.
- Peak sampled process CPU: 493.2%.
- Workspace data increased from 99528 to 123536 KiB.
- Host swap used decreased from 10752 to 10664 MiB.
- No additional host swap-outs during preparation.
- Production row count comparison passed.

Project ID:
7f70b252-a4cb-4cbf-96b1-1c13817943e8

Prepared revision ID:
732723d2-2252-4098-a5ba-65b2c98140f5

Media job ID:
e7081933-5f96-4462-90dc-4495453883fe

Frozen manifest ID:
97feb282-0b5a-4f3d-97c7-d348368b8060

Fixture SHA-256:
eeba4716125a9f72eed59b7cdbc8d056f6d84ed5f313b91e151ad4c7601c9c8d

Canonical manifest SHA-256:
fa7c1eafc63f4ec34d187dba13ab815cc968b7e552e08c0d8e33fbb577877d99

Derived deadlines:

- Render: 1974960ms.
- Decode: 309160ms.
- Supervised renderer: 2364120ms.

Duration gate passed without padding, truncation or
speech-speed adjustments. Preserve the approved
revision, manifest and original media assets.
No render job submitted yet.

This verifies real long-form media preparation,
not long-form AI generation or completed video
rendering. Production generation remains capped
at 120 seconds.

## Slice 3e — Real long-form render

The prepared revision 732723d2-2252-4098-a5ba-65b2c98140f5 passed the measured duration gate (15458 frames, 515.266667 seconds), was independently confirmed approved with no render or export, and production counts remained unchanged at maintainer commit 94fb5a1. The render-long-benchmark entry point requires explicit revision ID, manifest ID, canonical SHA-256 and --render. It checks the native test database identity and idle status, fixed fixture provenance/content/theme/format, completed media, unused render stage, measured duration and all 26 registered audio assets before submitting. It requires concurrency 1. No media or storyboard changes are made.

The runner submits a single-attempt normal render job with the expected manifest ID fence and executes the existing project-scoped durable worker and production render handler. The existing independent watchdog, full worker audiovisual decode, publication transaction and artifact bounds are retained. For this fixture the outer test abort budget is 2793280 ms (2364120 supervised render + 309160 independent decode + 120000 overhead). A periodic elapsed-time message every 30 seconds indicates runner activity and last coarse progress only, not a frame count, a heartbeat guarantee or a completion estimate. No automatic resubmission; inspect existing job status if interrupted. The preflight assumes exclusive use of the test DB and shared local storage, not a hostile concurrent operator.

After completion, verify job events and queue timing, immutable frozen identity, registered export metadata, video format/frame count and all eight on-disk fingerprints. Render-only sampling includes worker verification and publication. A successful result records benchmark.long.render.result status verified and benchmark.summary status measured. Full manual playback and separate host decode, reconciliation and production row count comparison remain required. This is native downstream rendering of a fixed storyboard, not proof of long-form AI generation or a user-facing workflow above the 120-second generation cap. The prior hardened Docker images do not contain the extended deadlines; rebuild and verify later. No new dependencies, migrations, production runtime changes or additional unit tests in this test-runner slice; full static and existing 530-test regression required.

Run with production Studio and worker stopped, PostgreSQL healthy, no concurrent test workers, Ollama model unloaded, sufficient disk, lid open and idle sleep prevented. Preserve the existing prepared revision and do not resubmit if an existing render job is present.

### Slices 3e–3f — Verified native long-form export

Maintainer verified at 060847a on 2026-12-01.

- Full regression: 530/530 Vitest across 56 files (4.24s).
- Formatting, lint, typecheck, builds and diff checks passed.
- Native Apple M4, ARM64, 16 GiB unified memory.
- Render concurrency: 1.
- Render job completed on attempt one.
- Queue wait: 15ms.
- Renderer elapsed: 822771ms.
- Render submission to completion: 826733ms.
- Sampled elapsed: 826829ms.
- Combined media and render job time: 967989ms.
- Output: 15458 frames, 1920x1080, 30 fps.
- H.264 video duration: 515.266667s.
- Stereo AAC, 48 kHz, duration 515.285s.
- Render throughput: approximately 18.79 fps.
- Decoded audio peak: -5.4 dBFS.
- MP4: 29763589 bytes.
- Complete export package: 29944814 bytes.
- Resource samples: 807, zero sampling failures.
- Peak process-tree RSS: 1417527296 bytes.
- Peak simultaneous combined RSS: 1435893760 bytes.
- Peak sampled process CPU: 832.4%.
- Maximum process count: 14.
- Workspace data increased from 123536 to 153596 KiB.
- Host swap used decreased from 10125.19 to 9973.19 MiB.
- No additional host swap-outs during rendering.
- Ollama model release status: not-loaded.
- Reconciliation reported zero additional cleanups.
- All eight registered export fingerprints verified.
- Independent MP4 checksum matched.
- Independent full FFmpeg audiovisual decode passed.
- Approved revision and frozen manifest preserved.
- Production database row counts unchanged.
- All six manual audiovisual checks passed:
  complete playback, uninterrupted narration,
  caption synchronization, all 26 scene transitions,
  no clipping or blank frames, synchronized ending.

Render job ID:
77dfadaa-a966-4ac4-91b6-4bf82728bef7

Export ID:
53d7ba7e-72a7-4b5f-9cb7-960893befdbf

Canonical manifest SHA-256:
fa7c1eafc63f4ec34d187dba13ab815cc968b7e552e08c0d8e33fbb577877d99

MP4 SHA-256:
793a0a502e67716a8cd474c0b5adde3c9f1fc5d837836b30acef66eb37da1cc1

Long-form native downstream production acceptance passed.

The render completed within the previous 900-second
renderer deadline, so execution beyond that limit
has not yet been demonstrated in a real workload.

This verifies a fixed 8m35s narrated project, not
arbitrary long-form AI generation, every supported
visual workload or updated container performance.

Retain concurrency 1 pending controlled tuning.
Preserve the frozen manifest, assets and export for
repeatable benchmark comparisons.

## Slice 4a — Warm-cache media comparison

The native long-form export passed independent full decode, eight fingerprints, six playback checks and production row count comparison (maintainer commit 511dcae). Use the same approved long fixture within the same test project to measure the existing project-scoped speech and caption caches. Cold reference: 141256 ms submission to completion, 26 speech misses, 26 caption misses, 24431024 bytes of audio, 15458 frames, 195 cues.

The existing preparation runner now accepts the optional explicit arguments --warm-cache followed by the expected canonical source manifest SHA-256, after --approve-fixture. Use the completed long revision 732723d2-2252-4098-a5ba-65b2c98140f5 and hash fa7c1eafc63f4ec34d187dba13ab815cc968b7e552e08c0d8e33fbb577877d99. It verifies source provenance, unchanged fixture/voice settings, published snapshot identity, registered audio and frozen hash before forking. No cache invalidation, deletion, production job or render submission. The new approved revision must reproduce the complete original manifest content with only its revision and manifest IDs replaced; the original frozen record must remain unchanged. A mismatch fails verification and preserves the new test revision for diagnosis. Inspect the 26 media.cache events for both hits independently; identical output alone is not proof of cache hits. Verify the source export fingerprints and production row counts again afterward. The media-only timing and resource sampler is unchanged. No runtime changes, dependencies, migrations or new tests; existing 530-test regression and actual warm run pending.

## Slice 4b — Controlled concurrency protocol

Reuse the existing render-benchmark runner and 619-frame source export 71b0b91e-ac82-46be-bbd9-4aa018101239. It creates private nonpublished trial directories and verifies all output files and original source fingerprints. Set FRAMEPILOT_RENDER_CONCURRENCY per trial (1, 2, 4), keep other settings fixed and run sequentially, with production application services stopped and Ollama unloaded. This changes browser rendering concurrency, not worker-job concurrency. Collect three complete measured trials per tested level, interleaved when practical to reduce order effects; stop escalation if errors, significant host memory pressure or sustained swap activity arise. Compare medians and ranges of renderer elapsed time, verified elapsed time and observed RSS, along with host vm_stat/swap and memory pressure observations. Check decoded outputs and deterministic sidecar fingerprints; record MP4 checksum differences rather than assuming byte identity. No performance recommendation from one fast trial. Confirm a candidate on the long source export only if short trials justify the cost. Retain concurrency 1 unless a verified improvement without unacceptable resource pressure supports changing it. Container runtime rebuild and verification remain separate.

### Slice 4a — Verified warm-cache benchmark

Maintainer verified at 99b7952 on 2026-12-01.

- Full regression: 530/530 Vitest across 56 files (4.15s).
- Formatting, lint, typecheck, builds and diff checks passed.
- Identical 26-scene long-form fixture and narration settings.
- Speech cache hits: 26/26.
- Caption cache hits: 26/26.
- All 26 original audio assets reused.
- Media job completed on attempt one.
- Queue wait: 7ms.
- Media submission to completion: 985ms.
- Sampled elapsed: 1035ms.
- Cold reference: 141256ms.
- Media preparation speedup: approximately 143.4x.
- Processing time reduction: approximately 99.30%.
- Peak sampled process-tree RSS: 157433856 bytes.
- Peak simultaneous combined RSS: 178864128 bytes.
- Two resource samples, zero sampling failures.
- Workspace data remained unchanged at 153596 KiB.
- Host swap usage unchanged at 9773.19 MiB.
- No additional host swap-outs.
- Identical narration duration, 15458 timeline frames,
  195 caption cues and 24431024 bytes of audio assets.
- Manifest content identical except revision and manifest IDs.
- Original frozen manifest preserved.
- Original eight export fingerprints verified.
- Production database row counts unchanged.
- No render job submitted.

Warm-cache revision ID:
9b20cea7-35bc-4cab-ad75-797f42c72a7e

Media job ID:
688e94d4-3750-48af-9c10-5ee6e127d5cc

Frozen manifest ID:
c549bac2-f7ac-4fb1-8b68-0ba7fb57d9a2

Canonical manifest SHA-256:
5403aebc91b4bd6f54b68bb7d65bf2f1bb17d42e86559d9a734b7dbf5a9f6aed

Full warm-cache reuse verified. Only two resource samples
were collected, so the sampled RSS peak is not an exact
maximum. This is a single full-hit comparison, not a
general cache performance guarantee.

Retain the existing cache architecture.
Proceed to controlled rendering concurrency experiments.

### Slices 4b–4e — Verified concurrency experiments

Maintainer verified on 2026-12-01 at 1df88e0. Native Apple M4, 10 logical CPUs, ARM64, 16 GiB unified memory, Node 22.15.1. Same verified 619-frame source export 71b0b91e-ac82-46be-bbd9-4aa018101239, canonical manifest hash bdd674469b0ad31d1c5fc2394e41f8d643eba211a8aaf8ba7e8f32d7d6477df6, H.264 1080p30, AAC stereo 48 kHz. Production Studio and Worker stopped; PostgreSQL healthy; Ollama model unloaded. Sequential unique nonpublished replay directories, no cache deletion or worker-job concurrency changes.

Initial host state after 7.5 days uptime:

- Concurrency one renderer elapsed: 35.792, 35.562, 35.658s; median 35.658s. Verified elapsed: 36.291, 36.095, 36.144s. Observed peak tree RSS 1.412, 1.279, 1.295 GiB. 108 samples, zero failures, zero additional swap-outs.
- Concurrency two first trial: 20.329s render, 20.828s verified elapsed, 1.435 GiB sampled peak tree RSS; 21 samples, zero failures. Output verified and identical to source. Host swap used 9131.88 MiB before and 9246.00 MiB after. Additional 282.125 MiB host swap-outs exceeded the experimental 256 MiB per-trial safeguard. Stopped the series before escalation; this was not an application failure.
- Restarted macOS to clear accumulated swap. Docker restarted with healthy PostgreSQL, production application services stopped and Ollama unloaded. Host swap and cumulative swap-ins/outs were zero. Disk availability increased to 56 GiB. Do not attribute host-wide swap activity or reclaimed disk solely to FramePilot.

Post-restart series 1, 2, 2, 1, 1, 2 (10-second intervals):

- Concurrency one render seconds: 35.852, 35.244, 35.214. Median 35.244s, range 35.214–35.852s; 17.56 fps. Median verified elapsed 35.729s. Median observed peak tree RSS 1.571 GiB, maximum 1.573 GiB.
- Concurrency two render seconds: 19.871, 20.028, 19.451. Median 19.871s, range 19.451–20.028s; 31.15 fps. Median verified elapsed 20.347s. Median observed peak tree RSS 1.774 GiB, maximum 1.800 GiB.
- 167 resource samples, zero failures, zero additional host swap-ins or swap-outs. Concurrency two reduced median render time by 43.62% (1.774x throughput).

Post-restart series 4, 2, 4, 2, 4 (10-second intervals):

- Concurrency four render seconds: 12.358, 12.159, 12.106. Median 12.159s, range 12.106–12.358s; 50.91 fps. Median verified elapsed 12.634s. Median observed peak tree RSS 2.180 GiB, maximum 2.186 GiB.
- Interleaved concurrency-two controls: 19.832 and 19.798s, median 19.815s, median verified elapsed 20.2905s, median observed peak tree RSS 1.788 GiB.
- 79 resource samples, zero failures, zero additional host swap-ins or swap-outs. Concurrency four reduced median render time by 38.64% versus the interleaved two controls (1.630x throughput), and 65.50% versus the earlier post-restart concurrency-one median (2.899x throughput).

All 15 short trials including the interrupted series' completed trial passed full export verification, deterministic manifest/props/caption fingerprints and source fingerprint checks. Each replay MP4 was byte-identical to the source (1139276 bytes, SHA-256 cf914ece7abb27aa4b67bce1d67a20b00fb19ba0eb73ccb752ec0c10235496bf). The independent safeguard stopped after a completed render. It is an experimental stop threshold, not a production limit or guarantee of memory safety. Post-restart series were interleaved but not randomized or thermally controlled; the earlier host memory incident is not proof of causal attribution.

#### Sustained native long-form replay

Source export 53d7ba7e-72a7-4b5f-9cb7-960893befdbf, canonical manifest SHA-256 fa7c1eafc63f4ec34d187dba13ab815cc968b7e552e08c0d8e33fbb577877d99. Replay trial 4e72057e-8e90-4879-a7fa-95adc83e10bb, concurrency four.

- 15458 frames, 26 scenes, 515.266667s video, H.264 1920x1080 at 30 fps, stereo AAC 48 kHz 515.285s.
- Renderer elapsed 251982ms; sampled elapsed including verification 256138ms; throughput 61.35 fps.
- Historical concurrency-one renderer elapsed 822771ms; observed 3.265x speedup and 69.37% lower renderer time. Different host state and durable-worker versus replay execution mean this is not a fully controlled sustained scaling comparison.
- 250 resource samples (247 render, three other), zero failures. Peak sampled tree RSS 2075607040 bytes (1.933 GiB); simultaneous combined RSS 2146680832 bytes (1.999 GiB). Peak sampled tree CPU 819.5% overall, 797.1% during render phase; maximum 16 tree processes.
- Host swap allocation, swap-ins and swap-outs remained zero. Reported system-wide memory free percentage 54% before and after. Workspace data increased from 170196 to 199528 KiB (28.64 MiB).
- Verified output: 29763589-byte MP4, 29944814-byte package, decoded peak -5.4 dBFS. MP4 byte-identical to source (SHA-256 793a0a502e67716a8cd474c0b5adde3c9f1fc5d837836b30acef66eb37da1cc1).
- Full decode passed; both original eight-file export fingerprints independently rechecked; production database row counts unchanged. No new registered replay export.

Recommend native concurrency four as an opt-in on the measured M4/16 GiB setup with adequate memory headroom. Fall back to two or one if resource pressure arises. Keep the universal default at one and retain a single heavy-workload slot. These results cover the tested fixtures, not arbitrary videos or simultaneous workloads; one sustained higher-concurrency replay is not a universal capacity guarantee. Updated container verification is recorded in Slice 5 below. No runtime, schema or dependency changes in Slices 4b–4e.

## Slice 5 — Rebuilt container and deployed runtime acceptance

Maintainer verified at 308110a on 2026-12-01. Docker engine 29.10.1; ARM64 Linux VM 10 logical CPUs and 8319438848 bytes reported RAM. Node 22.23.5, pnpm 11.29.0, Debian 12, Chromium 156.0.8078.114, FFmpeg 5.1.9. Studio and Worker non-root, npm/npx and Kokoro virtualenv pip removed. Python dependency check and Kokoro import passed. Transitive Python packages not fully pinned. Three nonfatal Turbopack tracing warnings persist.

- Studio image index sha256:1a26013dba2ff2f3571c42fbd558502637cd4a55ea40b077c7944dc0d09fdd39; platform config sha256:d2b9d328486d81c542a940b4a3dc470a54e48e8344de6c65976fdeba82624d55.
- Worker image index sha256:8e0bca93110e011a23f98eb9405d16d93b7fcee84b495157f2a5f3ac8f36a26b; platform config sha256:f2fd5afa4cf3ff67694f15c1862369fd1c0791d0f1b0cfe325049f5c19f34944.
- Scout 1.28.0 reports zero fixable critical/high on each; unfiltered 4 critical/95 high Studio, 4 critical/96 high Worker, both B 78%, 5/7 policies. Licensing and required attestation policy failures remain. FP-053 remains open.

### Long-form container replay

Use the already verified long source export and hash from Slice 4e. Run only on a trusted local machine with no active production jobs, application services stopped, existing healthy PostgreSQL, model files installed, native Ollama unloaded, test database initialized and sufficient host memory/disk. No read-write code mounts or published ports; do not persist the Compose test opt-in.

```bash
(
  set -e
  set -o pipefail
  umask 077
  mkdir -p tmp/benchmarks
  log_dir=$(mktemp -d tmp/benchmarks/long-container-XXXXXXXX)
  { vm_stat; sysctl vm.swapusage; memory_pressure -Q; df -h data; du -sk data; } > "$log_dir/before.txt"
  caffeinate -i docker compose --profile worker run --rm --no-deps -T \
    -e FRAMEPILOT_ALLOW_COMPOSE_TEST_DB=1 \
    -e FRAMEPILOT_ALLOW_REMOTE_OLLAMA=0 \
    -e FRAMEPILOT_RENDER_CONCURRENCY=1 \
    worker sh -ec '
      status=0
      node --import tsx src/render-benchmark.ts \
        53d7ba7e-72a7-4b5f-9cb7-960893befdbf \
        fa7c1eafc63f4ec34d187dba13ab815cc968b7e552e08c0d8e33fbb577877d99 \
        || status=$?
      for name in memory.max memory.current memory.peak memory.events; do
        if test -r "/sys/fs/cgroup/$name"; then
          echo "$name"
          cat "/sys/fs/cgroup/$name"
        fi
      done
      exit "$status"
    ' 2>&1 | tee "$log_dir/render.log"
  { vm_stat; sysctl vm.swapusage; memory_pressure -Q; df -h data; du -sk data; } > "$log_dir/after.txt"
)
```

Actual trial e74a3269-7372-48a0-b368-fc2439c89656:

- Renderer 1086213ms (14.23 fps), sampled elapsed 1091785ms; 15458 frames, H.264 1080p30, 515.266667s video, AAC stereo 48 kHz 515.285s. Actual render exceeded old 900000ms budget; updated limits 1974960ms render, 309160ms decode, 2364120ms supervisor confirmed by runtime import. This validates extended renderer time through the replay path, not a long durable container queue lease test.
- 1082 samples (1078 render, four other), zero failures. Peak sampled tree RSS 3241721856 bytes (3.019 GiB); cgroup peak 3269373952 bytes (3.045 GiB) of 6442450944 bytes (6 GiB); all reported memory.events counters zero.
- Host swap used 6982.81 to 3772.62 MiB; swap-outs increased 51107 pages (798.55 MiB), swap-ins increased 248311 pages (3879.86 MiB), 16 KiB pages. Memory free percentage 52% to 43%. Host-wide, not attributable solely to FramePilot; falling allocated swap does not mean no swapping. The short-series experimental swap threshold would have been exceeded; do not escalate Docker concurrency.
- Workspace data 199528 to 228824 KiB (+28.61 MiB); host available disk 36 to 38 GiB. Container virtual filesystem disk metrics are not host free space.
- MP4 29727757 bytes, SHA-256 34afdc7dbe3164d37c6155d98dc9c859f6bfe656eba52b211ec26b519f2abea4, package 29909001 bytes, decoded peak -5.4 dBFS. Manifest, props and captions matched original; MP4 differs across runtime environments. Independent host checksum and restricted-format full decode passed; maintainer passed all six manual playback checks. Both original eight-file fingerprint sets and production row counts verified.
- Historical native C1 822.771s, native C4 251.982s, container C1 1086.213s. Not a controlled runtime-overhead estimate.

### Fresh integrated container workflow

Build Studio inside the disposable Worker (the separate production Studio image contains compiled output). Use the same preflight as above with the host model endpoint reachable. Run with `caffeinate -i docker compose --profile worker run --rm --no-deps -T -e FRAMEPILOT_ALLOW_COMPOSE_TEST_DB=1 -e FRAMEPILOT_ALLOW_REMOTE_OLLAMA=0 -e FRAMEPILOT_RENDER_CONCURRENCY=1 -e FRAMEPILOT_INFERENCE_CONCURRENCY=1 -e FRAMEPILOT_BENCHMARK=1 worker sh -ec 'cd /app; pnpm --filter @framepilot/studio build; pnpm --filter @framepilot/studio api:acceptance'`; capture cgroup metrics before removal and private logs as in the replay protocol.

- Fresh test project 61a07ec6-3635-450b-9dd5-6d3651a0f448, revision 0753cc18-b16c-4e4e-9698-d3c77a5db9c5, manifest 00aba636-687d-4099-8c7c-14566429bdf2, canonical hash 11b2c368bbd41f7710e7d16b5624298c92da401f436ae3815466d9395c2953b7.
- Generation 33907ms (273 queue, 33634 claim); media 11275ms (181 queue, 11094 claim); render job 48387ms (137 queue, 48250 claim). All attempt one. Three speech and three caption misses; 900290 bytes audio. Measured workflow 96757ms (excludes Studio build), 96 samples, zero failures.
- Peak sampled tree RSS 3473403904 bytes; cgroup peak 3502112768 bytes (3.262 GiB, includes build), limit 6 GiB, memory events all zero. Host Ollama not visible to container sampler.
- Export 977a960f-3689-4deb-b877-5bc50bc076a1; 578 frames, 19.266667s video, H.264 1080p30, AAC stereo 48 kHz 19.285s; renderer 47592ms. MP4 1082827 bytes, SHA-256 c1b1be0445a6fdca30b5928e1848981b88f93e9cad64a3cd19766770555f6ca5; decoded peak -6.3 dBFS; package 1095399 bytes.
- All HTTP acceptance assertions passed including cancellation, invalid requests, stale edits, immutability, worker/Studio restart, three assets, eight files and range readback. Independent host decode passed, reconciliation cleaned one retired attempt, all eight published file fingerprints reverified. Production counts unchanged.

### Deployed local runtime

No active production jobs; recreated Studio and Worker with no build and no dependency recreation. PostgreSQL container identity preserved. Both new image IDs verified, non-root, Studio 2 GiB and Worker 6 GiB, json-file logging 10m/3 files, concurrency one, remote Ollama/test DB opt-ins off, local port 3000 and PostgreSQL port 5433 only, worker ready. Health HTTP 200 ready with ten checks; local project listing 200, foreign Origin/Host and cross-site 403, isolated test export 404. Historical production export c81c0db9-cf96-4531-b74e-605134301504 MP4/SRT/VTT matched HTTP bytes, registered hashes, local bytes and pre-recreation checksums (2002581/965/943 bytes). Production row counts matched baseline, clean working tree. Counts do not prove complete field equality.

## Final hardware and operating guidance

| Workload / environment                  | Measured result                                                    |
| --------------------------------------- | ------------------------------------------------------------------ |
| Native short workflow, qwen3:4b         | 84.893s, 619 frames, 3.29 GiB simultaneous sampled tree/Ollama RSS |
| Native short replay, concurrency 1/2/4  | Median 35.244/19.871/12.159s after restart                         |
| Native prepared long media, cold / warm | 141.256s / 0.985s, 26 scenes, full cache hit on warm run           |
| Native long render, C1 / C4             | 822.771s / 251.982s, historical comparison                         |
| Docker long replay, C1                  | 1086.213s, 3.045 GiB cgroup peak, no OOM                           |
| Docker fresh short workflow, C1         | 96.757s, 578 frames, no OOM                                        |

Tested workstation: Apple M4, 16 GiB unified memory. Native is preferred for creator rendering on this machine; opt in per process using FRAMEPILOT_RENDER_CONCURRENCY=4 only with sufficient memory headroom. Fall back to two or one under pressure. Keep default one and one heavy job at a time; retain Compose 2 GiB Studio, 6 GiB Worker, 1 GiB shared memory and inference concurrency one. Do not extrapolate Docker concurrency four from native results. Larger memory configurations may provide additional headroom but were not benchmarked; minimum supported RAM, other CPU architectures, GPU acceleration and arbitrary larger models are not certified.

Keep host awake, monitor Activity Monitor, host swap and host df/du rather than relying solely on container diagnostics. Do not interpret low OS free memory alone as exhaustion. The deployed Studio reported 10555.8 GiB virtual filesystem free and 7.7 GiB VM memory, not physical host capacity. FP-054 tracks clearer diagnostics. Host storage must accommodate models, container layers, immutable source assets, backups and trial outputs; no measured universal disk minimum or automatic retention guarantee. Stop escalation on sustained pressure, preserve diagnostic evidence and use explicit normal retry/reconciliation rather than resetting data or weakening queue leases.

Long-form acceptance used a fixed reviewed 26-scene fixture; it does not demonstrate one-shot 8–12 minute AI generation, arbitrary scene complexity or editorial accuracy. The production generation duration cap remains 120 seconds. Cache gains represent one complete-hit workload, not partial invalidation performance. No exact physical peak memory or thermal control; cross-platform MP4 equality not required. The initial completed C2 run breached the experimental host swap guard and the subsequent restart removed that observed issue in short native trials. All measured long outputs passed; longer container replay validated the new deadline, while the actual durable container workflow was short. Maintain local trusted-user scope and resolve FP-034, FP-053, FP-054 and FP-035 before release qualification.

FP-033 completed on 2026-12-01. Last source regression 530/530 Vitest across 56 files, format/lint/typecheck/build passed; later work was measurements and documentation. No production default, schema or dependency changes after Slice 3 deadline policy. Final documentation review remains the maintainer's local format/diff gate.
