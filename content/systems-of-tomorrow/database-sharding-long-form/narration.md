# Database Sharding Explained: How Databases Scale

Original externally authored narration. Planned 600 seconds, 1920 × 1080 at 30 fps. Kokoro af_sarah, 1×; measured calibration 162.22523884841604 WPM. Reserve 0.25 sec between scenes. 1621 words vs 1603 target; all per-scene budgets within calibrated range. Actual speech and captions pending.

## The bottleneck

### sharding-long-01 — One database, growing traffic

Planned 19.6 s; 53 words (target 52).

Imagine an online marketplace that starts with one database. Customers browse products, place orders, and check their history. Every request goes through the same store. Growth is good, until storage and write demand exceed what one machine can comfortably handle. How do you add capacity without turning every query into a distributed problem?

### sharding-long-02 — Scale up or scale out

Planned 19.6 s; 53 words (target 52).

The simplest response is to scale up. Give the database more memory, faster storage, or a more powerful processor. That is often the right first move. But eventually the largest practical machine may become too expensive or too limited. Scaling out means distributing responsibility across machines. Sharding is one way to do that.

### sharding-long-03 — Partitioning versus replication

Planned 18.9 s; 51 words (target 50).

Before we split anything, distinguish two ideas. Replication copies the same data to multiple locations. Those copies can help availability and sometimes read throughput. Sharding divides a logical dataset into different subsets. Each shard can itself have replicas. These techniques solve different problems, and real distributed databases frequently combine the two.

## How sharding works

### sharding-long-04 — Split the logical dataset

Planned 20 s; 54 words (target 53).

Now take our customer table. Instead of storing every row together, assign customers to three range shards. The first owns the lowest identifiers, the second owns the middle identifiers, and the third owns the highest identifiers. The logical table still exists, but physical ownership is distributed. We have partitioned the rows, not copied them.

### sharding-long-05 — The shard key

Planned 21.1 s; 57 words (target 56).

A shard key is the value or combination of values used to determine where a record belongs. Here it is the customer identifier. The routing rule maps that identifier to a shard. Notice that the key does not have to be identical to the primary key in every database product. Check the actual constraints of your system.

### sharding-long-06 — Route one customer request

Planned 20 s; 54 words (target 53).

Suppose a customer opens their order history. The request includes their customer identifier. A routing layer consults the shard mapping and sends the query to the owner of that customer's records. In this example the middle shard receives it. When a query exposes the right key, unrelated shards need not participate, reducing distributed work.

### sharding-long-07 — A targeted SQL query

Planned 20.7 s; 56 words (target 55).

Look at the query itself. An equality condition on the customer identifier supplies the routing key. The router can dispatch the request to the relevant shard, where normal query planning and indexing still matter. Sharding is not an index replacement. Even a perfectly targeted query can be slow if the local database performs an expensive scan.

## Choosing a shard key

### sharding-long-08 — Range sharding

Planned 20.4 s; 55 words (target 54).

Range sharding gives each shard an interval of key values. It is easy to understand and can preserve locality. A query covering nearby identifiers may touch only a small number of partitions. But a sequence of newly generated identifiers can concentrate inserts near the end of the range. The boundary choices and growth pattern matter.

### sharding-long-09 — Hash sharding

Planned 20.4 s; 55 words (target 54).

Hash sharding first transforms the key using a hash function, then maps the result to a partition. This can spread distinct keys more evenly when the hash and mapping are appropriate. The trade comes from locality. Adjacent customer identifiers may end up far apart, so a contiguous identifier range is less useful for targeting shards.

### sharding-long-10 — Directory-based routing

Planned 20 s; 54 words (target 53).

A lookup directory is another option. Instead of calculating the destination directly from the identifier, the system reads a maintained mapping. That allows flexible placement, such as assigning large customers their own partitions. The extra lookup and its consistency now become operational concerns. The directory needs a reliable strategy for caching, updates, and recovery.

### sharding-long-11 — Choose for the workload

Planned 20 s; 54 words (target 53).

A good key is not simply a field with many different values. Ask whether common queries contain the key, whether writes spread across its values, and whether related records benefit from being together. A key that looks beautifully balanced on a spreadsheet can still produce an overloaded shard. Workload distribution matters more than appearance.

## Hot shards

### sharding-long-12 — Illustrative: equal record counts

Planned 21.1 s; 57 words (target 56).

Here is a deliberately small example. Each shard owns one hundred customer records. If we judge the design only by row count, everything looks perfectly balanced. But these are records, not requests. A customer's popularity, activity level, or time of day may change how much work their shard actually performs. Equal storage does not imply equal traffic.

### sharding-long-13 — Illustrative: uneven request load

Planned 20.7 s; 56 words (target 55).

Now show a separate sample of one hundred requests. Most target shard A, while the other two receive far fewer. This is a hot shard. The problem is not that the partitions contain different quantities of rows. The requests are uneven. Adding another database without changing the mapping or workload would not automatically remove that concentration.

### sharding-long-14 — Hot key versus hot range

Planned 20.4 s; 55 words (target 54).

There are at least two causes worth separating. A hot range happens when several busy keys are concentrated in the same partition. Moving some of those keys may spread the load. A hot key is different. If one customer's activity overwhelms its owner, moving that entire customer may just move the bottleneck to another machine.

### sharding-long-15 — What can relieve a hot shard?

Planned 21.1 s; 57 words (target 56).

