import { z } from "zod";
import type { Caption } from "./media.ts";
import type { ChannelExecutionPlanV1 } from "./channel-execution-plan.ts";

// One illustrative queued request; acknowledgement is not completion.
// Model authors spoken phases, never event timing or graph routes.
const phrase = z.string().min(1).max(180);
export const QueueWorkedExampleSchema = z.strictObject({
  version: z.literal(1),
  request: phrase,
  enqueue: phrase,
  acknowledge: phrase,
  receive: phrase,
  process: phrase,
});
export type QueueWorkedExample = z.infer<typeof QueueWorkedExampleSchema>;
const phases = [
  "request",
  "enqueue",
  "acknowledge",
  "receive",
  "process",
] as const;
const clean = (value: string) => value.trim().replace(/\s+/g, " ");
export function queueExampleNarration(example: QueueWorkedExample) {
  return phases.map((key) => clean(example[key])).join(" ");
}
export function queueExampleIssue(
  example: QueueWorkedExample,
): string | undefined {
  for (const key of phases)
    if (
      !example[key].trim() ||
      /[<>\x00-\x1f\x7f]/.test(example[key]) ||
      !/[.!?]$/.test(example[key].trim())
    )
      return "Queue phase " + key + " requires a complete spoken sentence.";
  // Scope guards, not a general factual verifier.
  if (
    /\b(?:database|data store|datastore|storage|SQS|SNS|Kafka|RabbitMQ|Redis|AWS|Azure|Google Cloud|SMTP|mail server|email provider|external service|poll\w*|pull\w*|fail\w*|retry\w*|retries|timeout\w*|guarantee\w*|always|instantly|immediately|complet\w*|finish\w*|not|never|might|may|could|if)\b/i.test(
      queueExampleNarration(example),
    )
  )
    return "Queue example supports one concrete request through processing only, without extra dependencies, completion or timing guarantees.";
  const checks = [
    /\bclient\b/i.test(example.request) &&
      /\bAPI\b/i.test(example.request) &&
      /\brequest\b/i.test(example.request) &&
      /\b(?:submits?|sends?|makes?)\b/i.test(example.request) &&
      /\bto\s+(?:the\s+)?API\b/i.test(example.request),
    /\bAPI\b/i.test(example.enqueue) &&
      /\bjob\b/i.test(example.enqueue) &&
      /\bqueue\b/i.test(example.enqueue) &&
      /\b(?:enqueue\w*|places?|puts?|adds?)\b/i.test(example.enqueue),
    /\bAPI\b/i.test(example.acknowledge) &&
      (/\b202\s+Accepted\b/i.test(example.acknowledge) ||
        // Exact HTTP reason phrase, without a spoken numeric token. The
        // execution plan still displays the canonical status "202 Accepted".
        /^The API returns an HTTP Accepted response to the client\.$/i.test(
          example.acknowledge.trim(),
        )) &&
      /\b(?:return\w*|repl\w*|respond\w*|send\w*)\b/i.test(example.acknowledge),
    /\bworker\b/i.test(example.receive) &&
      /\bqueue\b/i.test(example.receive) &&
      /\bjob\b/i.test(example.receive) &&
      /\b(?:receives?|gets?)\b/i.test(example.receive),
    /\bworker\b/i.test(example.process) &&
      /\b(?:process\w*|executes?|handles?)\b/i.test(example.process) &&
      /\b(?:job|task)\b/i.test(example.process),
  ];
  const requirements = [
    "request: state that a client sends or submits a request to the API; include the receiving API.",
    "enqueue: state that the API places or enqueues the job in the queue.",
    "acknowledge: state that the API returns 202 Accepted, or use the exact spoken sentence: The API returns an HTTP Accepted response to the client.",
    "receive: use a complete sentence saying the worker receives the job from the queue.",
    "process: state that the worker processes the job.",
  ];
  const bad = requirements.filter((_, index) => !checks[index]);
  return bad.length ? "Correct the queue phases: " + bad.join(" ") : undefined;
}
export function queueExampleDiagram(title: string, portrait = false) {
  const nodes = [
    { id: "queue-example-client", label: "Client", kind: "computer" as const },
    { id: "queue-example-service", label: "API", kind: "api" as const },
    {
      id: "queue-example-queue",
      label: "Message Queue",
      kind: "queue" as const,
    },
    { id: "queue-example-worker", label: "Worker", kind: "server" as const },
  ];
  return {
    objectVersion: 1 as const,
    title,
    layout: portrait ? ("vertical" as const) : ("horizontal" as const),
    animation: "flow" as const,
    nodes,
    groups: [],
    edges: [
      [0, 1],
      [1, 0],
      [1, 2],
      [2, 3],
    ].map(([from, to]) => ({
      from: nodes[from!]!.id,
      to: nodes[to!]!.id,
    })),
  };
}
export function queueExamplePlan(
  title: string,
  example: QueueWorkedExample,
  captions: readonly Caption[],
): ChannelExecutionPlanV1 {
  const issue = queueExampleIssue(example);
  if (issue) throw Error(issue);
  if (
    clean(captions.map((c) => c.text).join(" ")) !==
    queueExampleNarration(example)
  )
    throw Error(
      "Queue narration must exactly match reconciled measured captions.",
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
      const start = byWord[offset],
        end = byWord[offset + length - 1];
      if (!start || !end) throw Error("Missing measured queue phase anchor.");
      offset += length;
      return [key, { start, end }];
    }),
  ) as Record<(typeof phases)[number], { start: string; end: string }>;
  if (offset !== byWord.length)
    throw Error("Unconsumed measured queue narration.");
  const diagram = queueExampleDiagram(title);
  const [client, service, queue, worker] = diagram.nodes.map((n) => n.id) as [
    string,
    string,
    string,
    string,
  ];
  const operations = [
    { id: "enqueue", actor: service, text: "Enqueue job" },
    { id: "acknowledge", actor: service, text: "202 Accepted" },
    { id: "process", actor: worker, text: "Process job" },
  ];
  const events: ChannelExecutionPlanV1["events"] = [];
  const emit = (
    action: ChannelExecutionPlanV1["events"][number]["action"],
    captionId: string,
  ) =>
    events.push({
      request: "request-1",
      action,
      captionId,
      operation: operations.some((op) => op.id === action) ? action : null,
    });
  emit("send", anchors.request.start);
  emit("accept", anchors.request.end);
  emit("enqueue", anchors.enqueue.end);
  emit("acknowledge", anchors.acknowledge.end);
  emit("start-work", anchors.receive.end);
  emit("process", anchors.process.start);
  return {
    version: 1,
    kind: "channel-execution",
    title,
    composition: "architecture-v1",
    artworkPresentation: "standard-v2",
    actors: [
      { id: client, label: "Client", kind: "client" },
      { id: service, label: "API", kind: "service" },
      { id: queue, label: "Message Queue", kind: "queue" },
      { id: worker, label: "Worker", kind: "worker" },
    ],
    routes: diagram.edges,
    requests: [
      {
        id: "request-1",
        label: "Job request",
        mode: "async",
        client,
        service,
        target: worker,
        queue,
      },
    ],
    operations,
    events,
    introductions: [],
  };
}
