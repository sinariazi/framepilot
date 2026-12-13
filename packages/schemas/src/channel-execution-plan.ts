import { z } from "zod";
import { captionBoundaryFrame } from "./caption-boundary-frame.ts";
import { FormatSchema, IdSchema, hasDuplicateIds } from "./primitives.ts";
import { validateVisualPlanningSourceV1 } from "./visual-plan-v1.ts";
import {
  architectureArtworkForDiagram,
  type DiagramObjectKind,
} from "./diagram-objects.ts";

const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]+$/)
    .regex(/\S/);
const actor = z.strictObject({
  id: IdSchema,
  label: text(32),
  kind: z.enum(["client", "service", "dependency", "queue", "worker"]),
});
const request = z.strictObject({
  id: IdSchema,
  label: text(24),
  mode: z.enum(["sync", "async"]),
  client: IdSchema,
  service: IdSchema,
  target: IdSchema,
  queue: IdSchema.nullable(),
  recordKey: text(18).optional(),
});
export const ExecutionActionSchema = z.enum([
  "send",
  "accept",
  "call",
  "wait",
  "enqueue",
  "acknowledge",
  "request-work",
  "start-work",
  "process",
  "complete",
  "reply",
  "fail-work",
  "fail-request",
  "timeout",
  "cache-lookup",
  "cache-hit",
  "cache-miss",
  "database-result",
  "cache-fill",
]);
type Action = z.infer<typeof ExecutionActionSchema>;
const operation = z.strictObject({
  id: IdSchema,
  actor: IdSchema,
  text: text(72),
});
const graph = z.strictObject({
  actors: z.array(actor).min(3).max(12),
  routes: z
    .array(z.strictObject({ from: IdSchema, to: IdSchema }))
    .min(2)
    .max(24),
  requests: z.array(request).min(1).max(8),
  operations: z.array(operation).max(24),
  // Bounded illustrative cache-aside reads; no eviction, TTL or database writes.
  cacheAside: z
    .strictObject({
      cache: IdSchema,
      database: IdSchema,
      records: z
        .array(z.strictObject({ key: text(18), value: text(24) }))
        .min(1)
        .max(4),
      initialCachedKeys: z.array(text(18)).max(4),
    })
    .optional(),
});
const event = z.strictObject({
  request: IdSchema,
  action: ExecutionActionSchema,
  operation: IdSchema.nullable(),
});
// This is an authoring contract, not executable code or a measured trace.
// Model-facing events may refer only to caption identities, never frames.
export const ChannelExecutionPlanV1Schema = graph.extend({
  version: z.literal(1),
  kind: z.literal("channel-execution"),
  title: text(64),
  artworkPresentation: z.literal("standard-v2").optional(),
  // Presentation only; existing unmarked execution plans remain unchanged.
  composition: z.literal("architecture-v1").optional(),
  // Optional presentation-only entrances. Omitted actors are present from
  // frame zero, preserving historical execution plans.
  introductions: z
    .array(z.strictObject({ actor: IdSchema, captionId: IdSchema }))
    .max(12)
    .optional(),
  events: z
    .array(event.extend({ captionId: IdSchema }))
    .min(1)
    .max(96),
});
export type ChannelExecutionPlanV1 = z.infer<
  typeof ChannelExecutionPlanV1Schema
>;
type Event = z.infer<typeof event> & { frame: number; endFrame: number };
type ClientState =
  | "idle"
  | "incoming"
  | "pending"
  | "acknowledged"
  | "succeeded"
  | "failed"
  | "timed-out";
type WorkState =
  | "not-started"
  | "accepted"
  | "calling"
  | "waiting"
  | "queued"
  | "running"
  | "completed"
  | "failed";
type RequestState = {
  id: string;
  client: ClientState;
  work: WorkState;
  sentFrame: number | null;
  replyFrame: number | null;
  clientOperation: string | null;
  workOperation: string | null;
  clientAction: Action | null;
  workAction: Action | null;
  clientEnd: number;
  workEnd: number;
  cacheStep?:
    | "lookup"
    | "miss"
    | "hit"
    | "database-read"
    | "database-returned"
    | "filled";
};
function initial(id: string): RequestState {
  return {
    id,
    client: "idle",
    work: "not-started",
    sentFrame: null,
    replyFrame: null,
    clientOperation: null,
    workOperation: null,
    clientAction: null,
    workAction: null,
    clientEnd: 0,
    workEnd: 0,
  };
}

