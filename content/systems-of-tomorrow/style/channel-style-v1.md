# Systems of Tomorrow — Channel Style Bible v1

**Review status: draft — not installed or approved.** The canonical value is [channel-style-v1.json](channel-style-v1.json). This document is a readable rendering of that value; see [reference analysis](reference-analysis.md), [creative proposal](style-proposal.md) and [production requirements](production-requirements.md) for supporting evidence and implementation sequence.

## Verified binding and context

- Channel `systems-of-tomorrow`, edit version 1, style version 1, expected previous style version 0.
- Native theme `systems-of-tomorrow-architecture`, version 1, SHA-256 `61c5b8342810c6d28dfc7a8c5f3ad56e1a7135345d5ce73faca55e3abafe5153`.
- Live context exported 2026-12-17T02:03:20.479Z, schema 27, style missing, both active images source e24be80802cff1efdf0dd4457d9dfbd593c3df52. Source export revision 2ddc1181fa0878c2716f83457e3710a61c2acf63.
- Canonical JSON context SHA-256 `83a76a8c6baa1b7266b25892fc087f73e96e549ec080966ba69e4a4fc8e57566`.
- Artwork inventory SHA-256 `e90abd8441e2559f879568561017a5ee74cdac087c73368c0c3ea6f863172679` and wire schema SHA-256 `cc7c46312035d3601bc949dae6f62092cbfa37c968de039220c7188dfc8f88b2` independently recomputed from supplied canonical JSON and matched context; native theme digest matched. Both projects unchanged, including the 48-scene revision. No live database write or runtime changes.
- This draft uses the existing native theme as-is; proposed graphite palette is not a new saved theme. Review before changing the roster. Exact local Zod/DB validation runs through the guarded save CLI, not asserted as executed here.

## Identity

**Audience:** Software engineers, architects, technical product builders and curious developers who want to understand real system behavior and its trade-offs.

**Positioning:** Systems in Motion: mechanism-first engineering explainers with evidence-driven technology documentary context. Two editorial modes, Mechanism Lab and Systems Briefing, share one identity.

**Promise:** Make invisible technical systems visible: what happens, what fails, why a design works, and where its guarantees end.

**Topics**

- Distributed systems and reliability
- Software architecture, APIs and networking
- Databases, caching, storage and messaging
- Cloud, compute and AI infrastructure
- Technology economics with verifiable evidence

**Exclusions**

- Buzzword recaps without mechanisms
- Fabricated telemetry, benchmarks or company internals
- Unsupported universal guarantees
- Copied reference footage, scripts, artwork or voice
- Speculative investment claims presented as facts

**Language:** English

**Factual Standard:** Use primary documentation, specifications, original reproducible examples and credible evidence. Record source links, dates, units and limitations in research.md. Distinguish documented behavior from illustrative state, implementation-specific conditions, and uncertainty.

## Storytelling

**Tone:** Professional, accessible and technically exact; explain terms once through a concrete example rather than a glossary.

**Hook:** Open with a concrete failure, question or verified paradox within the first 5–15 seconds. No prolonged logo intro.

**Structure:** Mechanism Lab: concrete application → topology → normal flow → failure or constraint → remedy → trade-off → takeaway. Systems Briefing: verified fact/question → evidence → decomposition → bottleneck → implications and uncertainty. Combine modes when useful; proposed initial mix about 70/30, not a mandatory quota.

**Pacing:** One meaningful visual beat per explanatory thought; retain the model while it develops. Give dense code, data and outcomes time to be read. Use measured narration and real caption boundaries rather than guessed timing.

**Narration Style:** Natural English, clear technical pronunciation and pauses around complex examples; no imitation of the sample narrators. Current baseline is the local calibrated narration profile.

**Narration:** voiceId: af_sarah; speed: 1

**Short Form:** One question, one mechanism, one payoff; portrait-native layout, fewer simultaneous elements; qualify the actual authored Short workflow before claiming support.

**Long Form:** Chapters progressively develop a real system, returning to the opening problem and explicitly resolving its trade-offs. Current authored native import is restricted to English 900–1200 second technical documentaries.

**Endings:** Return to the opening example, state what the system guarantees and what it does not, finish with a concise answer and optional relevant next question.

**Avoid**

- Filler intros and repetitive imagine hooks
- Dense jargon without explanatory payoff
- Generic calls to action interrupting explanation
- Absolute claims about distributed guarantees

