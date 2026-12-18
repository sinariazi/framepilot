# Load balancing during a ticket sale

Reviewed 18 December 2026. Maya, Leo, the sale and the measurements are fictional. The design combines examples from different products. No single implementation or benchmark is implied.

## Routing and affinity (01–16)

- [NGINX HTTP balancing](https://nginx.org/en/docs/http/load_balancing.html) describes round robin, weighting and least connections. Equal rotation assumes one decision per request, equal weights and stable eligibility. Weighted shares describe an ideal cycle. Active connections and outstanding requests are distinct observations.
- [AWS network balancing](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/introduction.html) illustrates TCP flow selection. [HTTP/2, section 5](https://www.rfc-editor.org/rfc/rfc9113.html#section-5) explains concurrent streams. The connection example describes one hop. Termination and upstream protocol choices can change what a target sees.
- [Application listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html) and [target group attributes](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-target-group-attributes.html) illustrate application routing, least outstanding requests, affinity and draining. The simplified counts ignore implementation-specific conversion, sticky binding and ties. Cookie affinity does not replicate a local basket.
- Illustrative serial workers with no other delays occupy 10 × 10 = 100 ms versus 9 × 10 + 910 = 1,000 ms. These are batch totals including blocked time. The later weighting example resets the capacity assumptions.

## Health, overload and retries (17–24)

- [Health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html) test a configured endpoint with thresholds. Healthy status cannot certify a checkout. Removing a target here is deliberate draining. Actual behavior varies, including fail-open routing when every registered target is unhealthy in this AWS example.
- For the illustrative distribution, (90 × 20 + 10 × 1,000) / 100 = 118 ms. The nearest-rank 95th percentile is 1,000 ms. Compare like operations across targets and check sample size.
- [Google SRE on cascading failures](https://sre.google/sre-book/addressing-cascading-failures/) explains the danger of moving load onto survivors. Steady fluid model with no shedding, cancellations or retries and comparable requests. At 240 requests/s three targets receive 80 each. Two receive 120 each and complete 200 combined per second, leaving 40 × 10 = 400 waiting after ten seconds. Real workers and queues are finite. A waiting room needs its own capacity and fairness policy.
- [AWS on retries and jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) covers retry amplification and staggered backoff. Retry only suitable operations within a bounded deadline.

## Booking correctness and recovery (25–31)

- [Idempotent requests](https://docs.stripe.com/api/idempotent_requests) gives one provider example. The local design assumes durable atomic key and order storage, matching input, customer isolation, concurrent duplicate handling and sufficient retention. Provider rules vary. A different buyer can still compete for the same seat.
- [Unique constraints](https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-UNIQUE-CONSTRAINTS) support one confirmed row per non-null performance and seat pair in one authoritative table. [Locking](https://www.postgresql.org/docs/current/explicit-locking.html) explains conflicting writes and transaction duration. A second worker holds the conflicting lock in the replay. A temporary hold must be enforced, expire safely and support recovery if the payment succeeds after expiry. The proposed change reduces lock duration, with no promise of eliminating external latency. Confirm under controlled load.