// One state machine for the measured authoring contract and historical
// private frame-authored proof. No playback-history mutation.
export function compileExecutionTimeline(
  graphInput: unknown,
  eventsInput: unknown,
  durationInFrames: number,
) {
  const g = graph.parse(graphInput);
  const events = z
    .array(
      event.extend({
        frame: z.number().int().nonnegative(),
        endFrame: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(96)
    .parse(eventsInput);
  if (
    !Number.isSafeInteger(durationInFrames) ||
    durationInFrames < 1 ||
    durationInFrames > 7200 ||
    hasDuplicateIds(g.actors) ||
    hasDuplicateIds(g.requests) ||
    hasDuplicateIds(g.operations)
  )
    throw new Error("Invalid execution identities or duration.");
  const actors = new Map(g.actors.map((a) => [a.id, a]));
  const requests = new Map(g.requests.map((r) => [r.id, r]));
  const operations = new Map(g.operations.map((o) => [o.id, o]));
  const key = (from: string, to: string) => from + ":" + to;
  const routes = new Set(g.routes.map((r) => key(r.from, r.to)));
  if (
    routes.size !== g.routes.length ||
    g.routes.some(
      (r) => r.from === r.to || !actors.has(r.from) || !actors.has(r.to),
    ) ||
    g.operations.some((o) => !actors.has(o.actor))
  )
    throw new Error("Unbound or duplicate execution route/operation.");
  for (const r of g.requests) {
    if (
      actors.get(r.client)?.kind !== "client" ||
      actors.get(r.service)?.kind !== "service" ||
      (r.mode === "sync"
        ? r.queue !== null || actors.get(r.target)?.kind !== "dependency"
        : !r.queue ||
          actors.get(r.queue)?.kind !== "queue" ||
          actors.get(r.target)?.kind !== "worker")
    )
      throw new Error("Invalid execution request actor binding.");
  }
  const store = g.cacheAside;
  const records = new Map(store?.records.map((r) => [r.key, r.value]) ?? []);
  const cached = new Set(store?.initialCachedKeys ?? []);
  if (
    store &&
    (store.cache === store.database ||
      actors.get(store.cache)?.kind !== "dependency" ||
      actors.get(store.database)?.kind !== "dependency" ||
      records.size !== store.records.length ||
      cached.size !== store.initialCachedKeys.length ||
      [...cached].some((k) => !records.has(k)) ||
      g.requests.some(
        (r) =>
          r.mode !== "sync" ||
          r.target !== store.database ||
          r.recordKey === undefined ||
          !records.has(r.recordKey),
      ))
  )
    throw new Error("Invalid cache/database binding or record identity.");
  if (!store && g.requests.some((r) => r.recordKey !== undefined))
    throw new Error("Record identity requires a cache/database binding.");
  const cacheHistory: { frame: number; keys: string[] }[] = [];
  let previousCacheEnd = 0;
  const route = (from: string, to: string) => {
    if (!routes.has(key(from, to)))
      throw new Error("Execution action requires an explicit route.");
  };
  const states = new Map(g.requests.map((r) => [r.id, initial(r.id)]));
  const history: { frame: number; state: RequestState }[] = [];
  let previousFrame = -1;
  const lastForRequest = new Map<string, number>();
  for (const e of events) {
    const r = requests.get(e.request);
    const s = states.get(e.request);
    if (
      !r ||
      !s ||
      e.frame < previousFrame ||
      e.endFrame <= e.frame ||
      e.endFrame > durationInFrames ||
      e.frame < (lastForRequest.get(e.request) ?? 0)
    )
      throw new Error("Invalid execution event chronology.");
    previousFrame = e.frame;
    lastForRequest.set(e.request, e.endFrame);
    // Shared cache storage is a serialized teaching trace. No fabricated races.
    if (store) {
      if (
        e.frame < previousCacheEnd ||
        ![
          "send",
          "accept",
          "cache-lookup",
          "cache-hit",
          "cache-miss",
          "call",
          "database-result",
          "cache-fill",
          "reply",
        ].includes(e.action)
      )
        throw new Error("Unsupported or overlapping cache execution event.");
      previousCacheEnd = e.endFrame;
    }
    // A transfer that delivers work or a reply changes its destination
    // state only on arrival. Starting a request or dependency call changes
    // the sender state immediately. One-frame slots remain legal.
    const arrival = [
      "enqueue",
      "start-work",
      "acknowledge",
      "reply",
      "fail-request",
      "cache-lookup",
      "cache-hit",
      "cache-miss",
      "database-result",
      "cache-fill",
    ].includes(e.action);
    const effectiveFrame = arrival ? e.endFrame - 1 : e.frame;
    const pending = s.client === "pending";
    const sync = r.mode === "sync";
    const check = (condition: boolean) => {
      if (!condition)
        throw new Error(
          "Impossible execution transition: " + e.action + " for " + r.id,
        );
    };
    let owner = r.service;
    let client = false;
    let work = false;
    switch (e.action) {
      case "send":
        check(s.client === "idle");
        route(r.client, r.service);
        s.client = "incoming";
        s.sentFrame = e.frame;
        owner = r.client;
        client = true;
        break;
      case "accept":
        check(s.client === "incoming" && s.work === "not-started");
        s.client = "pending";
        s.work = "accepted";
        client = true;
        work = true;
        break;
      case "call":
        check(
          sync &&
            pending &&
            s.work === "accepted" &&
            (!store || s.cacheStep === "miss"),
        );
        if (store) s.cacheStep = "database-read";
        route(r.service, r.target);
        s.work = "calling";
        work = true;
        break;
      case "cache-lookup":
        check(
          !!store &&
            sync &&
            pending &&
            s.work === "accepted" &&
            s.cacheStep === undefined,
        );
        route(r.service, store!.cache);
        s.cacheStep = "lookup";
        s.work = "calling";
        work = true;
        break;
      case "cache-hit":
      case "cache-miss": {
        const hit = e.action === "cache-hit";
        check(
          !!store &&
            pending &&
            s.cacheStep === "lookup" &&
            cached.has(r.recordKey!) === hit,
        );
        route(store!.cache, r.service);
        s.cacheStep = hit ? "hit" : "miss";
        s.work = hit ? "completed" : "accepted";
        owner = store!.cache;
        work = true;
        break;
      }
      case "database-result":
        check(
          !!store &&
            pending &&
            s.cacheStep === "database-read" &&
            s.work === "calling",
        );
        route(store!.database, r.service);
        s.cacheStep = "database-returned";
        owner = store!.database;
        work = true;
        break;
      case "cache-fill":
        check(
          !!store &&
            pending &&
            s.cacheStep === "database-returned" &&
            !cached.has(r.recordKey!),
        );
        route(r.service, store!.cache);
        cached.add(r.recordKey!);
        cacheHistory.push({ frame: effectiveFrame, keys: [...cached] });
        s.cacheStep = "filled";
        s.work = "completed";
        work = true;
        break;
      case "wait":
        check(sync && s.work === "calling");
        s.work = "waiting";
        work = true;
        break;
      case "enqueue":
        check(!sync && pending && s.work === "accepted");
        route(r.service, r.queue!);
        s.work = "queued";
        work = true;
        break;
      case "acknowledge":
        check(
          !sync &&
            pending &&
            ["queued", "running", "completed", "failed"].includes(s.work),
        );
        route(r.service, r.client);
        s.client = "acknowledged";
        s.replyFrame = effectiveFrame;
        client = true;
        break;
      case "request-work":
        check(!sync && s.work === "queued");
        route(r.target, r.queue!);
        owner = r.target;
        work = true;
        break;
      case "start-work":
        check(!sync && s.work === "queued");
        route(r.queue!, r.target);
        s.work = "running";
        owner = r.target;
        work = true;
        break;
      case "process":
        check(!sync && s.work === "running");
        owner = r.target;
        work = true;
        break;
      case "complete":
        check(
          sync ? ["calling", "waiting"].includes(s.work) : s.work === "running",
        );
        s.work = "completed";
        owner = sync ? r.service : r.target;
        work = true;
        break;
      case "reply":
        check(sync && pending && s.work === "completed");
        route(r.service, r.client);
        s.client = "succeeded";
        s.replyFrame = effectiveFrame;
        client = true;
        break;
      case "fail-work":
        check(
          sync ? ["calling", "waiting"].includes(s.work) : s.work === "running",
        );
        s.work = "failed";
        owner = sync ? r.service : r.target;
        work = true;
        break;
      case "fail-request":
        check(pending && s.work === "failed");
        route(r.service, r.client);
        s.client = "failed";
        s.replyFrame = effectiveFrame;
        client = true;
        break;
      case "timeout":
        check(s.client === "incoming" || pending);
        s.client = "timed-out";
        s.replyFrame = effectiveFrame;
        owner = r.client;
        client = true;
        break;
    }
    const op = e.operation === null ? undefined : operations.get(e.operation);
    if (e.operation !== null && (!op || op.actor !== owner))
      throw new Error(
        "Execution operation is not bound to the acting participant.",
      );
    if (client) {
      s.clientOperation = e.operation;
      s.clientAction = e.action;
      s.clientEnd = e.endFrame;
    }
    if (work) {
      s.workOperation = e.operation;
      s.workAction = e.action;
      s.workEnd = e.endFrame;
    }
    history.push({ frame: effectiveFrame, state: { ...s } });
  }
  history.sort((a, b) => a.frame - b.frame);

  function at(frame: number) {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= durationInFrames)
      throw new Error("Invalid execution frame.");
    const current = new Map(g.requests.map((r) => [r.id, initial(r.id)]));
    for (const h of history) {
      if (h.frame > frame) break;
      current.set(h.state.id, { ...h.state });
    }
    const items = g.requests.map((r) => {
      const s = current.get(r.id)!;
      return {
        ...r,
        clientActor: r.client,
        ...s,
        elapsedFrames:
          s.sentFrame === null ? 0 : (s.replyFrame ?? frame) - s.sentFrame,
      };
    });
    const activeOperations = new Set<string>();
    for (const s of items) {
      if (s.clientOperation && frame < s.clientEnd)
        activeOperations.add(s.clientOperation);
      if (
        s.workOperation &&
        (frame < s.workEnd ||
          ["calling", "waiting", "running"].includes(s.work))
      )
        activeOperations.add(s.workOperation);
    }
    const currentEvents = events.filter(
      (e) => frame >= e.frame && frame < e.endFrame,
    );
    for (const e of currentEvents)
      if (e.operation) activeOperations.add(e.operation);
    const transfers = currentEvents.flatMap((e) => {
      const r = requests.get(e.request)!;
      let endpoints: [string, string] | undefined;
      switch (e.action) {
        case "send":
          endpoints = [r.client, r.service];
          break;
        case "call":
          endpoints = [r.service, r.target];
          break;
        case "cache-lookup":
        case "cache-fill":
          endpoints = [r.service, store!.cache];
          break;
        case "cache-hit":
        case "cache-miss":
          endpoints = [store!.cache, r.service];
          break;
        case "database-result":
          endpoints = [store!.database, r.service];
          break;
        case "enqueue":
          endpoints = [r.service, r.queue!];
          break;
        case "request-work":
          endpoints = [r.target, r.queue!];
          break;
        case "start-work":
          endpoints = [r.queue!, r.target];
          break;
        case "acknowledge":
        case "reply":
        case "fail-request":
          endpoints = [r.service, r.client];
          break;
      }
      return endpoints
        ? [
            {
              request: r.id,
              action: e.action,
              from: endpoints[0],
              to: endpoints[1],
              progress:
                e.endFrame - e.frame === 1
                  ? 1
                  : (frame - e.frame) / (e.endFrame - e.frame - 1),
            },
          ]
        : [];
    });
    const count = (state: WorkState) =>
      items.filter((r) => r.work === state).length;
    const cacheContents = store
      ? (cacheHistory.filter((h) => h.frame <= frame).at(-1)?.keys ??
        store.initialCachedKeys)
      : undefined;
    return {
      items,
      transfers,
      ...(store
        ? {
            dataStore: {
              cache: store.cache,
              database: store.database,
              records: store.records.map((r) => ({ ...r })),
              cachedKeys: [...cacheContents!],
            },
          }
        : {}),
      activeOperations: [...activeOperations],
      counts: {
        notStarted: count("not-started"),
        accepted: count("accepted"),
        calling: count("calling"),
        waiting: count("waiting"),
        queued: count("queued"),
        running: count("running"),
        completed: count("completed"),
        failed: count("failed"),
        acknowledged: items.filter((r) => r.client === "acknowledged").length,
      },
    };
  }
  return {
    graph: structuredClone(g),
    events: structuredClone(events),
    durationInFrames,
    at,
  };
}

export function compileChannelExecutionPlanV1(
  sourceInput: unknown,
  planInput: unknown,
) {
  const { source } = validateVisualPlanningSourceV1(sourceInput);
  const plan = ChannelExecutionPlanV1Schema.parse(planInput);
  const artworkKinds: Record<
    ChannelExecutionPlanV1["actors"][number]["kind"],
    DiagramObjectKind
  > = {
    client: "computer",
    service: "server",
    dependency: "server",
    queue: "queue",
    worker: "server",
  };
  if (plan.cacheAside && plan.composition !== "architecture-v1")
    throw new Error("Cache execution requires architecture composition.");
  const artwork =
    plan.artworkPresentation === "standard-v2"
      ? architectureArtworkForDiagram(
          {
            nodes: plan.actors.map((a) => ({
              id: a.id,
              label: a.label,
              kind:
                a.id === plan.cacheAside?.database
                  ? "database"
                  : a.kind === "client" &&
                      ["browser", "web browser"].includes(
                        a.label.trim().toLowerCase(),
                      )
                    ? "browser"
                    : a.kind === "service" &&
                        ["api", "api gateway"].includes(
                          a.label.trim().toLowerCase(),
                        )
                      ? "api"
                      : artworkKinds[a.kind],
            })),
            groups: [],
          },
          2,
        )
      : undefined;
  if (plan.artworkPresentation === "standard-v2" && !artwork)
    throw new Error(
      "Unbound standard execution artwork; exact catalog roles required.",
    );
  const groups = new Map<string, typeof plan.events>();
  const indices = new Map(source.captions.map((c, i) => [c.id, i]));
  let previous = -1;
  for (const e of plan.events) {
    const index = indices.get(e.captionId);
    if (index === undefined || index < previous)
      throw new Error("Unknown or unordered execution caption anchor.");
    previous = index;
    const group = groups.get(e.captionId) ?? [];
    group.push(e);
    groups.set(e.captionId, group);
  }
  const events: Event[] = [];
  for (const caption of source.captions) {
    const group = groups.get(caption.id) ?? [];
    const start = captionBoundaryFrame(caption.startMs, source.fps);
    const end = captionBoundaryFrame(caption.endMs, source.fps);
    if (group.length > end - start)
      throw new Error("Insufficient measured frames for execution events.");
    group.forEach(({ request, action, operation }, i) => {
      const boundary = (n: number) =>
        start + Math.floor((n * (end - start)) / group.length);
      events.push({
        request,
        action,
        operation,
        frame: boundary(i),
        endFrame: boundary(i + 1),
      });
    });
  }
  const compiled = compileExecutionTimeline(
    {
      actors: plan.actors,
      routes: plan.routes,
      requests: plan.requests,
      operations: plan.operations,
      ...(plan.cacheAside ? { cacheAside: plan.cacheAside } : {}),
    },
    events,
    source.durationInFrames,
  );
  const actorIds = new Set(plan.actors.map((a) => a.id));
  const introduced = new Map<string, number>();
  for (const entrance of plan.introductions ?? []) {
    const index = indices.get(entrance.captionId);
    if (
      !actorIds.has(entrance.actor) ||
      index === undefined ||
      introduced.has(entrance.actor)
    )
      throw new Error("Unbound or duplicate execution introduction.");
    introduced.set(
      entrance.actor,
      captionBoundaryFrame(source.captions[index]!.startMs, source.fps),
    );
  }
  const visible = (id: string, frame: number) =>
    frame >= (introduced.get(id) ?? 0);
  // Validate presentation against the same compiled transfers/operations;
  // an entrance cannot hide a causal participant when it is needed.
  for (const e of events) {
    for (const frame of new Set([e.frame, e.endFrame - 1])) {
      const current = compiled.at(frame);
      if (
        current.transfers.some(
          (t) => !visible(t.from, frame) || !visible(t.to, frame),
        ) ||
        plan.operations.some(
          (op) =>
            current.activeOperations.includes(op.id) &&
            !visible(op.actor, frame),
        )
      )
        throw new Error(
          "Execution introduction occurs after a participant is needed.",
        );
    }
  }
  return {
    ...compiled,
    source: structuredClone(source),
    plan: structuredClone(plan),
    artwork: artwork ? structuredClone(artwork) : undefined,
    at(frame: number) {
      const state = compiled.at(frame);
      return {
        ...state,
        visibleActors: plan.actors
          .filter((a) => visible(a.id, frame))
          .map((a) => a.id),
      };
    },
  };
}

// Shared render-capability gate, usable before accepting a model response.
const artwork = {
  client: "browser",
  service: "server",
  dependency: "server",
  queue: "queue",
  worker: "server",
} as const;

export function compileExecutionLayout(
  sourceInput: unknown,
  planInput: unknown,
  formatInput: unknown,
  captionMode: "sidecar" | "burned-in",
  allowedAssets?: readonly string[],
) {
  const compiled = compileChannelExecutionPlanV1(sourceInput, planInput);
  const format = FormatSchema.parse(formatInput);
  const g = compiled.graph;
  const first = g.requests[0]!;
  const architecture = compiled.plan.composition === "architecture-v1";
  const clients = architecture
    ? [...new Set(g.requests.map((r) => r.client))]
    : [first.client];
  const ordered = [
    ...clients,
    first.service,
    ...(first.queue ? [first.queue] : []),
    ...(g.cacheAside ? [g.cacheAside.cache] : []),
    first.target,
  ];
  const neighbors = (from: string, to: string) =>
    (clients.includes(from) && to === first.service) ||
    (clients.includes(to) && from === first.service) ||
    (g.cacheAside
      ? (from === first.service &&
          [g.cacheAside.cache, g.cacheAside.database].includes(to)) ||
        (to === first.service &&
          [g.cacheAside.cache, g.cacheAside.database].includes(from))
      : !clients.includes(from) &&
        !clients.includes(to) &&
        Math.abs(ordered.indexOf(from) - ordered.indexOf(to)) === 1);
  const allowed =
    allowedAssets === undefined ? undefined : new Set(allowedAssets);
  if (
    (!architecture && format.width <= format.height) ||
    clients.length > 2 ||
    format.fps !== compiled.source.fps ||
    (captionMode !== "sidecar" && captionMode !== "burned-in") ||
    (captionMode === "burned-in" &&
      compiled.source.captions.some((c) => c.text.length > 120)) ||
    g.actors.length !== ordered.length ||
    g.operations.length < 1 ||
    g.operations.length > 8 ||
    g.requests.length > 4 ||
    g.requests.some(
      (r) =>
        (!architecture && r.client !== first.client) ||
        r.service !== first.service ||
        r.target !== first.target ||
        r.queue !== first.queue ||
        r.mode !== first.mode,
    ) ||
    g.actors.some(
      (a) =>
        !ordered.includes(a.id) ||
        (allowed !== undefined &&
          !allowed.has(
            a.id === g.cacheAside?.database ? "database" : artwork[a.kind],
          )),
    ) ||
    g.routes.some((r) => !neighbors(r.from, r.to))
  )
    throw new Error(
      "Unsupported execution preview topology, assets, format or caption mode.",
    );
  return { compiled, format, ordered };
}
