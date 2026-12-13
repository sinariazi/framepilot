import type { ChannelExecutionPlanV1 } from "./channel-execution-plan.ts";
import { semanticSource } from "./channel-semantic-plan.fixture.ts";

// Synthetic private qualification fixture, not generated narration.
export function cacheExecutionFixture() {
  const source = structuredClone(semanticSource);
  const captions = [
    "A product request arrives and the service checks its cache.",
    "The cache misses because the record is not stored there.",
    "The service reads the product from the database.",
    "The database returns the requested record.",
    "The service stores the returned record in the cache.",
    "The first request receives its result.",
    "A second request asks for the same product.",
    "The cache now returns the stored record.",
    "The second request completes without another database read.",
  ];
  source.captions.forEach((c, i) => {
    c.text = captions[i]!;
  });
  const plan: ChannelExecutionPlanV1 = {
    version: 1,
    kind: "channel-execution",
    title: "Cache miss, then cache hit",
    composition: "architecture-v1",
    artworkPresentation: "standard-v2",
    actors: [
      { id: "client", label: "Client", kind: "client" },
      { id: "service", label: "Product service", kind: "service" },
      { id: "cache", label: "Cache", kind: "dependency" },
      { id: "db", label: "Database", kind: "dependency" },
    ],
    routes: [
      { from: "client", to: "service" },
      { from: "service", to: "client" },
      { from: "service", to: "cache" },
      { from: "cache", to: "service" },
      { from: "service", to: "db" },
      { from: "db", to: "service" },
    ],
    requests: ["a", "b"].map((id) => ({
      id,
      label: "Request " + id.toUpperCase(),
      mode: "sync" as const,
      client: "client",
      service: "service",
      target: "db",
      queue: null,
      recordKey: "product-42",
    })),
    cacheAside: {
      cache: "cache",
      database: "db",
      records: [{ key: "product-42", value: "In stock" }],
      initialCachedKeys: [],
    },
    operations: [
      { id: "lookup", actor: "service", text: "cache.get(product_id)" },
      { id: "miss", actor: "cache", text: "return missing" },
      { id: "read", actor: "service", text: "database.read(product_id)" },
      { id: "data", actor: "db", text: "return product" },
      { id: "fill", actor: "service", text: "cache.set(product_id, product)" },
      { id: "hit", actor: "cache", text: "return cached_product" },
      { id: "reply", actor: "service", text: "return product" },
    ],
    events: [],
    introductions: [{ actor: "db", captionId: source.captions[2]!.id }],
  };
  const add = (
    request: string,
    action: ChannelExecutionPlanV1["events"][number]["action"],
    cue: number,
    operation: string | null = null,
  ) =>
    plan.events.push({
      request,
      action,
      operation,
      captionId: source.captions[cue - 1]!.id,
    });
  add("a", "send", 1);
  add("a", "accept", 1);
  add("a", "cache-lookup", 1, "lookup");
  add("a", "cache-miss", 2, "miss");
  add("a", "call", 3, "read");
  add("a", "database-result", 4, "data");
  add("a", "cache-fill", 5, "fill");
  add("a", "reply", 6, "reply");
  add("b", "send", 7);
  add("b", "accept", 7);
  add("b", "cache-lookup", 7, "lookup");
  add("b", "cache-hit", 8, "hit");
  add("b", "reply", 9, "reply");
  return { source, plan };
}
