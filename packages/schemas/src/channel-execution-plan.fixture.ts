import type { ChannelExecutionPlanV1 } from "./channel-execution-plan.ts";
import { semanticSource } from "./channel-semantic-plan.fixture.ts";

export function executionFixture(mode: "sync" | "async" = "async") {
  const source = structuredClone(semanticSource);
  const c = source.captions;
  const plan: ChannelExecutionPlanV1 = {
    version: 1,
    kind: "channel-execution",
    title: "Illustrative request handling",
    actors: [
      { id: "client", label: "Client", kind: "client" },
      { id: "service", label: "API", kind: "service" },
      ...(mode === "async"
        ? [
            { id: "queue", label: "Queue", kind: "queue" as const },
            { id: "worker", label: "Worker", kind: "worker" as const },
          ]
        : [
            {
              id: "dependency",
              label: "Dependency",
              kind: "dependency" as const,
            },
          ]),
    ],
    routes: [
      { from: "client", to: "service" },
      { from: "service", to: "client" },
      ...(mode === "async"
        ? [
            { from: "service", to: "queue" },
            { from: "queue", to: "worker" },
          ]
        : [{ from: "service", to: "dependency" }]),
    ],
    requests: [
      {
        id: "a",
        label: "Request A",
        mode,
        client: "client",
        service: "service",
        target: mode === "async" ? "worker" : "dependency",
        queue: mode === "async" ? "queue" : null,
      },
    ],
    operations: [
      { id: "receive", actor: "service", text: "receive(request)" },
      {
        id: "dispatch",
        actor: "service",
        text: mode === "async" ? "enqueue(job)" : "await dependency()",
      },
      {
        id: "reply",
        actor: "service",
        text: mode === "async" ? "return accepted" : "return result",
      },
      {
        id: "process",
        actor: mode === "async" ? "worker" : "service",
        text: "process(job)",
      },
    ],
    events: [
      { request: "a", action: "send", operation: null, captionId: c[0]!.id },
      {
        request: "a",
        action: "accept",
        operation: "receive",
        captionId: c[0]!.id,
      },
      {
        request: "a",
        action: mode === "async" ? "enqueue" : "call",
        operation: "dispatch",
        captionId: c[1]!.id,
      },
      {
        request: "a",
        action: mode === "async" ? "acknowledge" : "wait",
        operation: mode === "async" ? "reply" : "dispatch",
        captionId: c[2]!.id,
      },
      ...(mode === "async"
        ? [
            {
              request: "a",
              action: "start-work" as const,
              operation: "process",
              captionId: c[3]!.id,
            },
          ]
        : []),
      {
        request: "a",
        action: "complete",
        operation: "process",
        captionId: c[4]!.id,
      },
      ...(mode === "sync"
        ? [
            {
              request: "a",
              action: "reply" as const,
              operation: "reply",
              captionId: c[5]!.id,
            },
          ]
        : []),
    ],
  };
  return { source, plan };
}
