# Apache Kafka Explained: How Event Streams Survive Failures

Original narration. Planned 802 seconds; measured timing pending.

## The order that survived a crash

### kafka-01 — One order, two problems (25.3s planned, 53 words)

Imagine a busy online store. A customer buys a pair of headphones. The checkout publishes an order event, the broker stores it, and the shipping worker reads that event. Everything looks normal. Now imagine that the broker fails, or the shipping worker crashes halfway through its job. Two failures, two very different problems.

### kafka-02 — The missing confirmation (25.3s planned, 53 words)

The first question is whether the event still exists after the broker disappears. The second is what happens when the worker disappears after acting on the event but before reporting progress. A system can preserve every event and still ship the same order twice. This is the distinction that makes Kafka worth understanding.

## A log, not just a queue

### kafka-03 — A durable event stream (24.8s planned, 52 words)

Apache Kafka is an event streaming platform. Think of a topic as a named stream of records. A producer appends a record to the stream. Shipping reads it as one subscriber, and billing can independently read that same record as another. Reading does not automatically erase the event. The original log remains.

### kafka-04 — The event envelope (25.3s planned, 53 words)

Our example record has an order identifier, a unique event identifier, and an event type representing a confirmed purchase. The order identifier can serve as the partition key. The event identifier lets the application recognize a specific business event. Those identifiers serve different purposes, even though they travel together in the same record.

### kafka-05 — Retention is a policy (25.3s planned, 53 words)

A shipping service can be offline while the record is retained. It can return later and continue from its progress marker. But once retention removes it, an old event cannot simply be fetched from that log again. Kafka is not an unlimited archive by default. Storage and retention policy define your replay window.

## How one stream scales

### kafka-06 — Split the topic (25.8s planned, 54 words)

How do you scale a log when a single machine cannot handle the traffic? Kafka divides a topic into partitions. Suppose the first order goes into partition zero. The next key selects partition one, and a third key can select partition two. Each has its own ordered log, so different partitions can progress independently.

### kafka-07 — Millions of events, divided (26.7s planned, 56 words)

Imagine three million incoming events per minute. In one hypothetical skewed case, all three million events go to the same partition. In a perfectly balanced split across our three partitions, each receives one million per minute. This is workload arithmetic, not a measured Kafka throughput benchmark. Hardware, replication, batch size and processing cost determine achievable capacity.

### kafka-08 — Ordering inside a partition (24.3s planned, 51 words)

Imagine that order A is confirmed and then cancelled. With a stable key routing strategy, the confirmation comes before the cancellation in the same partition if the producer writes them in that order. The other partition might meanwhile receive another customer's purchase. There is no single global ordering across all partitions.

### kafka-09 — Choose your key carefully (27.2s planned, 57 words)

With a stable partition count and routing strategy, using the same order key helps related events share a partition. This is useful when the order lifecycle matters. A very popular key, however, can funnel too much traffic into one partition. Adding machines does not automatically resolve a bad distribution of keys. More parallelism is a design choice.

### kafka-10 — Parallel logs, separate offsets (26.7s planned, 56 words)

Each partition assigns its own offsets to the records it contains. The first partition might have a record at offset twelve, and the second partition could have a completely different record at offset twelve. An offset identifies a position inside one partition. It is not a globally unique event identifier. The partition identity belongs with it.

## What a broker failure really means

### kafka-11 — Copies of one partition (25.8s planned, 54 words)

Partitions solve parallelism, but they do not automatically protect against losing a machine. In our example, a partition has three replicas on different brokers. The producer sends a record to its leader. The first follower fetches the new record, and the second follower fetches it independently. This is replication, rather than three independent partitions.

### kafka-12 — The weak acknowledgement (25.3s planned, 53 words)

If the producer only waits until the leader acknowledges its local append, the acknowledgement can arrive before the follower has copied that record. If the leader fails at that instant, the acknowledged record may be lost during failover. A successful response from one broker is not the same as a replicated durability guarantee.

### kafka-13 — The stronger acknowledgement (23.9s planned, 50 words)

Instead, configure the producer so it waits for the in sync replicas to acknowledge the append. In our simple picture, the leader and its eligible follower both have the record. The producer only then reports success. This is the all acknowledgements setting. The actual set of in sync replicas matters.

### kafka-14 — A minimum of two (28.6s planned, 60 words)

Suppose the replication factor is three and the minimum in sync replica count is two, using the conventional in sync replica policy. Initially three copies are in sync. When one replica leaves the set, writes can still succeed with two. If only the leader remains in sync, the all acknowledgements write must fail instead of pretending it is safely replicated.

### kafka-15 — New leader, same retained log (26.2s planned, 55 words)

Now the old leader fails after the robustly acknowledged append. Under normal clean leader election, a surviving eligible replica becomes leader. The clients discover the new leader and reconnect. They can experience a temporary outage during election. The point is not that failure is invisible. The point is that the replicated log can survive it.

### kafka-16 — A durability choice, not magic (26.7s planned, 56 words)

