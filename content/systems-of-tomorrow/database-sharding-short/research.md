# Database sharding: technical evidence and limitations

Reviewed 2026-12-18. Original mechanism-first explainer, not a description of a specific company's architecture or actual benchmark.

- [Microsoft Azure Architecture Center — Sharding pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/sharding): horizontal division of data, independent stores, key selection, capacity constraints, cross-shard querying and transaction complexity. Sharding is not a universal remedy and introduces coordination/operational cost.
- [MongoDB manual — Sharding](https://www.mongodb.com/docs/manual/sharding/): shard-key-based distribution; range versus hash strategies, targeted and broadcast queries, uneven distribution and bottlenecks. MongoDB-specific architecture is supporting evidence, not the depicted implementation.
- [MongoDB manual — Choose a shard key](https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/): cardinality, frequency, monotonicity and query patterns affect distribution. A well-distributed dataset does not by itself ensure even access.
- [MongoDB manual — Query router](https://www.mongodb.com/docs/manual/core/sharded-cluster-query-router/): key-based targeting may select one or several shards, and queries without useful routing information may fan out. The simple example shows one targeted equality query, not all query behavior.

## Original illustrative data

Scene 1 uses four symbolic requests Q1–Q4, not a measurement or queue-capacity claim. Scene 2 assigns integer user IDs 1–100 to A, 101–200 to B, 201–300 to C; IDs 42, 142, 242 demonstrate distinct ownership. This example omits replication and migration mechanics. Scene 3's inert SQL and lookup table use the same mapping; user 142 maps to B. Scene 4 assumes equally divided rows, with 80, 10 and 10 of 100 illustrative requests to A/B/C. These figures are made-up explanatory data, not telemetry; overload is possible, not guaranteed by the counts. Scene 5 describes conditional scaling benefits and added complexity, not a benchmark, promised improvement, or impossibility of distributed transactions.

All external artwork remains HOLD for publication until the exact assets and rights are reviewed. No external logos or copied diagrams intended. Review captions, mobile legibility, semantic correctness and actual final audio/video.
