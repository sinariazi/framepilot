# Database Replication vs. Sharding

Original English Mechanism Lab Short. 1080 × 1920 portrait, 30 fps, 60.0 seconds planned. Voice: local Kokoro af_sarah, 1×; calibrated profile 162.22523884841604 WPM, 0.25s after each nonfinal scene. 160 spoken words / 159 target; actual speech, captions and final length pending.

## rep-shard-01 — Copy or split?

Planned 0.0–6.5s (6.5s). 16 words / 17 target; accepted budget 16–18.

Your database needs more servers. Do you copy the same records, or split them across machines?

## rep-shard-02 — Replication: same records

Planned 6.5–17.3s (10.8s). 29 words / 29 target; accepted budget 27–31.

Replication makes copies of the same records. In a common primary and replica setup, the primary accepts writes. Replicas receive those changes and can hold the same customer rows.

## rep-shard-03 — Replication: resilience

Planned 17.3–27.8s (10.5s). 28 words / 28 target; accepted budget 26–30.

Some replicas can serve reads, but a delayed replica may return stale data. If the primary fails, an eligible replica may take over. Availability depends on the system.

## rep-shard-04 — Sharding: different records

Planned 27.8–40.9s (13.1s). 36 words / 35 target; accepted budget 32–38.

Sharding does something different. Instead of duplicating customers, assign Alice to one shard and Ben to another. A shard key determines where each record belongs. Each shard owns a distinct part of the same logical dataset.

## rep-shard-05 — Sharding: workload trade-offs

Planned 40.9–50.4s (9.5s). 25 words / 25 target; accepted budget 23–27.

This can spread storage and writes across machines. But a popular customer can overload one shard, and queries touching several shards may require extra coordination.

## rep-shard-06 — Combine both techniques

Planned 50.4–60.0s (9.6s). 26 words / 26 target; accepted budget 24–28.

Many distributed databases combine the two: split the dataset into shards, then copy each shard. Remember, replication copies data for resilience; sharding divides data for scale.
