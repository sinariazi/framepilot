import { describe, expect, it } from "vitest";
import {
  ChannelExecutionPlanV1Schema,
  compileChannelExecutionPlanV1,
  compileExecutionTimeline,
} from "./channel-execution-plan.ts";
import { executionFixture as fixture } from "./channel-execution-plan.fixture.ts";
import { cacheExecutionFixture } from "./channel-cache-execution.fixture.ts";

const compile = ({ source, plan } = fixture()) =>
  compileChannelExecutionPlanV1(source, plan);

describe("caption-anchored channel execution", () => {
  it("acknowledges only after transfer arrival, then completes independent background work", () => {
    const result = compile();
    const [send, accept, enqueue, ack, start, complete] = result.events;
    expect(result.at(send!.frame).items[0]).toMatchObject({
      client: "incoming",
      work: "not-started",
    });
    expect(result.at(accept!.frame).items[0]).toMatchObject({
      client: "pending",
      work: "accepted",
    });
    expect(result.at(enqueue!.frame).counts.queued).toBe(0);
    expect(result.at(enqueue!.endFrame - 1).counts.queued).toBe(1);
    expect(result.at(ack!.frame).items[0]).toMatchObject({
      client: "pending",
      work: "queued",
    });
    const accepted = result.at(ack!.endFrame - 1);
    expect(accepted.items[0]).toMatchObject({
      client: "acknowledged",
      work: "queued",
    });
    expect(accepted.activeOperations).toContain("reply");
    expect(result.at(start!.endFrame - 1).items[0]).toMatchObject({
      client: "acknowledged",
      work: "running",
    });
    expect(result.at(complete!.frame).items[0]).toMatchObject({
      client: "acknowledged",
      work: "completed",
    });
    expect(result.at(complete!.frame).items[0]!.elapsedFrames).toBe(
      accepted.items[0]!.elapsedFrames,
    );
    expect(result.at(complete!.frame).counts.completed).toBe(1);
  });

  it("keeps a synchronous client waiting until an explicit completed result arrives", () => {
    const result = compile(fixture("sync"));
    const wait = result.events.find((e) => e.action === "wait")!;
    const reply = result.events.find((e) => e.action === "reply")!;
    expect(result.at(wait.endFrame - 1).items[0]).toMatchObject({
      client: "pending",
      work: "waiting",
    });
    expect(result.at(wait.endFrame - 1).activeOperations).toContain("dispatch");
    expect(result.at(reply.frame).items[0]).toMatchObject({
      client: "pending",
      work: "completed",
    });
    expect(result.at(reply.endFrame - 1).items[0]).toMatchObject({
      client: "succeeded",
      work: "completed",
    });
  });

  it("distinguishes timeout, explicit work failure and client failure without changing acknowledged clients", () => {
    const f = fixture("async");
    f.plan.events[5]!.action = "fail-work";
    const failed = compile(f).at(f.source.durationInFrames - 1);
    expect(failed.items[0]).toMatchObject({
      client: "acknowledged",
      work: "failed",
    });
    const sync = fixture("sync");
    sync.plan.events[4]!.action = "fail-work";
    sync.plan.events[5]!.action = "fail-request";
    expect(
      compile(sync).at(sync.source.durationInFrames - 1).items[0],
    ).toMatchObject({ client: "failed", work: "failed" });
    const timeout = fixture("sync");
    timeout.plan.events = timeout.plan.events.slice(0, 4);
    timeout.plan.events.push({
      request: "a",
      action: "timeout",
      operation: null,
      captionId: timeout.source.captions[4]!.id,
    });
    expect(
      compile(timeout).at(timeout.source.durationInFrames - 1).items[0],
    ).toMatchObject({ client: "timed-out", work: "waiting" });
  });

  it("conserves concurrent work and is independent of seek order and returned data mutation", () => {
    const f = fixture();
    f.plan.requests.push({
      ...f.plan.requests[0]!,
      id: "b",
      label: "Request B",
    });
    f.plan.events = f.plan.events.flatMap((e) => [e, { ...e, request: "b" }]);
    const original = structuredClone(f);
    const result = compile(f);
    for (let frame = 0; frame < f.source.durationInFrames; frame++) {
      const s = result.at(frame);
      const { acknowledged, ...work } = s.counts;
      expect(Object.values(work).reduce((a, b) => a + b, 0)).toBe(2);
      expect(acknowledged).toBeLessThanOrEqual(2);
      for (const transfer of s.transfers)
        expect(transfer.progress).toBeGreaterThanOrEqual(0);
    }
    const at =
      result.events.find((e) => e.action === "start-work")!.endFrame - 1;
    const before = result.at(at);
    result.at(f.source.durationInFrames - 1);
    result.at(0);
    result.graph.actors[0]!.label = "Changed";
    result.at(at).items[0]!.label = "Changed";
    expect(result.at(at)).toEqual(before);
    expect(f).toEqual(original);
  });

  it("rejects unbound identities, impossible outcomes, missing routes and authored frame coordinates", () => {
    const invalid = fixture();
    invalid.plan.events[2]!.captionId = "missing";
    expect(() => compile(invalid)).toThrow(/caption/);
    const premature = fixture();
    premature.plan.events[2]!.action = "acknowledge";
    premature.plan.events[2]!.operation = null;
    expect(() => compile(premature)).toThrow(/Impossible/);
    const duplicate = fixture();
    duplicate.plan.events.push({ ...duplicate.plan.events.at(-1)! });
    expect(() => compile(duplicate)).toThrow(/Impossible/);
    const missing = fixture();
    missing.plan.routes = missing.plan.routes.filter((r) => r.to !== "queue");
    expect(() => compile(missing)).toThrow(/route/);
    const operation = fixture();
    operation.plan.events[2]!.operation = "process";
    expect(() => compile(operation)).toThrow(/participant/);
    const raw = fixture();
    expect(
      ChannelExecutionPlanV1Schema.safeParse({
        ...raw.plan,
        events: raw.plan.events.map((e) => ({ ...e, frame: 1 })),
      }).success,
    ).toBe(false);
    const wrong = fixture("sync");
    wrong.plan.requests[0]!.target = "client";
    expect(() => compile(wrong)).toThrow(/binding/);
    expect(() => compile().at(-1)).toThrow(/frame/);
  });

  it("introduces actors at measured caption boundaries without changing execution", () => {
    const f = fixture();
    const baseline = compile(f);
    f.plan.introductions = [
      { actor: "queue", captionId: f.source.captions[1]!.id },
      { actor: "worker", captionId: f.source.captions[3]!.id },
    ];
    const result = compile(f);
    const start = result.events.find((e) => e.action === "start-work")!;
    expect(result.at(0).visibleActors).toEqual(["client", "service"]);
    expect(result.at(start.frame - 1).visibleActors).toEqual([
      "client",
      "service",
      "queue",
    ]);
    expect(result.at(start.frame).visibleActors).toEqual([
      "client",
      "service",
      "queue",
      "worker",
    ]);
    for (const e of result.events) {
      expect(result.at(e.frame).items).toEqual(baseline.at(e.frame).items);
      expect(result.at(e.endFrame - 1).counts).toEqual(
        baseline.at(e.endFrame - 1).counts,
      );
    }
    const late = fixture();
    late.plan.introductions = [
      { actor: "queue", captionId: late.source.captions[2]!.id },
    ];
    expect(() => compile(late)).toThrow(/after a participant is needed/);
    const unknown = fixture();
    unknown.plan.introductions = [
      { actor: "missing", captionId: unknown.source.captions[0]!.id },
    ];
    expect(() => compile(unknown)).toThrow(/introduction/);
    const duplicate = fixture();
    duplicate.plan.introductions = [
      { actor: "worker", captionId: duplicate.source.captions[0]!.id },
      { actor: "worker", captionId: duplicate.source.captions[1]!.id },
    ];
    expect(() => compile(duplicate)).toThrow(/introduction/);
  });

  it("resolves exact standard artwork without changing the execution timeline", () => {
    const f = fixture();
    const before = compile(f);
    f.plan.artworkPresentation = "standard-v2";
    f.plan.actors = f.plan.actors.map((a) => ({
      ...a,
      label:
        a.kind === "client"
          ? "Checkout"
          : a.kind === "service"
            ? "Order service"
            : a.kind === "queue"
              ? "Amazon SQS"
              : "Inventory worker",
    }));
    const result = compile(f);
    expect(result.artwork).toEqual({
      version: 2,
      nodes: [
        { nodeId: "client", assetId: "generic:desktop" },
        { nodeId: "service", assetId: "generic:server" },
        { nodeId: "queue", assetId: "aws:sqs" },
        { nodeId: "worker", assetId: "generic:server" },
      ],
    });
    expect(result.events).toEqual(before.events);
    for (const e of result.events)
      expect(result.at(e.frame).counts).toEqual(before.at(e.frame).counts);
    expect(before.artwork).toBeUndefined();
    f.plan.actors.find((a) => a.kind === "queue")!.label =
      "Unknown queue product";
    expect(() => compile(f)).toThrow(/exact catalog roles/);
    f.plan.actors.find((a) => a.kind === "queue")!.label = "AWS Lambda";
    expect(() => compile(f)).toThrow(/exact catalog roles/);
  });

  it("rejects overlapping transitions for the same request in legacy timeline input", () => {
    const result = compile();
    const events = structuredClone(result.events);
    events[1]!.frame = events[0]!.endFrame - 1;
    expect(() =>
      compileExecutionTimeline(result.graph, events, result.durationInFrames),
    ).toThrow(/chronology/);
  });
});

