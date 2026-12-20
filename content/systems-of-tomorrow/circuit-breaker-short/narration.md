# Narration — How a Circuit Breaker Prevents Cascading Failures

English; Kokoro af_sarah, 1×. Planned 60 seconds, 156 words against sum of scene targets 158. Canonical Intl.Segmenter word counts verified. Actual speech and caption timing must be measured by the ordinary Studio worker.

## breaker-01 — planned 0–9s (25 words; target 24)

Checkout requests a shipping quote. The quote service stalls. While checkout waits on that call, other customers can get stuck behind the same failing dependency.

## breaker-02 — planned 9–19s (25 words; target 26)

In this simplified example, one quote call fails. Two more calls fail before it recovers. Three failures meet our example threshold inside the observation window.

## breaker-03 — planned 19–29s (26 words; target 26)

The breaker opens after the threshold is reached. New quote calls fail fast. Checkout can show an unavailable delivery estimate instead of waiting for another timeout.

## breaker-04 — planned 29–39s (25 words; target 26)

After a cooldown, the breaker becomes half open. It permits limited trial calls. Enough successful trials close the circuit and let quote requests through again.

## breaker-05 — planned 39–51s (30 words; target 32)

The guard checks the circuit before calling shipping. If it is open, reject the request. Otherwise, make the call and record its outcome. Failed recovery trials can reopen the circuit.

## breaker-06 — planned 51–60s (25 words; target 24)

A circuit breaker does not repair shipping. It limits repeated calls to a failing dependency, so one bad connection is less likely to stall checkout.
