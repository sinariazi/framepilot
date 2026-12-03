# Optional ComfyUI illustration provider (FP-036)

Status: 2026-12-03, Slice 1 architecture and API audit. No provider implementation, installation, model download, live image generation or deployment qualification yet.

## Existing contracts

- `packages/media/src/types.ts`: ImageProvider accepts prompt, width, height, seed and optional AbortSignal and returns image bytes and a typed description. No image provider is implemented.
- `packages/media/src/store.ts`: LocalAssetStore assigns UUIDs, checks signatures, caps assets at 64 MiB, atomically publishes local files and verifies hashes on read. Signature checks are not image decoding.
- `packages/schemas/src/media.ts`: image assets already support PNG/JPEG/WebP, dimensions and basic provenance (source, provider and optional license).
- `packages/schemas/src/manifest.ts`: frozen manifests already reference known assets by ID. The scene schema and registry currently support typography, stick figure, diagram, line chart and bar chart, not image illustration. Storing an image alone does not make it appear in preview or export.
- `packages/runtime/src/config.ts`: existing explicit Ollama origin policy illustrates the local trust boundary. Do not reuse the remote Ollama opt-in for image generation.
- `apps/worker/src/artifact-cache.ts`: existing speech/caption caching is not an image cache. Any reuse must verify image bytes and exact generation inputs.

## First supported scope (proposed)

Run a separately installed ComfyUI service natively on the Apple Silicon workstation. Keep the existing Studio/Worker/PostgreSQL images and SVG-only workflow unchanged. No mandatory cloud, custom nodes, remote provider, Python dependency inside FramePilot or new database migration in the initial adapter slice. Do not add a default checkpoint or download a model automatically.

