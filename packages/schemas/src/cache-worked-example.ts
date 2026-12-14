import { z } from "zod";
import type { Caption } from "./media.ts";
import type { ChannelExecutionPlanV1 } from "./channel-execution-plan.ts";

// Authoring intent, not executable instructions. This first reusable mechanism
// deliberately supports one initially absent record and a repeated successful
// read. Different records, failure, eviction and concurrent reads are outside
// its contract. Prose is model-authored in named slots BEFORE narration.
const phrase = z.string().min(1).max(180);
export const CacheWorkedExampleSchema = z.strictObject({
  version: z.literal(1),
  title: z.string().min(1).max(64),
  recordLabel: z.string().min(1).max(18),
  serviceRole: z.enum([
    "Backend Service",
    "Profile Service",
    "Product Service",
    "Catalog Service",
    "Search Service",
    "Order Service",
    "Inventory Service",
    "Authentication Service",
  ]),
  request: phrase,
  lookupMiss: phrase,
  databaseResult: phrase,
  fill: phrase,
  response: phrase,
  repeatRequest: phrase,
  hitResponse: phrase,
});
export type CacheWorkedExample = z.infer<typeof CacheWorkedExampleSchema>;
const phases = [
  "request",
  "lookupMiss",
  "databaseResult",
  "fill",
  "response",
  "repeatRequest",
  "hitResponse",
] as const;
const clean = (value: string) => value.trim().replace(/\s+/g, " ");
export function cacheExampleNarration(example: CacheWorkedExample) {
  return phases.map((key) => clean(example[key])).join(" ");
}
export function cacheExampleIssue(
  example: CacheWorkedExample,
): string | undefined {
  const includesLabel = (value: string) =>
    value.toLowerCase().includes(example.recordLabel.toLowerCase());
  if (
    !/^[a-zA-Z0-9][a-zA-Z0-9 _-]*$/.test(example.recordLabel) ||
    example.recordLabel !== example.recordLabel.trim() ||
    !example.title.trim() ||
    /[<>\r\n]/.test(example.title)
  )
    return "Invalid illustrative record or title.";
  for (const key of phases) {
    if (
      !example[key].trim() ||
      /[<>\x00-\x1f\x7f]/.test(example[key]) ||
      !/[.!?]$/.test(example[key].trim())
    )
      return "Phase " + key + " needs a complete plain spoken sentence.";
  }
  // Narrow lexical guardrails, not a general factual/narrative verifier.
  // An authored branch still needs editorial review.
  const tests = [
    includesLabel(example.request) &&
      /\b(?:browser|client|user|customer)\s+(?:requests?|asks?|fetches|sends?|makes?|opens?)\b/i.test(
        example.request,
      ),
    /\b(?:cache|redis)\b/i.test(example.lookupMiss) &&
      /\bmiss\w*\b/i.test(example.lookupMiss),
    /\bdatabase\b/i.test(example.databaseResult) &&
      /\b(?:return\w*|retriev\w*|receiv\w*|fetch\w*)\b/i.test(
        example.databaseResult,
      ),
    /\b(?:cache|redis)\b/i.test(example.fill) &&
      /\b(?:stor\w*|populat\w*|fill\w*|sav\w*)\b/i.test(example.fill),
    /\b(?:return\w*|respond\w*|response|receiv\w*|repl\w*|deliver\w*)\b/i.test(
      example.response,
    ),
    includesLabel(example.repeatRequest) &&
      /\b(?:request\w*|ask\w*|fetch\w*)\b/i.test(example.repeatRequest) &&
      /\b(?:same|again|second|another|next|later|subsequent|repeat\w*)\b/i.test(
        example.repeatRequest,
      ),
    /\b(?:cache|redis)\b/i.test(example.hitResponse) &&
      /\bhit\b/i.test(example.hitResponse) &&
      /\b(?:returns?|responds?|receives?|replies|reply|delivers?|serves?|provides?|sends?)\b/i.test(
        example.hitResponse,
      ) &&
      /\b(?:without|bypass\w*|avoid\w*|skipp\w*|skip|no)\b/i.test(
        example.hitResponse,
      ) &&
      /\bdatabase\b/i.test(example.hitResponse),
  ];
  const failedPhase = tests.findIndex((ok) => !ok);
  if (failedPhase >= 0)
    return (
      "Phase " +
      phases[failedPhase] +
      " must explicitly describe its declared outcome and required narration anchors."
    );
  if (
    phases
      .slice(0, -1)
      .some((key) =>
        /\b(?:not|never|cannot|might|may|could|if)\b/i.test(example[key]),
      ) ||
    /\bhit\b/i.test(example.lookupMiss) ||
    /\bmiss\w*\b/i.test(example.hitResponse) ||
    /\b(?:might|may|could|if)\b/i.test(example.hitResponse)
  )
    return "Named phases describe concrete illustrative outcomes, not conditions or contradictory outcomes.";
  if (
    /\b(?:evict\w*|expir\w*|invalidat\w*|timed? out|timeout\w*|fail\w*|concurrent\w*)\b/i.test(
      cacheExampleNarration(example),
    )
  )
    return "This worked example only supports serialized successful reads without eviction or failure.";
  return undefined;
}
export function cacheExampleDiagram(
  sceneId: string,
  example: CacheWorkedExample,
  portrait = false,
) {
  const prefix = "mechanism-" + sceneId.slice(0, 40) + "-";
  const nodes = [
    { id: prefix + "client", kind: "browser" as const, label: "Browser" },
    {
      id: prefix + "service",
      kind: "server" as const,
      label: example.serviceRole,
    },
    { id: prefix + "cache", kind: "server" as const, label: "Cache" },
    { id: prefix + "db", kind: "database" as const, label: "Database" },
  ];
  const edges = [
    [0, 1],
    [1, 0],
    [1, 2],
    [2, 1],
    [1, 3],
    [3, 1],
  ].map(([from, to]) => ({ from: nodes[from!]!.id, to: nodes[to!]!.id }));
  return {
    objectVersion: 1 as const,
    title: example.title,
    layout: portrait ? ("vertical" as const) : ("horizontal" as const),
    nodes,
    edges,
    groups: [],
    animation: "flow" as const,
  };
}

