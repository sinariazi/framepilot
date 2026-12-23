# Monolith vs. Microservices: When Should You Split Your Application?

Michael / en-us / 1.0x. Planned 720 seconds in 29 scenes; 1578 words, 132.79 WPM planning estimate after 7.00s interscene allowance. Actual speech and duration remain unmeasured.

## 01 | The release that stops the shop

### mono-long-01 — 24.6 s / 54 words

A customer is trying to buy a jacket from our fictional online shop. At the same moment, the engineering team has a small payment fix ready to release. The catalog, inventory and checkout live in the same deployable application. Do we really need to rebuild and release all of that just to fix payments?

### mono-long-02 — 23.3 s / 51 words

That question is the heart of this architecture decision. A monolith offers a simple unit of deployment, while services can make separate deployments possible. Neither option is automatically faster or more reliable. We will follow the same shop through both designs and see precisely which costs move when we split it.

## 02 | What a monolith actually is

### mono-long-03 — 24.2 s / 53 words

Start with the shop before the split. A browser sends an order request to the application, which runs the order and inventory logic in its own process. The application writes the relevant data to its database. A monolith can have many source files and internal modules, even though its business logic ships together.

### mono-long-04 — 23.7 s / 52 words

A single deployable does not have to mean one giant source file. Here the order module owns order rules, inventory owns stock rules, and payments owns payment logic. Give each module a clear public interface and restrict access to its implementation. You can test these modules separately while still packaging them together.

### mono-long-05 — 24.6 s / 54 words

Consider an order and an inventory reservation that both use the same transactional database. If the stock update fails, the local transaction can roll back the order insert too. That guarantee applies to operations inside the transaction, not to an external payment provider. Keeping related database work together can be a real architectural advantage.

### mono-long-06 — 22.8 s / 50 words

Now imagine that the payment team fixes a validation bug. The pipeline runs tests, builds the shop artifact and rolls out a new version of the application. Even the unchanged catalog code appears in that artifact. This does not necessarily mean downtime, because a rolling deployment can replace instances gradually.

## 03 | Scaling and the extraction trigger

### mono-long-07 — 23.3 s / 51 words

A monolith can scale horizontally. Put two copies behind a load balancer and send each request to an available instance. If sessions and durable state are handled appropriately, either copy can serve the same customer. This increases application capacity under the right workload, but does not remove a shared database bottleneck.

### mono-long-08 — 27.4 s / 60 words

Suppose a load test in our hypothetical shop identifies catalog browsing as the only compute bottleneck. Two complete shop replicas are already running. We need six catalog workers but only two workers for each of the other modules. With identical full replicas, six copies also carry six instances of the other modules. These are illustrative counts, not a real benchmark.

### mono-long-09 — 24.6 s / 54 words

If catalog becomes an independent service, we can give it six replicas. Orders and payments can remain at two each, assuming no additional constraint changes. The potential advantage is narrower resource allocation, not an automatic cost saving. Extra network calls, infrastructure and deployment tooling still consume resources, so measure before and after the extraction.

## 04 | Extracting the first service

### mono-long-10 — 24.6 s / 54 words

A service boundary should reflect a business capability. For the shop, catalog owns product descriptions and searchable product information. Orders owns the purchase lifecycle, and inventory owns the available quantity. Do not create a service for every database table or source class. A capability should expose a meaningful contract and have a clear owner.

### mono-long-11 — 24.2 s / 53 words

Extract the catalog read path first, because it is already relatively independent. A request router can direct product browsing to the new catalog service while checkout stays in the original application. This is a gradual replacement, rather than a full rewrite. Keep an explicit rollback and measure the result before moving another capability.

### mono-long-12 — 26.0 s / 57 words

A new deployment boundary changes what can be released independently. The catalog team can publish a compatible update without rebuilding the order application. The contract still matters: consumers may depend on response fields or behavior. If every change requires multiple teams to release in lockstep, the deployment diagram is distributed, but the release process remains tightly coupled.

### mono-long-13 — 25.1 s / 55 words

Version changes need a migration strategy. For example, add an optional response field while keeping the existing field available to old consumers. Deploy and verify the consumers before removing a field they still require. An interface is not independent just because it uses a web protocol. Compatibility is a property of the contract over time.

## 05 | The network changes failure

### mono-long-14 — 24.2 s / 53 words

Inside a modular monolith, calling the payment module may be an ordinary function call. After extraction, asking the payment service to authorize an order may require a network request. Now there is serialization, connection management and a remote response to consider. A remote timeout does not tell the caller whether the operation completed.

### mono-long-15 — 24.6 s / 54 words