Here is the illustrative configuration behind that choice. Enable producer idempotence, allow retries, and request all acknowledgements. Then set the minimum in sync replica count on the topic or broker configuration, with enough replicas. These settings address particular failure modes. They do not promise survival if every relevant copy is destroyed or retention deletes the event.

## Consumers scale differently

### kafka-17 — Two independent subscriptions (28.1s planned, 59 words)

Now the log is safe enough for our example, and we need to process it. Shipping fetches events through one consumer group. Billing fetches events through another group. Each group maintains its own committed positions. One team's progress does not consume the other team's copy of an order event. This is why a single stream can serve independent workflows.

### kafka-18 — Share partitions in one group (24.8s planned, 52 words)

Inside a standard consumer group, one worker reads the partitions assigned to it. Another worker can own different partitions. A partition is assigned to at most one active member of that group at a time under normal group assignment. Several partitions can belong to one worker. The group's assignment distributes the work.

### kafka-19 — Three partitions, extra worker (26.7s planned, 56 words)

With three partitions and one consumer, one worker handles all three assigned logs. With three workers in the group, those three workers share the partitions in a balanced example. Adding a fourth worker cannot create another active partition assignment. At least one member will have no partition to process. Partition count bounds this type of parallelism.

### kafka-20 — Lag is a signal (26.7s planned, 56 words)

When new events arrive faster than a group makes progress, consumer lag grows. Imagine the end position is one hundred twenty and the committed next position is one hundred. The illustrative difference is twenty records, not twenty seconds. When the worker catches up, the difference falls. Monitor lag per partition, and investigate processing time as well.

## The crucial crash window

### kafka-21 — Read and commit (25.3s planned, 53 words)

Consider our order event again. The worker reads the record from its assigned partition. After successful processing it records its progress by committing the next offset from which it should resume. That commit is separate from the business effect unless a system deliberately makes them atomic. This gap creates the second failure problem.

### kafka-22 — Commit first, lose work (26.2s planned, 55 words)

If the consumer commits the next offset before shipping the order, then the worker crashes before completing the operation, a replacement may resume after the unprocessed record. The data may still exist in Kafka, but the normal committed position skips it. This is an at most once processing tradeoff: avoiding replay can risk missing work.

### kafka-23 — Act first, repeat work (24.8s planned, 52 words)

Instead, shipping creates a shipment and commits its database transaction before committing its Kafka offset. Now the worker fails in between those operations. On recovery a new worker reads the same record again from the old committed position. Without duplicate handling, it may create another shipment. At least once processing allows replay.

### kafka-24 — Make replay harmless (25.3s planned, 53 words)

To make replay safe, use the stable event identifier as a deduplication key. In the same transaction, record that identifier and create the shipment row, with a unique constraint that prevents a second successful insert for the same event. If the identifier already exists, the worker can finish without repeating that database effect.

### kafka-25 — One shipment, then commit (25.3s planned, 53 words)

On the replay, the duplicate is recognized and the stored shipment remains unchanged. The worker then commits the next position. We now have a repeatable processing strategy with one logical database outcome. Sending an email or calling an outside carrier is a separate side effect. Those operations need their own idempotency or coordination.

### kafka-26 — Producer retries are different (26.7s planned, 56 words)

There is another form of duplication. Suppose an acknowledgement is lost after the producer successfully appends a record. If the same producer retries that send, Kafka's idempotent producer can prevent a duplicate append within its supported producer session. This does not deduplicate separate business requests by event identifier, or make a consumer's external side effects atomic.

## Exactly once and the real design

### kafka-27 — Transactions within Kafka (24.8s planned, 52 words)

For a workflow that reads an input record, transforms it, and writes an output record back to Kafka, transactions can go further. The application writes the output and commits its input offsets as part of one Kafka transaction. Both become committed together, rather than managing unrelated commits with an unprotected crash window.

### kafka-28 — The visibility boundary (27.2s planned, 57 words)

If the transaction aborts, a consumer using read committed isolation cannot see its aborted output, and that transactional offset update does not take effect. When the transaction commits, the output and the offset advance together. This is a powerful Kafka to Kafka guarantee. It does not automatically extend to your external database, payment provider, or shipping carrier.

### kafka-29 — Where the pattern belongs (26.2s planned, 55 words)

Kafka is useful when independent workflows need to react to a durable stream, replay history, or process high volumes of events. When an immediate answer matters, a request and response interface may still be necessary. In many real systems both coexist. Design the boundary around what the customer needs now and what can finish later.

### kafka-30 — Your production checklist (26.2s planned, 55 words)

Before trusting this architecture, test the broker failure after an acknowledged write. Then test the worker crash immediately after the shipment transaction commits. Finally check business uniqueness, not just the number of records in the log. Watch partition health and lag. If this kind of engineering breakdown helps, subscribe for the next system design episode.

### kafka-31 — The order reaches its destination (24.5s planned, 51 words)

Return to our customer. Under our stated durability assumptions, the durable log preserves the accepted event. The recovered worker continues from its committed position and safely handles any replay. The shipment leaves once because the application controls the business effect. Kafka provides the event foundation. Your architecture decides what survival means.
