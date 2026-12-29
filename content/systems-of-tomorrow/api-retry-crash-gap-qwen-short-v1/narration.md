# Why Retrying an API Can Charge You Twice

Planned 60 seconds; Qwen Sina clone, normal speed. 130 words (Intl.Segmenter). Prior owner-approved long-form produced approximately 136.5 words/minute inclusive of scene pauses. The actual Short must be measured and reviewed; no speed forcing.

## charge-01 — One purchase, two charges (9.2 s, 20 words)

You authorize one payment. The API charges your card. The reply disappears, and an unsafe retry creates a second charge.

## charge-02 — Reuse the operation key (11.0 s, 24 words)

The fix starts before you send the request. Generate an idempotency key. When you retry, send the same key with the same payment details.

## charge-03 — Two requests race (11.5 s, 25 words)

But two attempts can arrive together. Both might see no saved result. An atomic claim of the key lets only one attempt start the operation.

## charge-04 — The crash gap (9.7 s, 21 words)

Now the processor charges successfully, but your service crashes before saving the result. Your local claim cannot prove what happened remotely.

## charge-05 — Recover, do not recharge (9.2 s, 20 words)

Use the same processor key if the provider supports idempotency. Recover the original result, rather than starting a fresh charge.

## charge-06 — Retry delivery, not payment (9.4 s, 20 words)

Two requests, one charge, within the provider’s documented retry guarantees. That is idempotency: repeat delivery without repeating the intended effect.
