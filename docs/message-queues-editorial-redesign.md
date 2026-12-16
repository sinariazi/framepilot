# Systems of Tomorrow — message queues editorial redesign

Status: **HOLD** — owner rejected the visual quality of revision 3 after artwork delivery was restored. This is a proposed creative specification, not a supported storyboard import or a rendered outcome.

## Actual baseline

- Project `0ce3dd0f-0fb8-4616-b0e6-695c44bcaffc`, approved revision `fe237e10-eaae-4fa4-a1e7-f0544b47d811`, frozen manifest `049d0aa1-cf17-4af3-a3cb-364bd0c8481d`.
- 48 diagram scenes; 38 marked conceptual-v1; 47 authored-motion scenes (112 highlight and 16 packet anchors); one structured queue execution example. 144 total nodes: 72 servers, 43 queues, 22 databases, 5 browsers, 1 computer, 1 API. Generic queue and server roles collapse to the same artwork.
- Measured duration 1035.0667 seconds, 1920×1080 at 30 fps. All 16 staged artwork URLs verified HTTP 200 and exact bytes after deployment `040aae86`, receipt `backups/main-deployment-zcap_d9a`. No new render or inference. Original media/manifest retained. Local-only security exception remains, rights/editorial approval not granted.
- The existing technical-documentary-v1 policy requires flat two-to-four-node semantic diagrams with exact catalog roles. Authored-motion v1 accepts only highlight/packet; conceptual scenes allow only highlights. These contracts explain the observed repetition. Do not remove guards to force a candidate through.

## Target visual language

Keep stable channel typography, palette, recurring order identity and actor roles. Variety comes from what is being explained, not randomly switching art styles. Use distinct vendor-neutral queue (message storage), worker (processing), relay (handoff), service (endpoint), database (records), dead-letter queue (isolated storage), browser and API representations. Never substitute a specific product logo unless actually named and verified. Prefer original vector primitives for generic concepts; existing source artwork remains restricted to its reviewed purpose and rights status. No arbitrary SVG/HTML input or fabricated metrics.

The canonical preview and export composition must use identical measured visual beats. Use large readable labels, intentional screen use, a clear focus, meaningful state changes and a distinct visual payoff. Reuse existing object-animation compiler (enter/exit, state, draw, packet, pulse, etc.) where safe; extend the authored contract version rather than reinterpret old manifests. Use existing comparison/chart/typography/diagram primitives when they fit; extend the versioned documentary policy and measured contracts explicitly. No generic fallback or fabricated timestamp. For non-diagram treatments, resolve unique spoken phrases against the retained reconciled cues, and validate on-screen semantics, layout and exact timing. Preserve original WAV identities, caption records, scene IDs and narration unless an explicit new editorial decision changes them.

## 48-scene treatment plan

These descriptions are proposed illustrative visual beats, not facts extracted from runtime telemetry. Check the exact approved narration before converting each into a structured executable scene; do not introduce details the narration does not support.

