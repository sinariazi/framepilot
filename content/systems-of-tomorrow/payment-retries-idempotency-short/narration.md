# Why Retrying a Payment Can Charge You Twice

Planned 60 seconds, 6 scenes; 155 words versus calibrated target 159. Actual TTS duration pending.

## payment-01 — 6 seconds (15 words, target 16)

You tap pay. The screen times out. Did the payment fail, or did it succeed?

## payment-02 — 11 seconds (31 words, target 29)

The service may have already recorded a successful payment. If the browser sends a fresh request after the timeout, an unsafe implementation can charge the customer twice for the same order.

## payment-03 — 11 seconds (29 words, target 29)

The browser creates a unique idempotency key before paying. It sends the key with the payment request. If the answer disappears, the browser retries with identical parameters and key.

## payment-04 — 11 seconds (27 words, target 29)

The payment service saves the result under the key once the operation succeeds. When the retry arrives, it can return the saved outcome without creating another charge.

## payment-05 — 11 seconds (27 words, target 29)

The system still needs atomic duplicate protection when two requests arrive together. A changed payload or an expired key can also fall outside the service’s retry guarantees.

## payment-06 — 10 seconds (26 words, target 27)

Now the original payment and the retry refer to one operation. You can try delivery again without repeating a completed payment, within the service’s documented guarantees.
