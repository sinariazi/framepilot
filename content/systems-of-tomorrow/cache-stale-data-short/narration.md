# Why Your Cache Can Lie to You

English • 60 seconds planned • Kokoro af_sarah, 1× (measured speech pending).

## 1. cache-01 — 8 s

Your shop says available. The database says sold out. Both systems can be working normally. The difference is an outdated cache entry.

## 2. cache-02 — 12 s

On a cache miss, the application fetches the product record from the database. It saves a copy in the cache. The next request can read that copy without visiting the database again.

## 3. cache-03 — 9 s

Imagine four identical reads with no changes or expiry. Without caching, four database reads. With a cold cache that stays populated, just one.

## 4. cache-04 — 11 s

Now the last item sells. The database changes its stock status to sold out, but the cached copy still says available. A cache hit returns the old answer.

## 5. cache-05 — 12 s

After writing the database change, the application can remove the cached copy. On the next cache miss, it fetches the updated record. It then caches the new value and returns it.

## 6. cache-06 — 8 s

Expiration helps limit stale entries, but races can still happen. Decide how much staleness your application can tolerate before choosing a cache policy.