The official [server routes](https://docs.comfy.org/development/comfyui-server/comms_routes) document prompt submission, per-prompt history and image retrieval. The [desktop installation guide](https://docs.comfy.org/installation/desktop/overview) includes native Apple Silicon support; that does not establish acceptable generation performance or resource headroom on this host. See the [API workflow example](https://github.com/Comfy-Org/ComfyUI/blob/master/script_examples/basic_api_example.py) for the execution graph format (not the UI graph format).

Prefer a small, repository-owned, reviewed built-in text-to-image workflow with a single explicitly selected local checkpoint. Construct a fresh graph for each request with bounded text, size, seed and fixed sampler settings; do not execute arbitrary AI-generated workflows or allow arbitrary node injection. Exact model selection depends on installed inventory, license and host measurements. Start at a conservative illustration resolution (proposed 512x512), batch one, one heavy workload at a time. This is a proposed test scope, not a measured minimum or model recommendation.

## Provider and trust boundaries

1. Explicit configuration only; absent configuration keeps the provider disabled. Initial native transport must use an HTTP loopback origin with no credentials, query, fragment or path. Do not follow redirects. No remote or Docker host-bridge support in the first adapter slice.
2. Submit one reviewed graph to the configured endpoint using POST /prompt. Validate the returned prompt identifier. Poll only that identifier via GET /history/{prompt_id} with a total deadline, bounded response bodies and caller cancellation. Read only the single expected output node. Never automatically resubmit an ambiguous or timed-out prompt; remote execution may continue after local cancellation.
3. Retrieve the expected PNG through GET /view using validated filename, output type and subfolder parameters. Reject arbitrary URLs, paths, traversal, unexpected output counts, oversized bodies and invalid or mismatched dimensions. Decode/probe the actual image with a bounded trusted local validation path before storing; do not treat PNG signatures as proof of decodability.
4. Preserve verified bytes through LocalAssetStore. Record source as generated and provider as ComfyUI. Record checkpoint identity/digest where verifiable, workflow version/hash, prompt hash, seed, dimensions, settings and declared license in a private generation evidence record. Do not infer model rights from a checkpoint filename. Existing provenance fields cannot hold all reproducibility metadata; decide a durable representation before production integration.
5. Expose sanitized actionable failures (unavailable, rejected, timeout, aborted, invalid response/output) without leaking prompts, filesystem paths or arbitrary upstream errors. Do not call server-wide interrupt, queue clear or model-free operations from shared workflows.
6. Only attach an image through an explicit reviewed scene/manifest path in a later slice. Preserve immutable approved manifests and existing SVG scenes; failed/disabled image generation must leave a usable SVG fallback, not silently rewrite narration or fabricate asset references. Render must consume verified local asset bytes, not make HTTP requests to ComfyUI.

The configured service, installed nodes, model files and OS user remain trusted. Loopback is not proof of offline execution. Do not use cloud/API nodes, unreviewed custom nodes or untrusted media. Any later container-to-host bridge or new image requires a separate security and runtime assessment.

## Acceptance sequence

- Slice 1: repository/API audit and read-only host inventory. Check actual disk, memory pressure, swap, Docker resources, idle jobs and local ComfyUI installation/listener status. Do not install or launch anything during inventory.
- Slice 2: implement the bounded opt-in native adapter and tests for endpoint/configuration, graph, response limits, error/cancellation paths and PNG validation. CI with mocked HTTP only; no external model jobs.
- Slice 3: explicitly review model license, identity and capacity before one real local illustration generation. Persist to an ignored isolated data directory, reopen and verify image dimensions, bytes, SHA-256 and provenance; record elapsed time and host memory/swap observations. Verify fallback with the provider disabled/unavailable. No production project or queue writes.
- Slice 4: if needed to make the illustration usable in a video, design the smallest typed scene/manifest integration with existing renderer and asset-store contracts. Exercise preview/export and fallback in both orientations; old manifests and historic exports must remain valid. No change to core render contract without explicit review.

FP-036 remains in progress until real local generation produces a reusable verified illustration and the SVG-only workflow remains usable without the service. Existing private-local approval and FP-055 distribution restrictions remain in force. No image generation capability or model license clearance is claimed by this audit.

## Slice 2a — Bounded workflow construction (2026-12-03)

Maintainer host inventory at f639b55: Apple M4 ARM64, 16 GiB unified memory, 34 GiB disk available (83% utilization), 8959 MiB swap used of 10240 MiB allocated, memory_pressure reported 37% system-wide free percentage. Snapshot does not prove active memory pressure or image-generation feasibility. Three production services running, no loaded Ollama model, all 83 jobs terminal (71 completed, seven failed, five cancelled). ComfyUI not detected at checked locations or port 8188; uv available. No installation or model download performed. Keep one heavy workload at a time; model selection and actual measured generation remain pending.

Added `packages/media/src/comfy-workflow.ts` with explicit canonical HTTP loopback origin, single local safetensors checkpoint filename, bounded deadline, 2000-character prompt, safe integer seed, dimensions 256–768 divisible by 64 and fixed batch-one seven-node SD-style graph. The selected checkpoint must be compatible with the reviewed graph; no model is selected by default. Fixed 20-step Euler/normal sampler and CFG 7 are initial test settings, not measured optimal settings. Four test cases cover local configuration, bounds, fresh graph construction and prompt-as-data. Transport, history/output parsing, PNG decoding, persistence and fallback integration remain unimplemented. Source checks pending. No new dependencies, runtime changes or inference executed.

## Slice 2b — Bounded native HTTP transport (2026-12-03)

Slice 2a maintainer verification at 55129be after Prettier correction: 4/4 focused and 563/563 full Vitest (59 files, 4.42 s), lint, typecheck, formatting and unchanged production identities. CI run 47082345695 failed at formatting before remaining checks; exact local correction synchronized with this slice. No runtime change.

Added internal ComfyTransport with one POST, UUID-scoped history polling, explicit successful completion, a single expected SaveImage output, constrained generated filename, empty subfolder and output type, redirect rejection, 1 MiB JSON and 8 MiB image body bounds, total deadline and caller cancellation. No automatic retries or server-wide cancellation. Sanitized failures do not establish whether an ambiguous submission executed. Tests exercise mocked responses only. Returned PNG bytes are explicitly unvalidated; this is not yet an ImageProvider, asset publication or renderer integration. Trusted decoding and dimension validation remain mandatory before exposing a provider. No live service or model invoked. Source verification pending.

## Slice 2c — Illustration PNG validation (2026-12-03)

Maintainer transport acceptance at d40dd2b after two Prettier corrections: 13/13 focused, 572/572 full Vitest (60 files, 4.17 s), lint, typecheck, formatting and unchanged production identities. CI run 47084586312 failed at formatting before remaining checks; exact corrections included here.

Added narrow PNG validation for the initial 256–768 pixel, batch-one workflow: 8-bit non-interlaced RGB/RGBA only, bounded chunks and total input, exact dimensions, CRC checks, contiguous IDAT, bounded inflated scanline size and filter values, no animation, alternate transparency, unknown critical chunks or trailing data. Ancillary metadata (including embedded ComfyUI prompt/workflow text) is discarded without decoding. The sanitized PNG must also decode to exactly one expected RGBA frame using the existing FFmpeg executable, a private temporary directory, forced PNG demuxer, local input protocol, bounded pixels/output/time and cancellation. This is intentionally a narrow supported format, not a general PNG importer. Stripping color metadata can affect appearance for some inputs. Eight unit tests cover structure, bounds, metadata removal and decoder failure/cancellation. Run the independent real decoder smoke with `pnpm --filter @framepilot/media exec tsx src/png-validation-smoke.ts` (six synthetic RGB/RGBA fixtures at 256, 512 and 768). No ComfyUI model invoked, no asset publication, no new dependencies. Full provider, generation provenance, real local compatibility and rendering remain pending. Source and smoke verification pending.