describe("explicit cache-aside execution", () => {
  it("only fills on arrival and resolves a later hit without a database call", () => {
    const f = cacheExecutionFixture();
    const result = compileChannelExecutionPlanV1(f.source, f.plan);
    const fill = result.events.find((e) => e.action === "cache-fill")!;
    const hit = result.events.find((e) => e.action === "cache-hit")!;
    expect(result.at(fill.frame).dataStore?.cachedKeys).toEqual([]);
    expect(result.at(fill.endFrame - 1).dataStore?.cachedKeys).toEqual([
      "product-42",
    ]);
    expect(result.at(hit.frame).items[1]!.cacheStep).toBe("lookup");
    expect(result.at(hit.endFrame - 1).items[1]!.cacheStep).toBe("hit");
    expect(result.events.filter((e) => e.action === "call")).toHaveLength(1);
    expect(result.at(f.source.durationInFrames - 1).items[1]!.client).toBe(
      "succeeded",
    );
    expect(result.at(0).dataStore?.cachedKeys).toEqual([]);
    expect(result.artwork?.nodes.find((n) => n.nodeId === "db")?.assetId).toBe(
      "generic:database",
    );
  });
  it("rejects invented hits, false misses and fills without returned data", () => {
    const early = cacheExecutionFixture();
    const miss = early.plan.events.find((e) => e.action === "cache-miss")!;
    miss.action = "cache-hit";
    miss.operation = "hit";
    expect(() =>
      compileChannelExecutionPlanV1(early.source, early.plan),
    ).toThrow(/Impossible/);
    const late = cacheExecutionFixture();
    const hit = late.plan.events.find((e) => e.action === "cache-hit")!;
    hit.action = "cache-miss";
    hit.operation = "miss";
    expect(() => compileChannelExecutionPlanV1(late.source, late.plan)).toThrow(
      /Impossible/,
    );
    const noData = cacheExecutionFixture();
    noData.plan.events = noData.plan.events.filter(
      (e) => e.action !== "database-result",
    );
    expect(() =>
      compileChannelExecutionPlanV1(noData.source, noData.plan),
    ).toThrow(/Impossible/);
  });
});