## Art Direction

**Visual Language:** Original flat technical vector design: restrained dark canvas, clear outlines and layered code/data/evidence panels. Preserve semantic shape, color and identity across beats. No generic server-icon substitution for a queue, worker or store.

**Composition:** One dominant question per beat. Alternate architecture, product UI, code, queue cross-section, time/state lanes, tables, evidence, charts, comparison and statement cards as supported. Preserve spatial anchors; reserve caption region and approximately 5–7% safe margins. Recompose portrait rather than shrink landscape.

**Environments:** Abstract technical workspace, device/UI panels, structured infrastructure, original code/data panels. No browser chrome, copied applications, gratuitous server-farm scenery or fictional host.

**Camera:** Restrained 2D focus, pan and zoom only when revealing detail; stable orientation, deliberate return to overview. No rotating 3D or constant zoom.

**Typography:** Licensed readable sans-serif and monospace for code/IDs, tabular figures. Proposed 1080p design targets: titles 52–72 px, labels 32–40 px, code 30–34 px, secondary text at least 24 px where legible; verify actual font/rendering and mobile-scale readability.

**Color And Lighting:** Existing bound native theme v1: #101E30 canvas, #E4EDF5 ink, #6ED4DF accent, sans. Proposed future graphite canvas #101418 and panels #19232C require explicit theme/runtime review. Semantic target tokens: muted #9BAAB5, success #6FD19A, wait/evidence #F2BB65, fault #F07888, independent domain #B09AE9, boundary #536773. Use labels/shape/pattern as well as color. No unapproved palette mutation.

**Recurring Objects**

- Client device or product UI
- API/endpoint, service, worker, producer and consumer
- Queue/broker with meaningful pending and outstanding states
- Message tile with logical ID and separate attempt identity
- Database with records and transaction boundary
- Cache with key/value and expiry state
- External dependency, load balancer and network link
- Partition and retry/time lanes, isolated dead-letter storage
- Code editor, record/table, evidence and metric panels
- Application grouping and cluster boundaries

**Variation:** Vary treatment with the mechanism, not randomly with the topic. Reuse actors across beats; reveal structure, code, state, time, evidence and consequences as needed. Use short typography beats sparingly.

**Avoid**

- Identical generic server diagrams across scenes
- Decorative movement, excessive glow and noisy gradients
- Emoji as core architecture assets
- Dense tiny labels or copied reference layouts
- Unlabeled fake measurements

## Motion

**Timing:** Resolve unique exact spoken phrases against measured captions. Proposed action duration targets: reveals 0.2–0.5s, token movement 0.5–1.2s, significant read holds 1.5–3s when appropriate. These are editorial targets, not measured frame timings.

**Transitions:** Incremental reveal, draw, focus/dim, state update and stable comparison; cut between unrelated models, soft transitions between related views. Keep cause and effect visible.

**Camera Motion:** Explicit restrained 2D view change to detail and return; do not imply support until canonical preview/export is qualified.

**Object Actions:** Target vocabulary: enter/exit, edge draw, move logical token, enqueue/dequeue, change occupancy, split/group, state transition, code range reveal, record update, counter reveal, advance lane, reject/route failure. Current authoredMotion v1 supports highlight/packet only, conceptual diagrams highlight only; all additional actions require versioned validation and renderer integration.

**Emotional Or Technical States:** Distinguish accepted, pending, outstanding, processing, committed, acknowledged, failed, retry scheduled and isolated; use stable logical IDs and separate attempts. Never imply success merely because a token moved.

**Avoid**

- Invented caption IDs or timestamps
- Simultaneous unrelated focal changes
- Causal reversal, impossible state or decorative flow
- Unsupported actions silently replaced by highlights

## Sound

**Voice:** Local af_sarah at 1× as existing baseline; not a claim about the reference voice. Verify pronunciation and calibrated measured timing.

**Music:** No mandatory music. Optional original/licensed low-level ambience only after supported mixing and rights verification.

**Effects:** Optional subtle original/licensed cues for state changes; never mask speech or imitate sample sound design.

**Mix:** Review intelligibility, peaks, clipping, consistent level and actual rendered audio. Source recording levels are not mastering targets.

**Captions:** Accurate measured transcript, legible two lines where possible, separate safe region, no overlap with code or labels. Use exact bounded reconciliation where applicable.

