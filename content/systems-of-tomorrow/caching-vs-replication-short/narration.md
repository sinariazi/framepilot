# Caching vs. Replication: When Replication Is 100× Faster

Voice: Kokoro am_michael, English (US), speed 1.0; explicit authored profile. 60-second planned target; actual speech and timing must be measured, not sped up or trimmed to fit.

## 1. Can replication beat caching? — 8 s (14 words)

Caching sounds faster than replication. But on a cold read, the opposite can happen.

## 2. Warm cache — 8 s (16 words)

A cache stores selected results. On a hit, the application returns data without querying the database.

## 3. Cold cache miss — 11 s (21 words)

The same lookup now misses the cache. The application queries a distant primary. The response completes that longer network round trip.

## 4. Read replica near the app — 11 s (21 words)

A nearby read replica already holds a copy of the data. Asynchronous updates may lag. Local reads avoid the distant trip.

## 5. Illustrative: 100× latency difference — 12 s (21 words)

Imagine a cache miss taking one hundred milliseconds. A nearby replica takes one. That is a hundredfold difference in this example.

## 6. Choose the read path — 10 s (18 words)

A warm cache can still win. Choose based on hit rate, distance and freshness, not the technique’s name.
