# Why Database Sharding Can Still Fail

## hot-01 — Three shards, one bottleneck

You split a database into three shards. Two sit almost idle while the third is overloaded. More machines should mean more capacity. So why does traffic queue?

## hot-02 — The key chooses the shard

A partition key determines where each record belongs. Suppose your shop partitions orders by seller. Requests for the same seller are routed to the same shard.

## hot-03 — A popular seller goes viral

Other sellers still send a few orders. Then one seller becomes extremely popular. Its orders reach the same shard, while the other shards have spare capacity.

## hot-04 — One key becomes hot

This is a hot shard. Adding another machine may do nothing if that popular key still maps to the same place. Inspect traffic distribution, not just total capacity.

## hot-05 — Spread the workload

A better key can spread independent orders across shards. Sometimes a popular key needs explicit splitting, which makes queries harder. Sharding scales when the actual workload is distributed.
