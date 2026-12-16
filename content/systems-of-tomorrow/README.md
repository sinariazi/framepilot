# Systems of Tomorrow — authored documentary

## How Message Queues Actually Work (Authored Edition)

`message-queues-authored-v1.json` is original externally authored narration and scene direction prepared by ChatGPT at the owner's request, not the output of the FramePilot inference pipeline. The existing completed automatic project `d8c15eef-438c-46bd-a708-062cdb628799` remains unchanged as the production benchmark.

- English, 1920 × 1080 at 30 fps; 900 seconds planned, 48 scenes, 2,564 words.
- Eight chapter groups of six scenes: promise, contract, delivery, guarantees, retries, dead letters, ordering, design.
- Exact saved Systems of Tomorrow native theme version 1 and channel reference.
- Standard technical artwork only; 38 conceptual reveal diagrams, one canonical structured queue example, nine other semantic diagrams. No new artwork, invented telemetry or vendor substitution. The structured example is illustrative, not a measured real-world benchmark.
- Distinguish broker acceptance, consumer acknowledgement and business commit; distinguish visibility expiry from backoff, transactional outbox from deduplication, and broker-level exactly-once semantics from external effects.
- Narration is designed for Kokoro af_sarah, 1×. Planned duration is not measured duration.

After the authored import capability is qualified and deployed, use:

```bash
python3 -B scripts/import-authored-storyboard.py \
  content/systems-of-tomorrow/message-queues-authored-v1.json --create
```

The importer calls the canonical local native-video API, verifies the saved theme, creates a separate manual review draft (or verifies identical existing content), and prints its URL. It never submits inference, media, rendering or approval. No fake completed job is inserted. Approve only after review; then use normal Studio Media and Export. Local measured choreography can still require local inference, and the final audiovisual output is not yet verified.

Technical reference topics for editorial review: RabbitMQ publisher confirms and consumer acknowledgements, Amazon SQS visibility timeout and dead-letter queues, Kafka delivery semantics, AWS transactional outbox pattern, and payment-provider idempotency contracts. No claim is made that every broker implements these mechanisms identically.

The automatic baseline remains useful for comparing future generation quality. Do not silently substitute this authored package for the original benchmark or represent it as automated generation evidence.