Suppose the order service sends a payment authorization request. The payment service may finish the operation, but the response can be lost before the order service receives it. From the caller's point of view, the outcome is unknown. Repeating a charge as if the first request never happened can produce a serious business error.

### mono-long-16 — 24.6 s / 54 words

Use an operation identifier that remains stable for the intended payment. If the payment service or provider supports idempotency, it can recognize a repeated attempt and return its existing result under the relevant rules. When the outcome is uncertain, query or reconcile it. A retry policy must preserve the identity of the original operation.

### mono-long-17 — 26.5 s / 58 words

Look at the order path as a sequence of remote calls. Suppose orders calls inventory, which in turn calls payments. Each remote call adds a delay and a possible failure. Some operations can be parallelized or moved out of the immediate response path, but only when business rules allow it. A very chatty service boundary deserves another look.

## 06 | Data ownership and consistency

### mono-long-18 — 24.2 s / 53 words

Separating code but keeping direct access to every service's tables can recreate the coupling in the database. Orders and payments should have clear ownership over their persistent state. That does not necessarily mean separate physical database servers. Separate schemas or databases with controlled access can establish ownership without forcing a different technology everywhere.

### mono-long-19 — 26.9 s / 59 words

Now the order service cannot use its own database transaction to roll back a payment service's separate commit. Consider an order that is reserved locally but whose payment is rejected. The system needs a business-level recovery, such as releasing the reservation and marking the order canceled. That recovery itself can fail and must be designed to resume safely.

### mono-long-20 — 24.6 s / 54 words

A saga organizes a workflow into local transactions and follow-up actions. An orchestrator can record which step has completed and decide what to do next. Another design lets services react to events, with no central workflow coordinator. Neither is a magic rollback: a compensating action has its own business meaning and failure behavior.

### mono-long-21 — 24.6 s / 54 words

There is another problem when a service writes to its database and separately publishes an event. If the write succeeds and the process crashes before publishing, the other services never see the order event through that attempt. Publishing before committing creates the opposite danger. We need to connect durable intent to the database transaction.

### mono-long-22 — 22.8 s / 50 words

The transactional outbox stores the business update and an event record in the same local transaction. A separate relay reads committed event records and publishes them to the broker. The publish and the relay's checkpoint are still separate operations, so duplicates remain possible. Consumers must handle repeated event identities safely.

### mono-long-23 — 26.0 s / 57 words

The relay now reads an unpublished event from the outbox. It sends the event to the broker, which can deliver it to an interested consumer. If delivery occurs twice, the consumer can use an event identifier and a durable record of processed effects. Exactly once business behavior depends on the entire design, not just the broker label.

## 07 | What the operational cost looks like

### mono-long-24 — 24.2 s / 53 words

A checkout problem used to be investigated inside one application process. After extraction, a request may cross several services before it completes. Propagate a trace identifier and collect correlated logs, metrics and traces across the path. That makes it possible to connect a customer-facing delay with the specific dependency that caused it.

### mono-long-25 — 25.1 s / 55 words

Do not mistake service separation for automatic fault isolation. If an unavailable payment service consumes all the order service's workers, unrelated requests may also suffer. Set suitable deadlines, bound concurrent work and use circuit breakers where justified. Then test the real failure path, including recovery, rather than assuming the new boxes make the system resilient.

### mono-long-26 — 24.6 s / 54 words

More deployments also mean more operational responsibilities. Each independent service needs a build and release process, monitoring, configuration, access control and a recovery plan. Shared platform tooling can reduce repetitive work, but it does not eliminate service ownership. A small team may spend more time maintaining that infrastructure than it saves through separate releases.

## 08 | Decide with evidence

### mono-long-27 — 26.9 s / 59 words

Before splitting another module, measure the problem you are trying to solve. Track how long releases take, how often coordinated releases block a team, and which resources are saturated. Compare latency, failure recovery and operational effort before and after a limited extraction. If the change does not improve the identified constraint, the new boundary may not be worth keeping.

### mono-long-28 — 26.0 s / 57 words

For an early shop run by a small team, start by considering a modular monolith. Keep the boundaries clean, keep database ownership understandable and automate the release. When the catalog has a proven scaling problem or independent team ownership, extract that capability if the benefit justifies the new network and data costs. The two approaches can coexist.

### mono-long-29 — 25.8 s / 56 words

Return to the customer buying the jacket. The architecture is successful when the customer receives a correct, timely answer, and the engineering team can change the system without avoidable risk. A service split is one tool for achieving that outcome. For your own application, which boundary would you split first, and what evidence would justify it?
