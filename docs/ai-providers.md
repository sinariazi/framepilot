# FP-061 — Selectable AI providers

## Current execution policy (FP-060)

New Studio queue submissions use local Ollama. GPT-5 mini, GPT-OSS 120B and GPT-5.2 are the only hosted models allowed for private editorial direction; each run requires an explicit model, verified rates and a fresh budget grant. GPT-5.2 is the candidate for demanding reference work. These are intended roles, not creative or account-access qualifications.

Use the [reusable-reference preflight and grant workflow](semantic-visual-planning.md#reusable-visual-sequences-and-reference-qualification). Historical provider selections, immutable profiles and usage ledgers still decode, but cannot authorize inference or resume a paid run. The old Qwen4 queue, Sol, DeepSeek and legacy paid pilot flags are retired.

The qualification records below describe the historical FP-061 surface. Commands, environment flags and suggestions in those records are not enabled execution paths today.

## Initial provider qualification

Ollama remains the only production generation provider until the
durable selection and budget integration is qualified. The shared
provider factory accepts the existing local runtime configuration or
an explicitly authorized hosted qualification configuration.
The initial hosted adapter targets only
`alibaba/qwen4-35b-a3b` via
`https://ai-gateway.vercel.sh/v1/chat/completions`, with the
documented Alibaba upstream allowlist and redirects disabled.
It sends the existing JSON Schema and independently validates the
result with the supplied Zod contract. It does not replace a failed
model, silently remove schema constraints or automatically retry
transport failures. Model response identity must match exactly;
a remote model is an unpinned upstream revision, not a local digest.

References: [model detail](https://vercel.com/ai-gateway/models/alibaba/qwen4-35b-a3b),
[structured outputs](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions/structured-outputs),
[provider options](https://vercel.com/docs/ai-gateway/models-and-providers/provider-options).
Verify pricing, routing, account eligibility, terms and exact
structured-output/reasoning behavior before accepting this candidate.

The adapter reserves estimated nano-USD for every request before
transmitting creative data. The conservative input allowance is
the greater of 32,768 and serialized request bytes plus 4,096;
output allowance is the requested maximum, including reasoning
where counted by the provider. This is not a tokenizer or provider
billing cap. The run never refunds reservations, even on a known
successful response. Actual reported prompt/output usage is
recorded separately at configured rates. Missing usage, unknown
transport outcomes and allowance overruns block further requests.
Unknown spend is not zero. The benchmark fsyncs a private usage
journal before each call and records uncertain request counts.
Local benchmark mode requires loopback-only Ollama, records the
installed digest and verifies it again before accepting the result. There is no automatic restart or retry
of a billable benchmark. Each invocation needs explicit approval.
A provider-side limit is recommended as a separate safeguard.

## Isolated benchmark

`pnpm --filter @framepilot/ai provider:benchmark local section`
replays the next section of the checksum-verified FP-059 partial
checkpoint in tmp/fp059-generation-p7fzre9t. Both completed
sections supply read-only narrative context. The same section
generation helper and validation rules are used by the normal
documentary path. The result is a detached draft, not a checkpoint,
approval or model switch. Source evidence is never overwritten.
The optional short fixture exercises draft and selected scene
proposal using a small technical brief. No database or render
publication occurs.

Hosted mode requires `FP061_AUTHORIZE_HOSTED=1`, a server-side
`AI_GATEWAY_API_KEY`, explicitly verified input/output nano-USD
rates per token, ISO UTC price verification date within seven days
and a positive per-run budget in nano-USD (maximum one USD).
For example, one million nano-USD equals $0.001. Do not copy
credentials into logs, Git, chat, or a browser bundle. Do not run
hosted mode until terms, pricing and spending are authorized.
The actual model may not support all requested schema or reasoning
settings; any rejection is evidence rather than authorization to
weaken the contract. A successful response proves technical
generation only. Editorial review remains required.

The initial source tests exercise the fixed transport, strict
schema, cost reservation, unknown billing, model mismatch and
cancellation. Local execution is pending. No real hosted request
has been made. Production Worker/Studio selection, durable
job-level billing and hosted documentary checkpoint identity
remain intentionally disconnected until the qualification and
integration are completed. No migrations or deployment.

## Source verification at 2d9aade

All ten workspace typechecks, E2E TypeScript and lint passed.
Focused tests passed 111/111: 19 Gateway, 34 Ollama, 39 creative
generation and 19 documentary. Full regression suite passed
1,202/1,202 across 110 files. Git diff integrity and the clean
working tree passed. The four exact reported Prettier diagnostics
in documentary.ts, gateway.ts, gateway.test.ts and
provider-benchmark.ts were corrected without changing runtime
behavior or assertions. Final local formatting verification is
pending. The command stopped at the formatting gate, before
retained benchmark evidence verification or any hosted request.
No spend, production migration or deployment occurred.

## First real hosted qualification

Final formatting and eight retained FP-059 evidence checksums
passed at `ce0b23e`. The first explicitly authorized hosted
request returned HTTP 401. The adapter retained its $0.00475136
reservation, recorded one unknown outcome and stopped without
retry. Evidence: tmp/fp061-benchmark-NdBqD2.

A new AI Gateway key authenticated successfully. The next
section-three benchmark (tmp/fp061-benchmark-UJLSWV) ran for
33,966 ms and returned usage for all five requests. The uploaded
report and journal reconcile to 11,830 input tokens, 8,367 output
tokens (including 4,280 reasoning tokens), $0.00419512 estimated
usage at the operator-supplied $0.10/$0.36 per million token rates,
and $0.02523136 reserved against a $0.10 authorized budget.
Provider billing and free-credit eligibility were not independently
verified. The first script (316 words) and first repair (174 words)
failed the 177–254 range. The third thinking-mode script passed.
Both storyboard requests failed the existing character pose enum
at scene array indices three and five. There is no accepted visual
plan or editorial approval; the accepted script was not persisted
by that earlier benchmark.

The corrective benchmark retains the same section/pacing/schema
checks and initial requests. A pose-validation rejection now
explicitly lists the exact supported pose values and distinguishes
actions from poses. An opt-in third storyboard attempt uses the
existing bounded reasoning controls; enabled only in the hosted
benchmark, not the normal local path. It saves the accepted script
as a detached private evidence file before requesting visuals,
so a later visual failure does not lose that evidence. No invalid
pose is silently replaced, no model is switched, and no rejected
candidate payload is logged. Source verification and any further
real hosted calls remain pending. No production deployment.

## Hosted visual repair source verification

At `be8e394`, workspace/E2E TypeScript and lint passed, as did
114 focused tests and all 1,205 regression tests across 110 files.
The single reported Prettier diagnostic in provider-benchmark.ts
was corrected exactly without logic changes. The formatting gate
stopped the command before another hosted request. Final formatting
verification and the next authorized benchmark remain pending.
The supplied dashboard screenshot shows five prior requests,
227 average tokens/s, 4.39 s median duration, a $0 displayed cost
and a $5 free-credit indicator. Exact provider billing and credit
eligibility are not established by this rounded display.

## Persistent local credentials

Final formatting passed at `e7fe497`. The next attempt
(tmp/fp061-benchmark-c572RX) failed local credential validation
before the provider was constructed: zero elapsed milliseconds,
no generation rejections and an empty usage journal. No HTTP
request or new spend occurred. The exact credential defect was
not established. The recorded evidence manifest SHA-256 is
14113a0dd61420bb178d53dd66da32f2525898bf23da1b09594820ffcc5a7211.

Create a dedicated AI Gateway key in the Vercel dashboard and
copy the full secret at creation. Add `AI_GATEWAY_API_KEY=` followed
by the secret to the existing workspace-root `.env` file, not to
`.env.example`. The template contains an empty placeholder only.
Git and Docker build-context ignore rules already exclude the real
file. Do not overwrite other local configuration or commit the key.
Keep the file readable only by the local account (mode 0600).

The hosted benchmark reads the credential using Node's dotenv
parser, with an explicit process-environment value taking precedence.
Missing, blank, malformed or placeholder credentials fail locally
with a sanitized explanation. The credential is not added to the
shared runtime configuration, job payloads, reports or client code.
Local benchmarks do not resolve hosted credentials. Merely storing
a key does not authorize a paid call: per-invocation authorization,
price verification and budget remain mandatory process variables.
No production Compose environment or deployment is changed.

## Detached technical visual recovery

At `e7fe497`, tmp/fp061-benchmark-5VoMTT completed the script
on attempt two; the saved eight-segment HTTP request narration
contains 203 whitespace-separated words. Its three uploaded
files independently match SHA256SUMS (manifest SHA-256
5e9777bcd99960ac374b1b38b48844732362be59b5008b61ab43f7775a541120).
Five settled requests took 46,702 ms, 15,049 input tokens and
11,662 output tokens, estimated $0.00570322 at configured rates.
The last storyboard attempt used all 8,192 output tokens for
reasoning and did not finish normally. No storyboard accepted.
The script is section-specific and usable as technical evidence;
POST and response-content simplifications still require review.

The hosted-only recovered-visuals benchmark verifies all three
source files and original FP-059 checkpoint, binds the original
script/model/prompt identities, repeats script validation, then
requests one visual per segment. The fixture restricts the model
schema to semantic diagrams, comparisons, whiteboards and
typography, without changing production scene capabilities.
Each scene uses the existing domain contract, exact source ID,
original narration and original allocated duration. At most two
non-thinking requests per scene, no full-board retry; accepted
visual evidence is saved privately before proceeding. The final
board is validated again and remains detached and unapproved.
The existing hosted adapter still enforces the explicitly
authorized budget. No model switch or paid call in this commit.

The credential setup at 38e426c stopped on Prettier before
saving the key. Corrected the evident long test call formatting;
local source checks and credential setup remain pending.

## Properties-only visual recovery

At `aa022eb`, workspace/E2E typecheck and lint, 89 focused tests
and 1,214 regression tests across 111 files passed. The two exact
Prettier diagnostics were corrected. The ignored workspace .env
credential loaded successfully without printing its value. Actual
hosted visual recovery tmp/fp061-benchmark-z6iWjf retained the
original narration and accepted the first visual on attempt one
(1,807 ms). It is a horizontal semantic browser/request/server
flow with a planned 11.9-second duration. Scene two failed on array
length and missing/malformed props. All three uploaded files match
manifest SHA-256 aafc7d4df10ff9c5c1fbb55678fef7dfa528a3c8edba5d4e54350494ccc58e4e.
Three settled requests took 4,555 ms, 4,578 input and 247 output
tokens, estimated $0.00054672; no unknown outcomes or new narration.

The next detached fixture verifies the retained scene and source
hashes, exact ID, narration, model, type and planned duration.
It skips already accepted scene one. The operator-independent
fixture selection of eight visual types is explicit in the benchmark
source, not automatic production visual selection. The hosted model
now returns only properties for the selected type, without array,
ID, type or props wrapper. FramePilot supplies those fields and the
original timing/narration, then applies the full existing scene and
storyboard validation. No fallback or unchecked normalization.
At most two non-thinking attempts per remaining scene. Results
remain detached, unapproved and subject to editorial/visual review.
No deployment or new paid call; local verification pending.

## Six-scene prefix recovery after HTTP 429

At `355b887`, formatting, all workspace/E2E typechecks and lint,
90 focused tests and 1,215 regression tests across 111 files passed.
The saved API key loaded; both prior manifests verified. The actual
hosted recovery tmp/fp061-benchmark-3YhmPJ accepted five additional
scenes on first attempts. Six of eight scenes were saved; scene
seven returned HTTP 429. Five settled requests used 2,656 input
and 331 output tokens, estimated $0.00038476, with one additional
unknown outcome and $0.02408448 reserved. Elapsed 4,831 ms.
The final shell byte comparison failed on scene one's reserialized
JSON and stopped before the new manifest was created. Its semantic
equality and the new artifacts are not independently certified.
Only the terminal log was supplied for this run.

The next benchmark accepts an explicit locally sealed manifest
SHA-256 for that specific recovery directory. It verifies all eight
members, binds the recorded report and twelve journal events,
revalidates the six ordered scene contracts and checks scene one
against the original pinned scene using parsed deep equality.
The new manifest establishes integrity from the local sealing step,
not retrospective independent verification of the original bytes.
The existing source/ID/model/type/narration/duration checks apply
before any new inference. Only scenes seven and eight are requested.
A conservative 15-second spacing between HTTP calls is used only
in this detached prefix recovery, not a confirmed provider quota.
HTTP errors still block the run with uncertain spend retained;
no automatic retry, model fallback or new production integration.
No paid request or deployment occurred in this commit. Source and
live recovery verification remain pending.

## Representative hosted section accepted

At `bc95941`, formatting, AI package typecheck and lint passed.
The six-scene prefix manifest was sealed and verified locally:
`2278e96fade28aab2675746c8927eb3568217b54d410cf3385f4cf41545b89b2`.
The final recovery at tmp/fp061-benchmark-sSSg9M passed: two
new visuals on first attempts, six retained scenes unchanged,
17,550 ms including 15 seconds of spacing, 1,139 input and 118
output tokens, estimated $0.00015638, $0.00802816 reserved,
no rejection or unknown outcome. All 11 uploaded evidence
members independently match the manifest SHA-256
`ee00f14b05e225d432f96ea5aba4f9f5513e8b7484930ed37ca550fe50dfcbf8`.
All eight individual stage records equal result.stages, their data
equals the storyboard scenes, and the script, original script and
scene narration/IDs agree exactly. Eight scenes, 203 whitespace-
separated words, 112 planned seconds, three horizontal semantic
flow diagrams, two whiteboards, two typography and one comparison.
All accepted individual visual records have one attempt; previous
failed full-board and scene requests are not erased. The four runs
from the accepted script through complete visual recovery total
$0.00679108 estimated known usage; the throttled request has an
unknown outcome. Earlier independent experiments are excluded.

Technical acceptance is not editorial approval. POST semantics,
form submission/body and response-content simplifications require
correction for publication; the URL path typography is text-heavy.
The visual types were explicitly chosen for this benchmark, so
this is not qualification of automatic type selection or full
hosted documentary generation. Do not mix the local and hosted
checkpoints. The next production integration still needs durable
job selection and budget accounting, versioned provider identity,
capability gates, automatic visual planning and Studio controls.

The detached section render harness uses the exact verified hosted
storyboard, with local Kokoro and Whisper, measured timeline and
native Remotion H.264/AAC render. It writes only a new private
qualification directory under tmp, checks production fingerprints
before/after, probes and fully decodes the MP4, and retains evidence.
No database changes, language-model inference or hosted calls.
The existing flow animations are retained without new measured
choreography; this is a technical review export, not a release.
Local execution and audiovisual review remain pending.

## Actual hosted storyboard, local narrated export

At `958f822`, the detached section render passed all seven
technical gates. CLI typecheck/lint and Python syntax passed.
One reported Prettier wrapping diagnostic was corrected exactly;
no runtime logic changed. Evidence tmp/fp061-render-_ln0hoxw,
manifest SHA-256 f76cf0d239c1c5ab56050a6434cffb5d39690212b59266bf4a75f2967d1f3a84.
All manifest members verified on the host. The uploaded MP4
independently matches SHA-256
89b472dd50ed08faca3646e041508677a9e264dd669ed1b7baf9e38934fefc77.
Full video/audio decode and stream metadata independently passed:
H.264 1920x1080, 30 fps, 2,285 frames; AAC stereo 48 kHz.
Decoded peak -6.3 dBFS, mean -26.1 dBFS. Host reports thirty
caption segments, 74,354 ms actual speech and 76.1667 s video.
The planned 112 s duration exceeds actual duration by 35.83 s
(32.0% shortfall). Calibrate word targets to measured local voice,
language and speed, not silent padding, before FP-059 completion.
This sample suggests roughly 160 whitespace-counted words per
minute of video, not a universal pacing constant.

Review of 38 evenly spaced frames at 1,3,...,75 seconds covers
all eight scenes. Sampled captions and text are readable with no
obvious clipping. Horizontal semantic diagrams render in a compact
two-column arrangement rather than a full-width horizontal flow;
whiteboard and typography scenes are sparse, and visual changes
are limited. Carry layout and visual storytelling improvements
into FP-060. No continuous playback, pronunciation assessment or
independent render-props verification was performed; the render
props, outcome and new manifest were not uploaded. The detached
export is technically accepted, not editorially approved. There
is no reason to repeat this render for a formatting-only change.
No additional AI requests, migration or deployment. Proceed to
actual provider selection, durable accounting and generation
integration rather than another isolated model benchmark.

## Studio and worker integration candidate

The existing immutable generation job input now accepts optional
non-secret provider selection, with a fixed qualified hosted model,
upstream, explicitly confirmed rates and a per-job reservation limit.
The Studio selector defaults to local Ollama; a hosted submission
requires explicit data-processing/spending consent. Persisted job
selection is shown on reload. Hosted jobs have exactly one queue
attempt. The worker must be explicitly enabled by setting
FRAMEPILOT_ENABLE_HOSTED_GENERATION=1. The existing ignored .env
provides the key; Compose passes it only to the worker. A configured
credential or worker flag alone does not authorize a hosted call.

Each hosted job creates an exclusive private journal under the
configured data directory, with fsynced reservations, settlements,
unknown outcomes and accepted content. A repeated job ID cannot
create another budget. The worker checks its active database lease
and cancellation before transmission and spaces calls by 15 seconds.
A cancellation/transport failure can still have unknown billing.
Reservations are conservative estimates, not provider billing caps.
No automatic paid retry or model fallback. An explicit retry is a
new job with new authorization; it does not resume the old hosted
checkpoint. Old journals remain evidence. The database still
publishes the final storyboard atomically.

Hosted short and fresh long generation use the qualified
properties-only wire contract with deterministic type selection.
Automatic type selection and full hosted documentary generation
are not yet qualified. Hosted checkpoint identity records the
unpinned upstream and visual policy rather than a fictitious digest;
local checkpoints keep their verified digest and cannot be resumed
as hosted checkpoints. Downstream media, rewrite and choreography
operations retain existing local behavior. No production migration,
restart, deployment or new API request. Added simulated full documentary and worker reservation/replay
regressions. Source and isolated workflow qualification pending.

## Private application qualification

Run scripts/fp061-integration-qualification.py from synchronized
main after passing source checks. It uses the retained narrated
export evidence, an isolated PostgreSQL container with migrations
1–17, actual Studio on loopback port 3101, Playwright submission
and reload, and the actual production worker with a fixed
simulated Gateway transport. The real key is overridden with a
fixture value; unexpected network requests fail closed. It checks
default local selection, consent revocation on budget changes,
immutable submitted hosted configuration, one queue attempt,
fsynced reservations, successful atomic draft publication and
persisted Studio state. The original deployed containers and
production database are not modified. No paid calls are made.
Actual local execution is pending; this is not live hosted
production-path or editorial qualification.

## Accepted private integration and next gate

At `ad1fec9`, formatting, workspace/E2E TypeScript, lint and all 1,232 regression tests (113 files) passed. Private Studio/worker qualification passed 8/8 at the same commit: actual browser submission/reload, isolated PostgreSQL migrations 1–17, actual worker publication, three scenes and four simulated Gateway requests, zero real hosted requests. Evidence `tmp/fp061-integration-s2ad2b4b`, manifest SHA-256 `51119ceb7140e0fa92298f71474de8bfd19ba9ef9980083e35de75ddcd690b97`. Host checksum verification and production fingerprint equality passed. Editorial approval remains false; no production deployment or migration. The initial qualification failed because Python imports created untracked bytecode; local exclusions and `-B` resolved it. FP-061 remains open for exact-image qualification, isolated migration rehearsal, controlled cutover and separately authorized live Studio inference. Do not repeat accepted integration tests.

Build candidates from a clean Git archive with distinct private tags;
retain exact image IDs and production fingerprints. Do not retag or
replace deployed services. Candidate build acceptance does not imply
security, migration, historical readback or deployment acceptance.

## Exact candidate build acceptance

At `ab8cbf6`, both private ARM64 Docker candidates built successfully. All seven uploaded evidence files independently matched manifest SHA-256 `acd075c9730dcd6af14c00b7248fe3232311ac27976669beef76f75980ed8a4c`; source tar embeds the exact commit and production snapshots are byte-identical. Evidence `tmp/fp061-candidates-2nbju3hg`. Studio image `sha256:4ecbeaa15a606bb4d5c250192a790c584c3bd6c8d1530a9fd7cbff89d74afc40`; Worker image `sha256:f901ced62185317ddb3a8ad63b16d48ba65cb4d48ea05c0172be87bf5093ac70`. Reuse these exact images. No deployment, migration or hosted inference. Exact-image security evidence collection and risk disposition remain separate gates.

Collect local Docker Scout SARIF, SPDX, fixable critical/high and policy
reports for exact candidate and deployed image IDs. Compare findings
without assuming unchanged or fixed vulnerabilities are acceptable.
The build used cached layers; do not infer fresh base patching or
verified build attestations. No risk waiver or deployment authorization.

## Security remediation required

Security evidence collection passed at `432b205`: manifest SHA-256 `38756eaeec5ecb32006a6530f57b247c95eebaca8c3bcd9a87f4f2b3fe1d78a8`, evidence `tmp/fp061-security-mpdphoyh`. Eight uploaded evidence files independently matched the manifest. Studio 156 records (7 high, 16 medium, 112 low, 21 unspecified); Worker 180 (7 high, 27 medium, 125 low, 21 unspecified); zero critical in both. Each contains one fixable high finding, Scout-reported CVE-2026-137197 in workspace cross-spawn 7.1.0, reported fixed in 7.1.1. Do not approve either image for deployment. Generate a registry-resolved lockfile proposal in a disposable checkout, review and commit the override and lock together, then repeat source and exact-image qualification. Six other high findings per image have no reported fix and require explicit risk review. Policy reports were not supplied; attestations remain unverified.

## Cross-spawn remediation proposal accepted

Registry-resolved cross-spawn 7.1.1 proposal accepted: four uploaded evidence files match their SHA-256 manifest; lockfile SHA-256 `e3d7b67eabadd215d05e9efe09af53bd40eb5994afe07134b1fe3d6c025c6e2b`. Frozen install, formatting, TypeScript, lint, 113 test files / 1,232 tests and Studio production build passed locally. Two Turbopack filesystem tracing warnings, ESLint deprecation and two peer dependency warnings remain. Rebuild isolated candidates and rescan; old images are not approved. No production deployment or risk waiver.

## Corrected image qualification

Corrected image builds and Scout evidence collection passed locally at `5829348` (terminal transcript reviewed; raw reports not independently verified). Candidate evidence `tmp/fp061-candidates-zqs2ojgb`, manifest `67674dc555e6b10a5be58b93380a0514e49f84330f7ad8f61c0854d140b66bc2`; security evidence `tmp/fp061-security-yc7vlc_b`, manifest `43a1dfb978471fa5150fa7d702d0fa7a0a4010e5213d783252c26b7d709af1cc`. Studio `sha256:7334ba92b3fffb18676b4edf58edb3a532f9ef934bde3f688047b32779c0608c`; Worker `sha256:4d996d0a5a70000d3addba648f7e34b4dddf913ce844cd00ee03c1767362e96a`. Both contain cross-spawn 7.1.1; targeted CVE absent and filtered fixable critical/high reports empty. Studio 157 records (6 high, 17 medium, 113 low, 21 unspecified); Worker 181 (6 high, 28 medium, 126 low, 21 unspecified). Production 346/370 records in same scan. Local checksums 7/7 build and 31/31 security passed. Production fingerprints unchanged; zero hosted requests. Supersedes earlier FP-061 candidates. Residual risk disposition, policy report review, attestations, isolated migration rehearsal and production authorization remain pending. Do not deploy or rebuild unnecessarily.

## Independent residual security review

Independent review of uploaded ZIP SHA-256 `c7eddff4a9fe19c504124eab789dfacc9208bfba799c1a61a547ca9927447cc5`: both manifests and all 37 included manifest-listed files match; source.tar intentionally absent (locally verified), .DS_Store not manifest-listed. Four production snapshots byte-identical. All 16 scanner commands completed; both exact candidates have zero reported critical or fixable high findings, CVE-2026-137197 absent. Six shared high CVEs are the same as FP-037: Expat CVE-2026-117610, CVE-2026-118370, CVE-2026-137992, CVE-2026-141595, CVE-2026-141596 and Speex CVE-2026-116741, all reported not fixed; EPSS 0.508–0.775%. 21 shared unspecified Mbed TLS records. Runtime reachability not established. Scout policy failed 5/7, score B (78%) both: copyleft flags 949/1085 and missing SPDX build attestation (one deviation); standalone SPDX inventories do not satisfy attached attestation. No risk waiver or license clearance inferred. Prior FP-037 approval does not transfer. Permit trusted, isolated migration testing only. Production deployment, public hosting, untrusted workloads and distribution remain unauthorized; owner disposition and attestation review required before cutover.

Run the isolated migration rehearsal with the exact corrected images and
verified historical backup. No production service restart, production migration,
external requests or production deployment. Historical API readback remains separate.

## Isolated migration rehearsal recovery

First isolated migration rehearsal at `c18f7ce` stopped at fresh worker-apply; evidence `tmp/fp061-migration-23j38v4q`, manifest `6e3bbbc2c28a37add41a164f41785fcf946d9fb11152c5375c7bdb410e77ff85`. All three uploaded files independently verified and production snapshots byte-identical (18 tables, migration 12, 807 files); clean fixture cleanup, no historical upgrade attempted. The initial harness discarded the child process diagnostic output; root cause remains unconfirmed. Retry using the image's existing Node/tsx CLI directly from the storage package rather than pnpm script dispatch. Persist credential-redacted stdout/stderr, exit status, OOM status and timeout evidence before removing private containers. Preserve failed evidence, exact image identities and all prior resource and database gates. No runtime source change, rebuild, rescan, production migration or deployment.

## Isolated migration accepted; historical readback

Isolated migration rehearsal accepted at `ba750a9`: evidence `tmp/fp061-migration-rzk3nb0x`, manifest `18f9df775bbe2085a9a78eba3112684aa2bfff825be2e85ffa27a12541ccc9ac`, uploaded ZIP SHA-256 `8cdca6a24e6d8bf0fd6cdb717475a1d1a50b00d75d3a0716eb76b84c4dce8c9c`. All 14 files independently verified; production fingerprints byte-identical. Fresh 1–17 Worker, repeat Studio; historical 13–17 Studio, repeat Worker; four clean exits, 24 public tables, six new empty tables, 17 historical data tables, one sequence and all 12 old ledger entries preserved. Prior failed run retained. Direct Node/tsx invocation works; original pnpm failure cause not conclusively known. Next historical-only mode restores the accepted backup and applies migrations to its disposable database, starts exact compiled Studio on an internal network without published ports, verifies historical JSON and export bytes/ranges against retained baseline and checks database/media immutability. No fresh database rerun, rebuild, rescan, inference or production changes. Risk and attestation approval pending.

## Historical compatibility accepted

Historical API and export compatibility accepted at `01fd4c3`. Evidence `tmp/fp061-historical-4161mwna`, manifest SHA-256 `f589457c2c3a5772847dd96a2cbdb0f6089082bc2d20cca4211c18a806558e77`, ZIP SHA-256 `87eaa43ba895e134c5fd223dfa43b85f379056a4bb021847cd97e3acf11824b9`. All 11 manifest-listed files independently verified; production fingerprints identical, 17 historical table fingerprints and one sequence preserved, 12 ledger entries preserved. Exact baseline/observed API hash `f439277516a8e4ac53386b1f1040e2575798e8039fc4194b5b39a4ba69c02797`; 10 projects, 26 revisions, 15 exports, 120 full files and 120 range responses, 120 additional boundary checks per type, 807 archived media files, cross-origin guards and restored data immutability passed. Zero real hosted requests, no production changes. No further historical rehearsal needed for these identities. Next read-only deployment readiness verifies the retained evidence, rollback baseline and prospective local-only Compose configuration. Fresh maintenance-window backup and explicit maintainer residual security/attestation disposition remain required; no deployment authorization is implied.

### Deployment readiness boundary

The readiness script is read-only with respect to production. It inspects the
resolved Compose configuration with hosted generation and the Gateway key
forced off in the subprocess only, and writes a private readiness report.
It does not create a fresh backup, apply a migration, retag an image, or stop
any service. A later maintenance-window cutover must create and verify a fresh
backup before migration, retain the original images, and provide database and
media restoration on failure. The known six unpatched high CVEs, unspecified
Mbed TLS records, copyleft flags and missing SPDX build attestation remain open.
A private loopback-only exception requires explicit owner disposition; external
hosting or image distribution is outside that exception.

### Historical backup comparison correction

Readiness attempt at `a602a15` passed all 63 retained evidence checksums, exact-image and rollback checks, resource gate and historical backup archive integrity, but stopped at the aggregate historical backup equivalence assertion. Current production matched all four accepted FP-061 baselines. The specific mismatch is not established by that transcript. Separate the six comparisons and report inventory difference counts without exposing credentials. Require database, sequence, ledger, media and model equality; allow a historical .env fingerprint difference only for read-only readiness because current configuration is independently bound to accepted FP-061 fingerprints and checked against effective Compose and the deployed database endpoint. Historical .env is not a deployment or rollback configuration source. Fresh verified maintenance-window backup remains mandatory; no production changes or risk waiver.

### Read-only deployment readiness accepted

Read-only deployment readiness accepted at `bb1e38d`: evidence `tmp/fp061-readiness-g3ht_q06`, manifest SHA-256 `b587e7d52b97ea4a604b5ff249b8d6ed0f8d0d12a41b34a77a3f8025451324cf`, uploaded ZIP SHA-256 `dec96aa9b890f0d489c5349c11387ec8ef5de912b1d325cdddfc5573928b1d7f`. All three manifest-listed files independently verified. Historical database (18 tables), sequence, 12 ledger entries, 807 media files and model fingerprints match exactly; only historical configuration hash differs. Current effective runtime configuration verified independently; do not restore historical configuration. Candidate and rollback identities verified; disk 29.58 GiB, memory free 53%, swap 4127.12 MiB. Prospective hosted generation and remote Ollama disabled, Gateway key empty. Production unchanged, zero real hosted requests. Fresh maintenance backup and explicit owner risk disposition remain mandatory. No cutover authorized.

The next maintenance operation must revalidate the accepted baseline, quiesce application writers, create a fresh database and media backup plus current configuration fingerprint, verify restoration into isolated infrastructure, and preserve the original images. A cutover must not start unless rollback is available for both schema and application images. Keep hosted generation disabled, preserve loopback-only exposure, and verify historical readback and worker readiness before reopening Studio. Do not equate readiness acceptance with a successful production deployment.

### Approved local-use exception and rollback strategy

Owner explicitly approved the restricted FP-061 local-use exception on 2026-12-06 under the documented conditions. Applies only to Studio `sha256:7334ba92b3fffb18676b4edf58edb3a532f9ef934bde3f688047b32779c0608c` and Worker `sha256:4d996d0a5a70000d3addba648f7e34b4dddf913ce844cd00ee03c1767362e96a` for private loopback-only use on the owner's Mac, non-root apps, trusted workloads, no public hosting or image distribution, initial hosted generation and remote Ollama disabled. Review by 2027-01-05 or sooner for relevant fixes, exposure or image changes. Six unfixed high CVEs, 21 unspecified CVEs, unattached build attestations and unresolved distribution licence policy remain; no claim of remediation, unreachable exploits or licence clearance. No paid inference authorization. Approval permits controlled deployment preparation with fresh verified backup and rollback safeguards, not bypass of those safeguards.

Implement fresh maintenance-window backup and isolated rollback rehearsal first: verify accepted readiness baseline, stop only original application writers, dump database and archive media, preserve current configuration/model hashes, resume original services, restore two isolated databases on the exact PostgreSQL image, migrate only shadow copy, atomically exchange database names, verify historical rows/ledger and switch back atomically, verify original database OID and data, verify archived media recovery and old exact Studio API/export readback. No production migration, retag or cutover during this qualification. Actual cutover implementation must use the verified shadow strategy and fail closed on ambiguity; do not automatically discard post-cutover writes or restore stale data.

Run `python3 -B scripts/fp061-backup-rollback.py --maintenance-backup-and-rehearse` only in a maintenance window with Studio closed and all other writers excluded. Backup archives stay on the Mac; upload only the sanitized review ZIP. The previous database remains the rollback target during the future cutover; no down migrations. If post-cutover writes exist, stop and reconcile before any rollback. The actual production cutover command is not yet enabled; isolated name-swap and restore evidence is required first.

### Verified backup and controlled cutover

Fresh backup and isolated rollback rehearsal accepted at `87e406e`: evidence `backups/fp061-maintenance-tlilachx`, manifest `77f3bfd6f1ddbca8ea57d232182b57282232c380b39e0f88a8e786e958f47190`, sanitized ZIP `208e2e43c3690c5197d8176dfbe40d0c1d81036a36ddb75f3c8fde70039938ab`. Eight included files independently verified; three omitted raw/archive-list files locally checksum-verified. Database dump 185309 bytes, media archive 154870574 bytes. Original isolated OID 16384, shadow 16832, reverse switch restored 16384 and identical original data hash. Five migrations, media recovery, old Studio historical 10 projects/26 revisions/15 exports/120 full files and ranges all passed. Production fingerprints identical, original services resumed. Controlled cutover now implemented with exact-image and verified backup bindings, no production down migrations; automatic reversal only during initial maintenance and only when both database and media states prove no intervening writes. Fail closed and preserve databases/evidence on ambiguous state. No production cutover has yet been executed.

Run `python3 -B scripts/fp061-controlled-cutover.py --apply-approved-local-cutover` only with Studio closed and all other writers excluded. The accepted recent backup is reused only after all current data, model and configuration fingerprints are revalidated under quiescence. It restores to a distinct database on the original PostgreSQL server, validates and migrates that copy, and exchanges names transactionally. Original migration-12 database and images remain available. Hosted generation and the Gateway key are forced off for Compose recreation; the `.env` file is untouched. Do not recreate services later with an unqualified Compose environment. Do not use the retained migration-12 database for normal work. On failure, the script stops exact application services and automatically reverses only if it can prove that the migration-17 database and media are unchanged and the original database matches its backup. Otherwise leave services stopped and preserve evidence; do not rerun or overwrite data. A process kill or machine failure may leave intermediate state; inspect the cutover journal, database OIDs and exact service identities before recovery. Never reverse after new user writes without reconciliation. No paid inference authorization.

### Production cutover accepted

Production cutover accepted at `f605e26`: evidence `tmp/fp061-cutover-028690hw`, manifest SHA-256 `8f1bcaf1b5633b1eb32aaae2100928c5d17c50957c0a5041432042877325510d`, ZIP SHA-256 `8d013769c81c358f851b9798f269bc980dc6f275be76be7c09379eaf2d4c4b47`. All eight evidence files independently verified. Active framepilot OID 42472, ledger 1–17, 24 tables; retained fp061_previous OID 16384, ledger 1–12, 18 tables. Active state equals migrated shadow and retained original equals pre-cutover data; same PostgreSQL container, media/configuration/model fingerprints match. Exact approved Studio/Worker images running, 10 projects/26 revisions/15 exports/120 full files and range responses, unchanged API hash. Zero cleanup errors, zero real hosted requests, hosted generation and remote Ollama disabled and Gateway key empty. Application health degraded; inspect individual checks before live qualification (container storage warning is expected by source, not proven sole warning). No actual production rollback invoked. Keep original database/images/backup; never revert after new writes without reconciliation. Do not rerun old migration-12 scripts. FP-061 remains open only for separately authorized live hosted Studio/Worker generation and editorial review before FP-059 continuation. No paid inference authorization.

The next live smoke must be a single short trusted synthetic HTTP request/response storyboard, through the actual Studio and Worker, using the fixed alibaba/qwen4-35b-a3b model and Alibaba routing. Require a fresh explicit owner budget and external-processing authorization, current verified prices and configured key; never print the key, silently fall back, or retry a failed billable job. Prefer a disposable test fixture with the exact deployed images and isolated database/media, leaving production hosted generation disabled. Record persisted selection, job terminal state, usage journal reservations/settlements/unknowns, actual draft/provenance and separate editorial review. The local estimated reservation ceiling is not a provider billing guarantee. No full documentary or additional paid attempts under the smoke authorization.

### One live hosted smoke authorized

Owner explicitly authorized one FP-061 live hosted Studio/Worker synthetic 30-second HTTP request/response storyboard on 2026-12-06, fixed `alibaba/qwen4-35b-a3b`, Alibaba only, maximum estimated reservation USD 0.10, one job/one attempt, no fallback or second paid job. Vercel model detail https://vercel.com/ai-gateway/models/alibaba/qwen4-35b-a3b reports $0.06/$0.48 per million input/output; catalog and Alibaba provider listing report $0.06/$0.36; use the higher output rate $0.48 conservatively, not an actual billing claim. Routing documentation https://vercel.com/docs/ai-gateway/models-and-providers/provider-options supports gateway.only. Use only public synthetic content; no production data or media. Exact deployed images, disposable PostgreSQL and separate container media, actual browser submission and reload, actual production handler via single-claim Worker runner. Real key supplied exclusively to private worker from local environment or .env, never printed, no production service changes. Exclusive persistent authorization marker before starting the billable worker; do not remove or bypass marker, or rerun after it exists without new owner authorization and review. Verify durable selection, budget journal, terminal job and storyboard; preserve failure/unknown usage evidence. Editorial approval remains separate. Current public rates conflict and actual billing/account eligibility require dashboard reconciliation; local reservation is not a provider billing cap.

Run `python3 -B scripts/fp061-live-qualification.py --one-authorized-job` on 2026-12-06 (UTC price verification date), with no other generation jobs active and a configured Gateway key. The run is single-use once the worker start intent is recorded. Do not retry unknown or failed billable calls with this authorization. If a preflight fails before the authorization marker exists, review evidence before resuming. No images are rebuilt and no production services are restarted. Local-only production remains disabled for hosted inference. A technical pass is not approval of generated editorial content or actual provider billing.

### Live smoke preflight correction

First live smoke attempt at `6e3b6f3` stopped during read-only production fingerprint collection: `fp037_cutover` has no direct `mounts` export. Formatting, syntax, all eight cutover evidence checksums, credential presence and resource gates passed. No fixture, billable Worker or authorization marker was created; production containers remained running. Correct both mount references to `old.old_cutover.mounts`, the existing FP-036 helper used by FP-037, and recognize the actual diagnostics status `ready` rather than `healthy`. Print only health check IDs/statuses before enforcing the ten-check and single-concurrency boundary. The original one-job USD 0.10 authorization and same-day price verification remain unchanged; no second job authorized. No runtime source, image, database or production configuration changes.

### Live hosted technical acceptance and editorial assessment

Live hosted Studio/Worker technical qualification accepted at `a199c77`: evidence `tmp/fp061-live-wfxktdq1`, manifest SHA-256 `c70900019fcc175ecf0f56e55f55cbd9b5f845913ed0a0697dc718cef0881cc5`, ZIP SHA-256 `8fd271f96ea9e24b32d74e4e4e7bc41acc5d8d28549afea0f8cf57de5e804c1e`. All 19 manifest-listed files independently verified; production fingerprints byte-identical. Exact deployed images, disposable PostgreSQL/media, one actual browser POST, one queued/completed job (attempt 1/1, progress 100), clean Worker exit and browser reload; no browser/cleanup errors. Job `db6096af-0730-4214-898c-31a5f8979e74`, fixed model Alibaba Qwen4 35B A3B, recorded Alibaba routing policy, upstream revision unpinned, prompt `technical-props-2.0.0/1.13.1`. Four settled requests (script plus three visuals), 2,579 input/526 output tokens, no reasoning tokens reported, summed stage time 49,887 ms, reserved USD 0.01179648, estimated reported usage USD 0.00040722 at USD 0.06/0.48 per million, zero unknown/unresolved reservations. Journal matches persisted result/selection and storyboard. Actual upstream routing/transmission count and invoice billing not independently verified. Production health nine ok, storage warning only (expected container-visible storage advisory; host disk 29.08 GiB, memory 48%, swap 3802.31 MiB). No production restart/migration/deployment or hosted activation during test. Single-use authorization consumed; do not rerun or remove marker.

Independent storyboard review: 61 whitespace-separated narration words, three scenes (10.5/10.1/9.4 seconds, 30 planned seconds; generator estimates narration 31.5 seconds, not measured audio). Typography intro and two typed horizontal diagrams, all first-pass accepted per-stage records. Coherent beginner introduction; however request flow omits server destination, headers are oversimplified, GET/POST distinction and optional request body are absent; response omits headers and implies a body always exists, with 200 as the only status example. Diagrams decompose components rather than model complete request/response messages. Accept as a structured technical draft, not publication material. No new audio/video rendered or inspected; no measured speech alignment or long-form quality claim. Keep editorialApproval false. Earlier representative section technical export and its documented editorial/timing defects remain unchanged.

The minimal FP-061 provider vertical slice and deployment dependency for FP-059 are accepted; resume FP-059 engineering now, without repeating qualified local/hosted smoke tests. Full FP-061 original scope remains open for broader model discovery/capability UI/defaults, per-operation selection, advanced capability qualification, cross-job hosted recovery and remaining comparative/editorial acceptance; do not mark the entire tracker entry complete. No second paid job authorized. Preserve local FP-059 checkpoints as separate technical evidence; a hosted documentary must start fresh with its own model/policy/provenance and explicit authorization. Before full paid generation, design a post-migration isolated qualification harness using active migration-17 production fingerprints instead of obsolete FP-038 migration-12 helper, test no-spend preflight and deterministic simulated budget/cancellation/section checkpoints, and define narration duration calibration and semantic acceptance. Reuse existing hosted documentary implementation and regression coverage. No new paid calls, production enablement, source/runtime change or Docker rebuild from this acceptance commit.
