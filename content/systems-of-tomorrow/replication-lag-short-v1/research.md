# Research — replication lag

Accessed 2026-12-28. Original hypothetical profile-name update; no measured workload or claim about a real app.

- PostgreSQL hot standby: https://www.postgresql.org/docs/current/hot-standby.html — a standby may expose an older snapshot because data takes time to arrive and replay.
- PostgreSQL log-shipping standby: https://www.postgresql.org/docs/current/warm-standby.html — asynchronous streaming replication can acknowledge a primary write before a standby has applied it. Read-your-own-write strategies must use an appropriate primary read or wait for the required replay position; a long-lived older snapshot is not a fresh read.
- Qualify all guarantees by configuration. Read capacity may improve with replicas; no guaranteed throughput increase or fixed lag is claimed. All displayed record values are illustrative.
- Topic rationale: owner's 28-day screenshot reports 299 views on replication vs sharding and 89 on sharding; not a viral forecast. Recent project titles contain related topics but not this exact stale-read worked example.
