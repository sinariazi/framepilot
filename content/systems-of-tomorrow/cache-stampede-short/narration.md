# Why a Cache Stampede Can Crash Your Database

## stampede-01 — 9 s (26 words)

A busy product page requests the same price again and again. When the cached price expires, duplicate queries flood the database. That is a cache stampede.

## stampede-02 — 10 s (25 words)

When a price is cached, the cache returns it to the application. The database does no work for these hits, even if traffic is busy.

## stampede-03 — 10 s (25 words)

Then the popular key expires. In this example, three callers miss before any refresh finishes. Each sends its own duplicate query to the same database.

## stampede-04 — 10 s (25 words)

Three callers can create three identical queries. Request coalescing changes that pattern. One caller starts the fetch, while the others wait for the same result.

## stampede-05 — 12 s (31 words)

Inside a shared coordinator, look up the key in the table of in flight work. If it is already running, join that work. Otherwise, start one fetch and share its result.

## stampede-06 — 9 s (24 words)

The application refills the cache. Waiting callers share the result. Across competing workers, coordinate the same key. This limits duplicate queries, not every failure.

Total: 156 words; 60 planned seconds. Actual speech duration pending.
