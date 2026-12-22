# Caching vs. Replication: When Replication Is 100× Faster

Michael / en-us / 1.0×. Planned 60 seconds; 135 words, measured media required.

## cache-replica-01 — 9 s (20 words)

Could a read replica beat a cache by a hundred times? Yes, if you compare two very different read paths.

## cache-replica-02 — 10 s (22 words)

A cache stores selected results near the application. When the requested entry is present, the cache returns it without touching the database.

## cache-replica-03 — 10 s (23 words)

Now the requested entry is missing. The application queries a distant primary database. The result must travel all the way back across regions.

## cache-replica-04 — 10 s (23 words)

A nearby read replica already holds the record. New writes arrive asynchronously, so it may lag. The application reads that local copy instead.

## cache-replica-05 — 11 s (23 words)

Suppose the remote miss takes one hundred milliseconds. The local replica takes one millisecond. That's a hundredfold latency difference in this hypothetical example.

## cache-replica-06 — 10 s (24 words)

A warm cache may beat both paths. Compare hit rate, distance and freshness. Would you cache this read or route it to a replica?