// Match the complete reconciled narration, not keywords in noisy ASR.
// Coarse caption boundaries remain measured. Several ordered events can
// share a cue; the existing compiler checks frame capacity and causality.
export function cacheExamplePlan(
  sceneId: string,
  example: CacheWorkedExample,
  captions: readonly Caption[],
): ChannelExecutionPlanV1 {
  const issue = cacheExampleIssue(example);
  if (issue) throw Error(issue);
  if (
    clean(captions.map((c) => c.text).join(" ")) !==
    cacheExampleNarration(example)
  )
    throw Error(
      "Mechanism narration must exactly match reconciled measured captions.",
    );
  const byWord = captions.flatMap((c) =>
    clean(c.text)
      .split(" ")
      .map(() => c.id),
  );
  let offset = 0;
  const anchors = Object.fromEntries(
    phases.map((key) => {
      const length = clean(example[key]).split(" ").length;
      const start = byWord[offset]!,
        end = byWord[offset + length - 1]!;
      if (!start || !end) throw Error("Missing measured phase anchor.");
      offset += length;
      return [key, { start, end }];
    }),
  ) as Record<(typeof phases)[number], { start: string; end: string }>;
  if (offset !== byWord.length) throw Error("Unconsumed measured narration.");
  const diagram = cacheExampleDiagram(sceneId, example);
  const [client, service, cache, db] = diagram.nodes.map((n) => n.id) as [
    string,
    string,
    string,
    string,
  ];
  const operations = [
    { id: "cache-lookup", actor: service, text: "Check cache" },
    { id: "cache-miss", actor: cache, text: "Cache miss" },
    { id: "call", actor: service, text: "Read database" },
    { id: "database-result", actor: db, text: "Return record" },
    { id: "cache-fill", actor: service, text: "Store record in cache" },
    { id: "reply", actor: service, text: "Return response" },
    { id: "cache-hit", actor: cache, text: "Cache hit" },
  ];
  const events: ChannelExecutionPlanV1["events"] = [];
  const emit = (
    request: number,
    action: ChannelExecutionPlanV1["events"][number]["action"],
    captionId: string,
  ) =>
    events.push({
      request: "request-" + request,
      action,
      captionId,
      operation: operations.some((op) => op.id === action) ? action : null,
    });
  emit(1, "send", anchors.request.start);
  emit(1, "accept", anchors.request.end);
  emit(1, "cache-lookup", anchors.lookupMiss.start);
  emit(1, "cache-miss", anchors.lookupMiss.end);
  emit(1, "call", anchors.databaseResult.start);
  emit(1, "database-result", anchors.databaseResult.end);
  emit(1, "cache-fill", anchors.fill.end);
  emit(1, "reply", anchors.response.end);
  emit(2, "send", anchors.repeatRequest.start);
  emit(2, "accept", anchors.repeatRequest.end);
  emit(2, "cache-lookup", anchors.hitResponse.start);
  emit(2, "cache-hit", anchors.hitResponse.end);
  emit(2, "reply", anchors.hitResponse.end);
  return {
    version: 1,
    kind: "channel-execution",
    title: example.title,
    composition: "architecture-v1",
    artworkPresentation: "standard-v2",
    actors: diagram.nodes.map(({ id, label }) => ({
      id,
      label,
      kind:
        id === client ? "client" : id === service ? "service" : "dependency",
    })),
    routes: diagram.edges,
    requests: [1, 2].map((n) => ({
      id: "request-" + n,
      label: "Request " + n,
      mode: "sync",
      client,
      service,
      target: db,
      queue: null,
      recordKey: example.recordLabel,
    })),
    operations,
    events,
    introductions: [],
    cacheAside: {
      cache,
      database: db,
      records: [{ key: example.recordLabel, value: "Illustrative record" }],
      initialCachedKeys: [],
    },
  };
}
