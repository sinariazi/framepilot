# Why Distributed Systems Fail in Unexpected Ways

Planning: 132 WPM from owner listening benchmark, not a calibrated duration guarantee. 762 words; 350 seconds planned.

## booking-01 — Did the booking succeed? (21.6 s, 47 words)

You click confirm on the last available seat, and the booking page starts waiting. The screen reports a timeout, but the database may already have saved your reservation. You could be looking at a successful purchase disguised as an error. How can we tell what really happened?

## booking-02 — The normal booking path (21.6 s, 47 words)

First, your browser sends a reservation request to the booking service, identifying the seat and intended purchase. The service asks its database to reserve the seat, and the database commits if the seat is available. The confirmation returns to the service, which can then answer the customer.

## booking-03 — Same timeout, different worlds (21.6 s, 47 words)

Imagine the connection breaks before the service reaches the database. The seat stays free, but the browser sees an error. In another possible history, the database commits first, and the confirmation is lost. Both histories look identical to the customer. A timeout alone cannot tell them apart.

## booking-04 — A retry can duplicate work (23.0 s, 50 words)

A tempting fix is to repeat the request whenever an answer goes missing. The first attempt may already have finished. If the service treats the retry as a new purchase, it may create another booking or charge. Preventing double seat allocation does not automatically prevent every other duplicate side effect.

## booking-05 — One operation, two attempts (22.1 s, 48 words)

Instead, choose an operation identity before sending the request. Call our example booking key forty two. The first attempt carries that key to the service, along with the seat and purchase parameters. If the connection fails, the next attempt carries the same key and intent, not another booking.

## booking-06 — A durable result for each key (24.8 s, 54 words)

Save the request key and booking result in the same local transaction as the reservation, so they commit together. When a duplicate request arrives, look up the existing result and return it instead of reserving again. If the same key arrives with different parameters, reject the conflict rather than silently accepting a different purchase.

## booking-07 — Concurrent requests need a guard (23.4 s, 51 words)

Two copies of the request can arrive almost simultaneously, before either has observed a saved result. A database uniqueness constraint and transaction can arbitrate ownership of the operation key, instead of checking outside the transaction. The losing attempt waits or reads the committed outcome. It must not repeat the side effect.

## booking-08 — Retries can amplify an outage (23.4 s, 51 words)

Even a safe retry can hurt availability. Suppose three layers each make up to three attempts, including the original call. Independent retries can generate twenty seven calls to the deepest service under persistent failure. That extra work lands where capacity is already scarce. Retry safety and retry volume are different problems.

## booking-09 — Backoff, jitter and a limit (23.9 s, 52 words)

Do not retry forever. Give the operation a deadline and concentrate retries at one responsible layer. Increase the wait after failures and add randomness, so clients do not all return at the same instant. When the retry budget expires, stop creating new work. Surface an honest pending state or a known failure.

## booking-10 — One transaction is not the whole system (25.3 s, 55 words)

So far, the booking database has been our source of truth. A purchase may require a separate payment service. The reservation can succeed while payment is uncertain, because these systems do not share one ordinary local transaction. Model the purchase as durable intermediate states. Confirm the whole booking only after the required outcomes are known.

## booking-11 — Dual writes can leave a gap (24.4 s, 53 words)

The payment service needs to learn about a new reservation. Separate database and message writes leave a failure gap. Instead, store an outbox event in the same transaction as the booking. Both commit, or neither does. A background process can later publish committed events, even if the original service crashes before sending them.

## booking-12 — Duplicate event delivery is possible (22.5 s, 49 words)

The relay reads the committed event and sends it to the message broker. If the relay crashes after publishing but before recording progress, it may publish that event again. Both copies can reach the worker. Use durable deduplication: the outbox closes the write gap, not the duplicate delivery problem.

## booking-13 — Recovery is a business process (23.9 s, 52 words)

A recovery worker queries the payment service using the original purchase identity, rather than starting a fresh charge. If payment is confirmed, finalize the reservation. If cancellation is necessary, compensation may release the seat or request a refund. Compensation can also fail, so it needs durable state and its own retry rules.

## booking-14 — Make uncertainty observable (23.9 s, 52 words)

When investigating an incident, separate the logical operation identity from the identity of each network attempt. Correlate traces and durable workflow records to learn what committed, where work stopped, and whether reconciliation remains outstanding. Test by deliberately losing replies and restarting workers. A happy path test cannot establish that recovery is correct.

## booking-15 — Return to the customer (24.6 s, 54 words)

Back at the booking page, the timeout no longer has to mean failure. Show that the result is being checked. Once both outcomes are verified, the customer receives one confirmed reservation, or an accurate explanation of what happened. Reliable distributed systems do not eliminate uncertainty. They preserve enough identity and state to resolve it.
