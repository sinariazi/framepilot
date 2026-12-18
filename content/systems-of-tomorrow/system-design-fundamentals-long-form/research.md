# Research and illustrative evidence

Original fictional photo-sharing service. All sizes, rates, thresholds, distribution, IDs, timings, cache assumptions and failure/recovery states are illustrative and not measured production claims. Decimal KB/MB/GB/TB units. 20 million daily views / 86400 s = 231.48/s; approximate peak 5 × 230 = 1150/s. 20m × 200kB = 4 TB; × 2 MB = 40 TB. 100k × 2 MB = 200 GB/day, 6 TB in 30 days. Example 400 req/s per instance ideal independent scaling, four survive one loss at 1200; no guarantee of linear scaling. Illustrative 90% hit rate gives 115 origin req/s. Queue 300 in − 200 out = 100/s × 10s = 1000; 100 in − 200 out drains at 100/s. Backlog initially empty, no rejection/cancellation, constant rates while work remains. Direct upload uses narrow authorization and verified completion; source verified is not rendition ready. No implied vendor, the SQL is inert illustrative syntax, not executable. Data store replica labelled explicitly; consistency and deduplication are application/provider dependent. Chart sample day curve is schematic, not reconstructed cumulative demand. All source claims paraphrased; no copied assets.

## Primary documentation consulted 2026-12-19

- Microsoft Azure Architecture Center, Cache-Aside: https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside — read miss populates cache, freshness limitations; no universal guarantee of consistency.
- Microsoft, Queue-Based Load Leveling: https://learn.microsoft.com/en-us/azure/architecture/patterns/queue-based-load-leveling — decoupled arrival/processing; not unlimited capacity or suitable for all synchronous operations.
- Microsoft, Async Request-Reply: https://learn.microsoft.com/en-us/azure/architecture/patterns/async-request-reply — separate acceptance and final result.
- AWS, CloudFront delivery: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html — edge hit/miss and origin retrieval; examples do not assert vendor usage.
- AWS, S3 presigned upload: https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html — scoped temporary upload access; object still requires application validation.
- AWS Builders Library, Making retries safe with idempotent APIs: https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/ — stable request semantics, uncertain outcomes and duplicate protection.
- Google SRE Workbook, Implementing SLOs: https://sre.google/workbook/implementing-slos/ — select user-facing indicators and targets; no claimed achieved SLO.
- PostgreSQL standby replication documentation: https://www.postgresql.org/docs/current/warm-standby.html — asynchronous replication windows and lag, not universal to every database.
- AWS Builders Library, Timeouts, retries and backoff with jitter: https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/ — bounded retries and spread schedules; diagram timings relative only.

No actual benchmark, customer data, incident, system source code, cost estimate or provider-specific guarantee.
