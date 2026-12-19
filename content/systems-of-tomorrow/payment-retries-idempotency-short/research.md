# Research: payment retries and idempotency

Reviewed 2026-12-19. Original generic worked example, not a reconstruction of a commercial payment provider.

- [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests): connection errors can leave the result unclear; a client-generated operation key enables retries within the API contract; Stripe v1 saves the original status and result after execution begins, checks matching parameters, and can prune keys after at least 24 hours. API v2 has different retry semantics. The script avoids provider-specific retention periods and does not promise universal exactly-once delivery.
- [AWS Builders’ Library: Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/): caller-supplied request identity, safe concurrent processing, and durable association of identity and mutation are important for side-effecting retries. A key alone is not atomicity.
- Payment labels PAY A, PAY B, K42, outcome records and relative timeline positions are invented illustrative data, not real payments, telemetry, prices, or measured timestamps.
- Distinguish lost response from failed execution; a blind retry only *may* produce a duplicate. Safe retries are limited by the actual service's documented semantics, key retention, parameter matching, and concurrent handling. No monetary advice, provider recommendation, or universal guarantee.
