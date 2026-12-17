# Factual and visual evidence

Checked 2026-12-17. This is the original approved checkout explanation, not a claim about a real merchant or a benchmark. The preserved script distinguishes conditional guarantees and illustrative states. These primary sources support the mechanisms, not universal product behavior.

| Scenes | Evidence and limitations |
| --- | --- |
| 1–7 | [HTTP Semantics, RFC 9110 §15.3.3](https://www.rfc-editor.org/rfc/rfc9110.html#name-202-accepted): acceptance does not mean completion; timeout does not establish the remote outcome. [AWS Builders' Library, timeouts, retries and backoff with jitter](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter): retries can worsen load and side effects require care. |
| 8–12 | [RabbitMQ publisher confirms](https://www.rabbitmq.com/docs/confirms): publisher confirmation and consumer ACK are different; durability depends on contract/configuration. [AWS transactional outbox guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html): committed intent and relay can solve the dual-write problem but repeated publication still needs handling. |
| 13–18 | [RabbitMQ consumers](https://www.rabbitmq.com/docs/consumers), [publisher confirms and prefetch](https://www.rabbitmq.com/docs/confirms), [Amazon SQS visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html): push, receive, outstanding delivery and visibility are product-specific; prefetch and consumer policy bound outstanding work. |
| 19–24 | [Apache Kafka design and delivery semantics](https://kafka.apache.org/design/): transactions have an explicit boundary; external destinations need cooperation. [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) and [INSERT / ON CONFLICT](https://www.postgresql.org/docs/current/sql-insert.html): atomic conflict handling and the effect must be coordinated; the displayed pseudocode is inert and not a production SQL recipe. |
| 25–30 | [AWS Builders' Library retry guidance](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter), [SQS outage recovery](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/designing-for-outage-recovery-scenarios.html): bounded recovery, backoff/jitter and visibility are separate. |
| 31–36 | [RabbitMQ dead letter exchanges](https://www.rabbitmq.com/docs/dlx), [SQS CreateQueue redrive policy](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/APIReference/API_CreateQueue.html): dead lettering depends on configuration and guarantees; redrive requires investigation and controlled recovery. |
| 37–42 | [SQS FIFO group delivery logic](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-understanding-logic.html), [Kafka design](https://kafka.apache.org/design/): ordering scope, retries, grouping and completion are distinct; an ordinary work queue is not necessarily a retained log. |
| 43–48 | Synthesis of the above; separate acceptance, durable publication, business result and ACK, retry/isolation and observations. No vendor-specific guarantee or operational performance claim. |

## Explicit illustrative data

- Scene 18: hypothetical one job per worker and fixed downstream cap of four concurrent jobs. Values min(worker count, 4) = 2, 4, 4 for 2, 4, 8 workers. No observed throughput or capacity recommendation.
- Scene 30: hypothetical 12 pending jobs, zero new arrivals, one hold interval, then process 2, 3, 4 and 3. Backlog is 12, 12, 10, 7, 3, 0. No wall-clock interval, actual workload, latency or performance claim.
- Example message records, keys, phases, token identities, pseudocode and normalized retry positions are original explanatory examples. They are not real logs, live measurements, actual transactions, executable code or third-party quotations.
- The script's payment API language is explicitly conditional on its documented idempotency/retention/conflict contract; no particular provider implementation or outcome is claimed.
- The qualified generic standard artwork is retained only for private review. Publication requires actual rights, visual and factual acceptance, including legibility of technical panels and accurate final captions.