The remedy depends on why the shard is hot. Caching may absorb repeated reads when freshness requirements permit it. Splitting a range can distribute different busy keys. A composite key can sometimes spread one tenant's workload, at the cost of making queries more complex. Test the proposed change against actual requests rather than promising a universal fix.

## Distributed queries

### sharding-long-16 — When the query lacks a key

Planned 21.1 s; 57 words (target 56).

Our marketplace also has an administrative page that lists all recent orders. This query does not restrict a customer identifier. If there is no alternate index or other way to identify the relevant shards, the router may fan out to all of them. Each shard executes its part of the query. A coordinator then combines the results.

### sharding-long-17 — The cost of fan-out

Planned 21.1 s; 57 words (target 56).

A distributed query can require extra network traffic, work on several machines, and a merge step. Its response may depend on the slowest shard participating. This does not mean every distributed query is inefficient. Parallel execution can be useful. But the extra work and tail latency should be part of the design, especially for frequently called endpoints.

### sharding-long-18 — An alternate routing index

Planned 21.1 s; 57 words (target 56).

Consider searching for an order by its unique order identifier when the table is partitioned by customer identifier. A secondary mapping can associate the order with its customer or physical owner, if the system supports that design. Now the query can target a shard without already knowing the customer. Maintaining that mapping adds write and consistency responsibilities.

### sharding-long-19 — Keep related records together

Planned 21.8 s; 59 words (target 58).

If most operations load a customer and that customer's orders, consider partitioning both tables by customer identifier using a compatible placement rule. Related records can then live on the same shard. A join may be local instead of distributed. Co-location is a deliberate design choice, not a guarantee merely because two tables have columns with the same name.

## Transactions and failure

### sharding-long-20 — Single-shard transaction

Planned 21.8 s; 59 words (target 58).

For a purchase within one customer's partition, imagine creating an order and updating a customer-specific balance. If both changes belong to one shard, the database may execute them under its local transaction mechanism. The normal isolation and durability settings still matter. Keeping frequent transactional operations local can avoid cross-shard coordination without weakening the guarantees the application requires.

### sharding-long-21 — Coordinating across shards

Planned 21.1 s; 57 words (target 56).

Now imagine a business operation that must atomically change records owned by two separate shards. A local transaction on each machine is not automatically one atomic transaction across both. Some systems support distributed transactions and use coordination protocols. Others require the application to use a different workflow. Decide what guarantees the business operation truly needs before choosing.

### sharding-long-22 — What if one shard is unavailable?

Planned 20.7 s; 56 words (target 55).

Suppose one partition becomes temporarily unavailable. Requests targeting other shards may still work, if shared dependencies remain healthy. A query that needs the unavailable partition might fail or return a clearly defined partial result, depending on the system. Replication and failover can improve resilience, but sharding alone does not guarantee availability. Test those failure modes explicitly.

### sharding-long-23 — Backups and recovery

Planned 21.5 s; 58 words (target 57).

Operations change as well. A backup strategy must account for all partitions, not just the machine that happens to serve today's request. If recovery requires a consistent point across shards, the database and backup tooling must provide an appropriate mechanism. Restore tests are essential. A collection of backups is not proof that the distributed system can recover correctly.

## Resharding and growth

### sharding-long-24 — Resharding: move without losing data

Planned 21.1 s; 57 words (target 56).

When shard sizes or load change, you may need to change the partition mapping. A common online migration approach copies selected data to a new owner while tracking changes made during the copy. It then verifies the destination before switching routing. Specific databases use different mechanisms, but the principle is to keep ownership and data correctness aligned.

### sharding-long-25 — Verify before cutover

Planned 21.5 s; 58 words (target 57).

A migration is not complete just because records have been copied. Compare the destination with the expected source data, check that ongoing changes have caught up, and understand what happens to requests during the switch. Define how rollback works before the change begins. Keep the old copy only as long as the chosen migration and recovery policy requires.

### sharding-long-26 — Observe each shard

Planned 21.5 s; 58 words (target 57).

Averages are dangerous in a partitioned system. One machine might run near its limit while the average across the cluster looks comfortable. Observe per-shard latency, request rate, storage, and resource saturation. Also monitor the routing and coordination layers. When one owner is struggling, these signals help distinguish a distribution problem from an expensive query or shared dependency.

## When to shard

### sharding-long-27 — Do not shard prematurely

Planned 21.1 s; 57 words (target 56).

Sharding is a substantial architectural decision. If indexes, query improvements, caching, or a sensible machine upgrade can solve the problem, those changes are usually simpler to operate. Read replicas may help read-heavy workloads, subject to consistency needs. Sharding becomes more compelling when the dataset or write workload must exceed the practical capacity of a single owner.

### sharding-long-28 — A practical design checklist

Planned 20.7 s; 56 words (target 55).

Before choosing a sharding design, write down the operations your application performs most often. Identify the key that makes those operations targetable. Model skew and future growth. Decide how transactions, failures, migrations, and recovery will work. Then test with realistic data and traffic. Do not select a partitioning scheme because it looks elegant in a diagram.

### sharding-long-29 — The mental model

Planned 19.9 s; 54 words (target 54).

Return to our marketplace. We began with one database and split its records into independent owners. The shard key tells the router where a record belongs. Good placement keeps common work local, while poor placement creates hot spots and unnecessary distributed queries. The central lesson is simple: distribute the work, not just the data.
