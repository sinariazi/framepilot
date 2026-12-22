# Caching vs. Replication: When Replication Is 100× Faster

Voice: Kokoro am_michael, US English, speed 1.0; explicit authored profile. Successor to the measured 49.267-second cut. 134 words; 60 seconds planned, actual audio governs.

## 1. Can replication be 100× faster? — 9 s (20 words)

Could a read replica beat a cache by a hundred times? Yes, if you compare two very different read paths.

## 2. Warm cache — 10 s (22 words)

A cache stores selected results near the application. When the requested entry is present, the cache returns it without touching the database.

## 3. Cold cache miss — 10 s (23 words)

Now the requested entry is missing. The application queries a distant primary database. The result must travel all the way back across regions.

## 4. Read replica near the app — 10 s (23 words)

A nearby read replica already holds the record. New writes arrive asynchronously, so it may lag. The application reads that local copy instead.

## 5. Hypothetical latency: 100× difference — 11 s (23 words)

Suppose the remote miss takes one hundred milliseconds. The local replica takes one millisecond. That's a hundredfold latency difference in this hypothetical example.

## 6. Choose the read path — 10 s (23 words)

A warm cache may beat both paths. Compare hit rate, network distance and freshness requirements. Often, a cache and a replica work together.
