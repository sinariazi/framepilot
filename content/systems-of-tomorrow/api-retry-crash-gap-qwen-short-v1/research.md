# Why Retrying an API Can Charge You Twice — research and factual boundary

Reviewed 2026-12-29. Audience: backend engineers and system-design learners. This is an original illustrative failure scenario, not financial advice, real payment records, a particular provider incident, or a recommendation to retry a real charge blindly.

## Claim map

| Scene | Claim | Evidence and constraints |
| --- | --- | --- |
| charge-01 | A lost response does not imply the original effect failed; reissuing an unsafe POST can duplicate a charge. | RFC 9110 §9.2.2 distinguishes idempotent methods and cautions against automatic retries of non-idempotent methods when the original application is unknown. The two request and two charge counts are a hypothetical case, not a frequency or measurement. |
| charge-02 | Generate a stable logical-operation key and send the same parameters on retries. | AWS Builders' Library describes caller-provided identifiers and parameter mismatch validation. Stripe documents idempotency keys; semantics differ by API version and endpoint. K-A and K-B label attempt A/B carrying K, not different actual keys. |
| charge-03 | Concurrent requests can both miss a saved result; an atomic ownership/uniqueness claim must arbitrate the original local operation. | AWS explains the need for atomicity around idempotency state and related mutations. The claim is local, not an atomic distributed payment transaction. A production claim also requires durable state, recovery of abandoned ownership, scoped keys, conflict handling and expiry rules. |
| charge-04 | A remote processor can commit a charge before the calling service persists the outcome. | The API response and local record are separate failure boundaries. The illustrated state is a possible history, not actual observed data. A local unique claim alone cannot determine a remote result after a crash. |
| charge-05 | Recover the original payment using the same stable downstream operation identity where supported, rather than issuing a new independent charge. | Stripe documents retry semantics for v1 and v2; a successful response can be recovered according to that contract. The K/C1 lookup is a conceptual view of reconciliation, not a claim that a universal GET-by-idempotency-key endpoint exists. Use the actual provider's supported retry or lookup/status mechanism, exact payload/key, and validity window. If outcome remains unknown, reconcile rather than invent a new charge. |
| charge-06 | Within documented provider guarantees, two attempts for one intended payment can produce one charge. | Conditional demonstration only. Idempotency constrains intended effects, not network delivery, all logs or all arbitrary side effects. No universal exactly-once claim. |

## Direct sources

- IETF RFC 9110, HTTP Semantics (June 2022), §9.2.2: https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2
- AWS Builders' Library, Malcolm Featonby, Making retries safe with idempotent APIs, accessed 2026-12-29: https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/
- Stripe API reference, Idempotent requests, accessed 2026-12-29: https://docs.stripe.com/api/idempotent_requests

No external artwork, customer data, copied diagrams or quoted narration; the illustrative labels and script are original. The prior channel video "Why Retrying a Payment Can Charge You Twice" already explains the introductory retry/key pattern. This follow-up centers on concurrent ownership, the external processor crash gap and recovery of the original result, with a different six-scene visual treatment. The old project is preserved.
