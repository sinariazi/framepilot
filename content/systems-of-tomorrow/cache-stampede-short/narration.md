# Why a Cache Stampede Can Crash Your Database

## stampede-01 — 9 s (25 words; target 24)

A busy product page looks healthy until its cached price expires. Suddenly, requests for the same price flood the database. That is a cache stampede.

## stampede-02 — 10 s (25 words; target 26)

When a price is cached, the cache returns it to the application. The database does no work for these hits, even if traffic is busy.

## stampede-03 — 10 s (25 words; target 26)

Then the popular key expires. In this example, three callers miss before any refresh finishes. Each sends its own duplicate query to the same database.

## stampede-04 — 10 s (25 words; target 26)

Three callers can create three identical queries. Request coalescing changes that pattern. One caller starts the fetch, while the others wait for the same result.

## stampede-05 — 12 s (31 words; target 32)

Inside a shared coordinator, look up the key in the table of in flight work. If it is already running, join that work. Otherwise, start one fetch and share its result.

## stampede-06 — 9 s (24 words; target 24)

The application refills the cache. Waiting callers share the result. Across competing workers, coordinate the same key. This limits duplicate queries, not every failure.

Total: 155 words; target 159; 60 planned seconds. Actual speech duration pending.