| Scene | Current title | Proposed visual treatment | Creative direction |
| --- | --- | --- | --- |
| 1 | A request that outlives its connection | Browser close-up → architecture | Checkout request leaves browser; connection closes while work remains active. Distinguish the UI from the service. |
| 2 | Synchronous dependency chain | Sequence lanes | Show service calls as ordered request/response exchanges and the client waiting, not a row of identical servers. |
| 3 | Timeout is not cancellation | Split timeline | Contrast client timeout with a potentially continuing payment operation; explicitly avoid depicting guaranteed cancellation. |
| 4 | Accept work before completion | Structured execution | Retain the existing exact HTTP Accepted example; show enqueue, 202 response and worker processing separately. |
| 5 | Buffer a temporary spike | Queue cross-section | Illustrative message tiles accumulate during a spike and drain as the worker catches up; no invented measured rates. |
| 6 | Three separate confirmations | Three outcome cards | Reveal separate broker acceptance, delivery acknowledgement and business success, with independent status fields. |
| 7 | The acceptance contract | Browser status panel | Accepted request and a pending operation status are distinct from a completed business result. |
| 8 | The message envelope | Message envelope close-up | Reveal logical identity, payload and relevant metadata as described in the narration, no invented required universal fields. |
| 9 | Broker confirmation is conditional | Decision / confirmation | Show producer waiting for broker confirmation; uncertain outcome branches to a bounded retry decision. |
| 10 | The dual-write failure window | Parallel transaction lanes | Contrast database commit with broker publish and expose the intervening failure window. |
| 11 | Transactional outbox | Database cutaway | Atomic transaction encloses business row and outbox row; relay publishes separately. |
| 12 | Outbox replay can duplicate | Replay sequence | A published outbox record is retried after ambiguous confirmation; the same logical message identity persists. |
| 13 | Receive and deliver | Queue cross-section | Show a stored message becoming an outstanding delivery to a consumer. |
| 14 | Outstanding delivery | Delivery lifecycle | Distinguish outstanding delivery from acknowledged delivery and persisted business state. |
| 15 | Commit, then acknowledge | Sequence lanes | Business commit appears before acknowledgement; label the order, not a universal broker guarantee. |
| 16 | Early acknowledgement can lose work | Failure timeline | Early acknowledgement removes the normal redelivery opportunity; worker failure interrupts the business effect. |
| 17 | The post-commit crash window | Crash timeline | Commit persists; worker fails before acknowledgement; same logical message reappears after a recovery/visibility boundary. |
| 18 | Bound consumer concurrency | Concurrency lanes | Multiple workers claim bounded deliveries; show resource pressure conceptually without fictitious throughput values. |
| 19 | At-most-once delivery | Delivery contract card | At-most-once path can lose work; explicitly label the illustrative failure case. |
| 20 | At-least-once delivery | Delivery contract card | At-least-once path repeats a logical message; distinguish delivery from effect. |
| 21 | Exactly once has a boundary | Boundary cutaway | Highlight the scope of a guarantee and the external payment boundary, without promising global exactly-once effects. |
| 22 | Logical operation identity | Record close-up | Same logical operation key survives multiple delivery attempts; distinguish key from attempt identifier. |
| 23 | Atomic deduplication | Race / atomicity split | Two workers observe absent key, then contrast a coordinated uniqueness/transaction boundary. |
| 24 | External effects need cooperation | External effect sequence | Same operation key on a supported payment API retry; ambiguous outcome requires reconciliation. |
| 25 | Classify failures | Decision tree | Separate transient and terminal failures according to the spoken criteria; no claim that classification is infallible. |
| 26 | Transient failure and retry | Retry sequence | Failure, scheduled retry and later attempt; do not imply success unless the narration does. |
| 27 | Backoff and jitter | Illustrative timeline | Compare clustered retries, spaced backoff and jitter; label conceptual time rather than invented milliseconds. |
| 28 | Visibility is not backoff | Two independent clocks | Separate visibility/lease interval from retry delay; explicitly distinguish broker semantics. |
| 29 | Bound retry attempts | Attempt budget | Reveal bounded retry attempts and the terminal decision; no arbitrary policy value presented as required. |
| 30 | Controlled backlog recovery | Backlog cross-section | Show controlled recovery with limited worker capacity; distinguish queue depth from sustainable service throughput. |
| 31 | Isolate terminal failures | Failure routing | Move an unprocessable message from primary flow to a distinct dead-letter lane; keep successful traffic separate. |
| 32 | Dead-letter routing contract | Routing decision | Show the conditions under which terminal failure is routed; no universal broker rule implied. |
| 33 | Retain diagnostic context | Diagnostic record close-up | Reveal retained diagnostic context from narration; visually separate database, worker and dead-letter storage. |
| 34 | Observe dead-letter growth | Monitoring panel | Present depth, oldest-message age and failure-class signals as named illustrative metrics, not actual telemetry. |
| 35 | Controlled replay | Controlled replay sequence | Fix cause → validate consumer schema → controlled replay; retain logical identity and metadata. |
| 36 | Resolve business failure | Business outcome decision | Distinguish technical replay from resolving the business failure; show human/operator decision if supported by narration. |
| 37 | Ordering scope | Ordering lanes | Show ordering within a defined scope versus unrelated work in parallel. |
| 38 | Partition by business identity | Partition cross-section | Two business keys have distinct lanes; same-key order is conditional on the broker/consumer model. |
| 39 | Creation before cancellation | State transition timeline | Creation precedes cancellation in intended business sequence; show invalid ordering as a labeled counterexample. |
| 40 | Parallelism and hot keys | Parallel lanes / hot key | Contrast balanced keys with a concentrated key bottleneck; no fictitious throughput. |
| 41 | Conditional state transitions | Conditional update record | Show permitted and rejected transitions against the current persisted state. |
| 42 | The queue is not the business record | Source of truth split | Queue delivery state and durable business record are distinct, with independent outcomes. |
| 43 | Checkout acceptance and outbox | Checkout / transaction cutaway | Revisit the opening checkout with the atomic order/outbox boundary and acceptance response. |
| 44 | Durable publication handoff | Handoff sequence | Show outbox publication and confirmation as a durable handoff with uncertainty preserved. |
| 45 | Commit and acknowledge | Commit/ack sequence | Reassemble the worker, database and external dependency path using the narration's actual commit/ack ordering. |
| 46 | Retry or isolate | Failure decision and routing | Retryable work loops via a controlled route; terminal work moves to isolated storage. |
| 47 | Observe end-to-end outcomes | Operational dashboard | Reveal publish, age, attempts, latency, dead-letter and completion metric names; show the capacity decision as illustrative. |
| 48 | Choose the right contract | Closing contract comparison | Summarize acceptance, delivery and business outcome tradeoffs as a decision matrix, with the opening actors as context. |

## Implementation and acceptance order

1. Preserve revision 3 and the frozen manifest. No duration correction, new TTS, caption inference, full render or new paid generation.
2. Implement role-distinct generic artwork and a versioned visual treatment contract in the existing renderer, preview and storage validation. Do not silently change historical version-2 bindings. Verify source/rights and deterministic preview/export parity.
3. Qualify a bounded representative set using actual retained narration and captions: scenes 5 (queue accumulation), 17 (crash/redelivery), 27 (backoff/jitter), 31 (dead-letter routing), 38 (partitioning), 47 (monitoring). Require each to show distinct, meaningful visual changes, not merely highlighting. Test phrase order, invalid anchors, missing assets, text clipping, overlap and historical manifests. The existing scene 4 is the structured execution baseline.
4. Review these actual audiovisual excerpts with the owner before expanding to all 48 scenes. An approved narration or passing schema is not visual acceptance. Use the existing canonical composition and bounded render/preview; no second engine, parallel experimental app or production mutation solely for review. Keep scratch usage within host readiness constraints.
5. Apply the accepted treatment system in a normal successor revision with exact narration/cache reuse. Review the full preview before submitting the full render. Publication requires editorial, technical and artwork rights acceptance.

Decisions in this proposal: preserve 48 existing scenes and English narration; use original vendor-neutral visual primitives for generic roles; use mechanism-driven visual variation. No implementation or pilot execution is implied by this document.
