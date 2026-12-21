# Cache stampede — research and factual audit

Reviewed 2026-12-21.

- [AWS caching best practices](https://aws.amazon.com/caching/best-practices/): concurrent misses for one key can trigger duplicate origin queries and burden the database.
- [Redis cache layer architecture](https://redis.io/blog/cache-layer-architecture-guide/): per-key coalescing permits a single fetch for overlapping misses; TTL jitter and early refresh are other mitigations.
- [Redis caches, promises and locks](https://redis.io/blog/caches-promises-locks/): coordination can signal in-flight work to other requesters.
- [Go singleflight](https://pkg.go.dev/golang.org/x/sync/singleflight): duplicate call suppression within a shared group, not automatically distributed across processes.

The three-versus-one example assumes overlapping misses for the same key, successful shared fetch, and one effective coordinator. It is not a benchmark, measured load, or promise of zero failures. The conceptual code omits lock implementation, atomic registration, cleanup, timeout/cancellation, failure propagation, cache write ordering and distributed coordination. A real implementation needs these. No claim that a cache itself queries storage in cache-aside architecture. No third-party footage, code execution or vendor affiliation.

The successor uses a two-line conceptual get-or-start helper. It is not a real library API: atomic lookup/registration and in-flight cleanup are abstracted; the caller awaits the shared task. No new numeric claims.