## Packaging

**Titles:** Specific mechanism/question and honest outcome; search and curiosity variants; no unsupported superlatives.

**Thumbnails:** Original dark graphite/navy and cyan identity, one strong technical subject, 2–5 words if needed, one meaningful contrast/fault cue and phone-scale readability; no dense topology or copied thumbnail. Use actual image generation in chat and verify current platform constraints.

**Descriptions:** Use mandatory framepilot-youtube-publishing skill: complete upload text, evidence/source links, SEO research, tags/hashtags, pinned comment, measured chapters, settings and growth plan. No invented analytics or guarantees.

**Branding:** Systems of Tomorrow, Systems in Motion editorial identity, Mechanism Lab and Systems Briefing under one brand. Per-video publishing package is chat-only; no app/Git/DB publishing files or automatic upload.

## Characters

No fictional presenter or recurring human cast. Use original neutral client/device or user glyphs only when semantically necessary. Human characters require a separately reviewed original identity and supported assets.

## Artwork

**Selection Policy:** Prefer original deterministic role-specific vectors. Existing staged vendor/generic candidates are HOLD, not publication-approved. Bundled catalog metadata does not establish current authored policy eligibility. Use exact actual role bindings only; no fabricated IDs. New roles without approved assets have empty candidate lists until implemented.

**Forbidden**

- Copied reference diagrams or footage
- Unrelated vendor marks
- Unverified source graphics or exact proprietary UI
- Arbitrary unvalidated SVG/HTML/JS in scene data

**Rights Policy:** Separate technical availability, editorial selection, exact asset licensing and publication approval. Inventory has 30 bundled assets, 4489 vendor sources and 16 staged concepts; all staged entries lack editorial/rights approval. Verify source terms and exact bytes, license attribution and any generated asset rights per video. No registered custom images in current export.

| Role | Candidate IDs | Readiness | Use |
| --- | --- | --- | --- |
| Client and application candidates | `aws:res-client-48-dark-f13bb48fe43a5d83`, `aws:res-generic-application-48-dark-b1ec5f70c630b664`, `tabler:device-desktop` | hold | Verified inventory candidates; distinct original product UI or client depiction preferred. Review exact renderer mapping and rights before selection. |
| Server and database candidates | `aws:res-server-48-dark-953792bc1eca05a4`, `aws:res-database-48-dark-5e0f6094877bddac`, `tabler:server`, `tabler:database` | hold | Only actual server/database semantics; never substitute for queue or worker. Candidate asset IDs are catalog IDs, not arbitrary executable scene fields. |
| Named AWS SQS | `aws:arch-amazon-simple-queue-service-64-5e22aeb11d18dfc3` | hold | Only when SQS is explicitly named and reviewed; never imply generic queue guarantees from a vendor logo. |
| Named Kubernetes service and pod | `kubernetes:svc-0383368a6564efda`, `kubernetes:pod-bdf4bfa256393edb` | hold | Only for relevant Kubernetes semantics after source and rights review. |
| API, routing and monitoring candidates | `tabler:api`, `tabler:arrows-split`, `tabler:load-balancer`, `tabler:activity`, `tabler:cpu`, `tabler:list` | hold | Bundled original-source MIT metadata verified; exact binding, license notices and editorial use still need review. |
| Role-distinct message, queue, worker, cache, timer and dead-letter storage | None yet | requires-capability | Implement or reuse original typed semantic vectors with real state changes; no generic server fallback. |
| Code panel, record/table, timeline, evidence and metric panels | None yet | requires-capability | Original safe typed text and data components, not copied screenshots or arbitrary HTML. |

## References

### A — analytical technology documentary (53.055 s)

Source: Screen Recording 2026-12-17 at 02.05.25.mov

| Recording time | Observation | Adaptation |
| --- | --- | --- |
| 00:01–00:05 | Dark canvas, amber numeric labels, stacked green units, blue unit tiles and small source cards. | Use meaningful quantities and verified evidence, preserving category distinction. |
| 00:09–00:21 | Brief text statement followed by independent actors and colored concept cards connected around a question. | Reveal concepts first, then connect them causally. |
| 00:25–00:45 | Source excerpt highlights alongside a layered model, progressively revealed labels, links and boundary. | Keep the spatial model stable while introducing evidence and relationships. |
| 00:49 | Comparative financial bars appear beside retained stack. | Add data graphics to the explanatory model when the subject warrants it. |

