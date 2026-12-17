# Database Sharding Explained

Original English narration. Systems of Tomorrow, Mechanism Lab. 1080×1920, 30 fps, 60s planned; actual duration to be measured with calibrated af_sarah at 1×. 158 words; target 160 at 162.22523884841604 WPM, with 250 ms inter-scene pauses. No exact playback timing claimed.

## sharding-01 — One database, growing traffic

8.5 planned seconds · 22 words · target 22 · within calibrated planning range.

Your app keeps growing, but every request hits the same database. A bigger server can help, until one machine becomes the bottleneck.

## sharding-02 — Split rows, not copies

12.3 planned seconds · 31 words · target 33 · within calibrated planning range.

Sharding splits the rows of a logical database across multiple databases. In this example, a range of user identifiers belongs to each shard. Each stores a different subset of the data.

## sharding-03 — Route using the shard key

12.0 planned seconds · 31 words · target 32 · within calibrated planning range.

Suppose a customer requests their profile. The router uses the shard key, here the user identifier, to locate the matching range. A targeted query needs only the shard holding that profile.

## sharding-04 — Illustrative: uneven request load

12.4 planned seconds · 32 words · target 33 · within calibrated planning range.

Look at this example: most requests land on shard A, even though the records are evenly divided. That is a hot shard. Choose a key for your workload, not just data size.

## sharding-05 — Capacity versus complexity

14.8 planned seconds · 42 words · target 40 · within calibrated planning range.

Sharding can increase storage and write capacity, but a query that spans shards may need results from multiple databases. Transactions across shards can also become more complicated. Study your access patterns. The goal is to distribute the work, not just the data.

