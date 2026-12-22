# Research: caching versus local read replication

Checked 22 December 2026. Scenario: a read-only key lookup from the same application, with a remote primary, a nearby cache, and a nearby readable replica. The cache uses cache-aside and the replica already contains the relevant record. Compare only when the returned data meets the application’s freshness requirements.

- Microsoft Azure Architecture Center, [Cache-Aside pattern](https://learn.microsoft.com/azure/architecture/patterns/cache-aside): cache hits avoid a source read; a miss fetches from the data store. Cache-aside does not guarantee consistency and entries may need invalidation.
- Microsoft Azure Architecture Center, [Caching guidance](https://learn.microsoft.com/en-us/azure/architecture/best-practices/caching): network, hit rate and consistency influence performance; a warm cache can be faster than a source query.
- Amazon RDS User Guide, [Working with read replicas](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ReadRepl.html): read replicas use asynchronous replication in this example; update lag can occur. Read-only replicas can offload reads. Locality and exact behavior depend on configured database, replica placement and routing.

## Illustrative numbers (not benchmark measurements)

Assume one end-to-end remote cache miss takes 100 ms, including the remote round trip, while one read from a pre-populated nearby replica takes 1 ms. This gives a 100/1 = 100× latency ratio, or 99% lower latency in this hypothetical example. Neither value is asserted as typical or measured. A cache hit is not the same operation as a cold miss. Caching and replication can coexist; a replica does not eliminate consistency tradeoffs. Network distance, processing, concurrency, workload, cache policy and replication lag affect actual outcomes.

The title is conditional. No synthetic measurements, branding or product-specific latency guarantees are used. The remote query/response and replication arrows represent logical events, not quantitative travel speed. Actual rendered narration, chart labeling, captions and user review remain required.

## Successor review

Same assumptions and sources as the original. The title is conditional, and the example explicitly says hypothetical. No new measured benchmark or product claims. The already-populated replica may be stale; cache and replica are complementary, not mutually exclusive.


2026-12-22: Opening and ending revised; numerical example and its hypothetical qualification unchanged.