No exact source figures, source-card crops, typography, diagrams, scripts, shot sequence, audio or branded elements. Reference claims not fact checked. Sampled frames only; audio not reliably assessed.

### B — software engineering explainer (115.665 s)

Source: Screen Recording 2026-12-17 at 02.51.37.mov

| Recording time | Observation | Adaptation |
| --- | --- | --- |
| 00:01–00:07 | Recurring photo-app client, contrasting module groupings and curved connections. | Use an original concrete application and stable functional actors in alternate topologies. |
| 00:13–00:49 | Large code panel, contextual server, changing line emphasis and summary chips. | Use original code examples and semantic line ranges, not generic highlight pulses. |
| 00:55–01:07 | Codebase decomposes into separately colored programs. | Show modularity through meaningful spatial grouping. |
| 01:13–01:31 | Scaling title, client/server workload, warning state, CPU/RAM indicators and load-balanced backend groups; player navigation visible. | Connect saturation with symptoms and topology. Do not treat scrubbing as editing cadence. |
| 01:37–01:49 | Data-table operation phases, browser code exercise and later cache/TTL diagram. | Use original record panels, reproducible code where appropriate, and stateful data lifecycle. |

No photo-app UI, code, source diagrams, logos, brush headline, voice, music or exact transitions. Later recording includes navigation jumps; full shot timing and narration-to-motion synchronization unverified.

## Bound theme

**Reference:** presetId: systems-of-tomorrow-architecture; presetVersion: 1; sha256: 61c5b8342810c6d28dfc7a8c5f3ad56e1a7135345d5ce73faca55e3abafe5153

**Description:** Existing native Architecture theme v1; dark navy #101E30, ink #E4EDF5, accent #6ED4DF, sans. Bind this exact immutable record only.

**Variations:** Mechanism Lab emphasizes flow and state; Systems Briefing emphasizes evidence and quantity. Both are editorial modes, not additional persisted themes. Graphite variant and semantic palette extension are target direction pending explicit reviewed version and actual renderer support.

**Restrictions**

- Do not mutate v1 or historical manifests
- No invented new preset digest
- Do not claim target palette or unsupported actions are deployed

## Quality gates

- Original role-distinct geometry and technically accurate state progression; no generic server substitution or fabricated telemetry.
- Qualify actual six retained narration excerpts (5,17,27,31,38,47) before all 48. Review code/evidence/chart coverage independently.
- Check mobile readability, start/mid/end and action endpoint frames, safe margins, caption collisions and clipping at 1920×1080/30fps; portrait separately when supported.
- Exact unique measured caption binding, causal order and unchanged compatible narration/audio/caption identities; reject unsupported actions.
- Canonical preview/export parity, deterministic seek and render, existing Fast/Manual and historical manifests preserved.
- Explicit owner visual acceptance, exact asset rights and final audio/video review before publication. No public action inferred.

## Capability gaps

- technical-documentary-v1 requires flat two-to-four-node exact standard artwork diagrams; existing broader scene families are not eligible in that authored path. Introduce explicit versioned policy, do not relax old guard silently.
- authoredMotion v1 only highlight/packet and conceptual highlight only; extend measured action contracts via existing engine, no second scheduler.
- Role-distinct generic queue/worker/cache/DLQ, message occupancy and state, partitions, retry/failure timelines and transaction records need canonical typed implementation or verified reuse.
- Code line-range panels, evidence cards, data tables, metric state and progressive comparison need explicit schema/layout/render support.
- Stable cross-beat identity and semantic camera reframing need qualification; current wire schema is supplementary, domain contracts authoritative.
- New graphite theme and semantic token support require reviewed immutable successor and qualification if adopted; existing v1 preserved.
- Authored portrait/Short workflow and optional music/effects remain unqualified for this identity.
- Reference audio and full edit cadence unverified; artwork rights not approved. Owner style and representative visual approval pending. No new runtime work, inference or render from this draft.

## Persistence and review

Owner can save the exact draft through the existing guarded CLI with expected head 0 and --draft, or review the draft in Git before any persistence. Draft records do not authorize final video authoring. If saved, later approved style must append a successor version; never rewrite persisted history. Style review is independent from implementation, theme changes, rights and release. No new video or thumbnail is requested by this context export alone.
