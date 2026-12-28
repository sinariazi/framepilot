# Research — hot shards

Accessed 2026-12-28. Original hypothetical shop and seller-key workload. Counts are illustrative, not measurements.

- Amazon DynamoDB partition-key guidance: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-uniform-load.html — poorly distributed requests can create hot partitions; partition key choice depends on workload. The video uses a generic sharded system where one seller key maps to one shard. Real systems may have adaptive placement, splitting or balancing depending on implementation.
- Amazon DynamoDB write sharding: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-sharding.html — suffixing a partition key can spread writes; querying the logical grouping may require multiple reads and aggregation. No universal remedy or guaranteed improvement is asserted.
- Topic rationale: owner's 28-day screenshot reports 89 views on sharding and 299 on replication vs sharding. This example explains skew and routing, not another definition of sharding.
