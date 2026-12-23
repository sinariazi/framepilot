# Monolith vs. Microservices: When Should You Split Your Application?

Checked 2026-12-22. All shop actions, records, pricing and code are original hypothetical examples. No actual product or brand is represented, no production measurements or cost savings are asserted.

## Claim/source audit

- Chapters 01–03: [Microsoft: Common web application architectures](https://learn.microsoft.com/en-us/dotnet/standard/modern-web-apps-azure-architecture/common-web-application-architectures) — Single deployment may contain logical layers and replicate as a unit. The exact module names, jacket and release story are fictional.
- Chapters 01–08: [Microsoft: Microservices architecture style](https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/microservices) — Independent releases and scaling are potential benefits; compatibility, network, testing and operations are tradeoffs. There is no universal speed or cost advantage.
- Chapters 02, 06: [PostgreSQL: Transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html) — Local transactional work is atomic when committed as one transaction; outside calls are not rolled back by that local database. SQL shown is non-executable pseudocode.
- Chapters 04: [Microsoft: Strangler Fig pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/strangler-fig) — Incrementally route selected capabilities to new services; rollback depends on actual migration and data compatibility.
- Chapters 05: [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests) — Example of a provider-specific stable idempotency key. The generic shop does not depict Stripe, and no universal indefinite retry guarantee is asserted.
- Chapters 06: [Microsoft: Data considerations for microservices](https://learn.microsoft.com/en-us/azure/architecture/microservices/design/data-considerations) — Separate service-owned data contracts; separate physical servers are not required.
- Chapters 06: [AWS Prescriptive Guidance: Saga patterns](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-patterns.html) — Local transactions and compensation with orchestration or choreography. Compensation is business logic and is not an automatic global rollback.
- Chapters 06: [AWS Prescriptive Guidance: Transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) — Write durable event intent with business data; relay publishing may duplicate and consumers must be designed for that.
- Chapters 07: [OpenTelemetry: Context propagation](https://opentelemetry.io/docs/concepts/context-propagation/) — Propagated context enables correlated traces across processes; instrumentation must actually be configured.
- Chapters 07: [Microsoft: Circuit Breaker pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker) — Bounded remote work and circuit breaking can limit cascading failures; operational tuning and testing are required.

## Worked comparison

Scenes 8–9: assume two complete shop replicas currently run, catalog alone requires six instances while orders/payments each require two. Expanding full replicas to six implies six copies of every module; independent replicas allow six/two/two under these assumptions. These counts do not model CPU, memory, money, throughput, shared dependencies or network overhead.

## Scope and limitations

All diagrams are original conceptual/illustrative execution, not live systems. Code is inert pseudocode or incomplete SQL/JSON teaching snippets, not executable checkout logic. API changes require consumer compatibility, independent service releases need explicit data ownership, and retries, outbox publishing and sagas need real failure recovery. The particular architecture recommendation is a decision framework, not a universal rule.
