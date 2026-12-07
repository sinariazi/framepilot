import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { openMicroCheckpointStore } from "./documentary-micro-store.ts";
import {
  generateMicroSection,
  type MicroSectionCheckpoint,
} from "./documentary-micro-section.ts";
import { AiError, type AiProvider, type GenerationRequest } from "./types.ts";
import {
  GatewayProvider,
  GATEWAY_MODEL,
  type GatewayUsageEvent,
} from "./gateway.ts";

const digest = "a".repeat(64);
const input = {
  brief: {
    schemaVersion: 1,
    topic: "HTTP",
    audience: "Beginners",
    tone: "educational",
    language: "en",
    targetDurationSec: 12,
    format: { width: 1920, height: 1080, fps: 30 },
    themeId: "minimal-ink",
  },
  sectionIndex: 0,
  sectionCount: 1,
  section: { heading: "Requests", objective: "Explain HTTP requests" },
  thesis: "How the web works",
  priorHeadings: [],
  sceneCount: 2,
  identity: { provider: "ollama", model: "fixture", digest },
  runId: "fixture-run",
};
const plan = [
  { heading: "Protocol", objective: "Define HTTP" },
  { heading: "Delivery", objective: "Explain request transfer" },
];
const first = {
  narration:
    "HTTP defines a common language for exchanging messages across web applications.",
};
const second = {
  narration: "The browser sends a request to the server for a resource.",
};
const title = { type: "typography", headline: "A common language" };
const diagram = {
  type: "diagram",
  title: "Request",
  nodes: [
    { label: "Browser", kind: "browser" },
    { label: "Server", kind: "server" },
  ],
  edges: [{ from: 1, to: 2 }],
};
const broken = { ...diagram, edges: [{ from: 1, to: 3 }] };

function fixture(responses: unknown[], modelDigest = digest) {
  const calls: string[] = [];
  const requests: string[] = [];
  const provider: AiProvider = {
    async listModels() {
      return [{ name: "fixture", digest: modelDigest }];
    },
    async unload() {},
    async generate<T>(request: GenerationRequest<T>) {
      calls.push(request.messages[0]!.content);
      requests.push(request.messages[1]!.content);
      if (!responses.length) throw new Error("Unexpected inference");
      const response = responses.shift();
      if (response instanceof Error) throw response;
      const parsed = request.validator.safeParse(response);
      if (!parsed.success)
        throw new AiError("SCHEMA_INVALID", "Invalid fixture response.");
      return {
        model: "fixture",
        data: parsed.data,
        metrics: {
          elapsedMs: 1,
          attempts: 1,
          reasoningRemoved: false,
        },
      };
    },
  };
  return { provider, calls, requests };
}

describe("recoverable micro-section generation", () => {
  it.each([
    {
      narration:
        "HTTP is a protocol used by different software applications to exchange messages over a network in a standardized and interoperable way.",
    },
    { narration: "HTTP exchanges messages." },
  ])(
    "edits a length-rejected draft instead of starting from scratch",
    async (draft) => {
      const run = fixture([...plan, draft, first, title, second, diagram]);
      const rejected = vi.fn();
      const result = await generateMicroSection(run.provider, input, {
        onCheckpoint: async () => {},
        onRejected: rejected,
      });
      expect(run.calls).toHaveLength(7);
      expect(JSON.parse(run.requests[2]!).rejectedDraft).toBeUndefined();
      const repair = JSON.parse(run.requests[3]!);
      expect(repair.rejectedDraft).toBe(draft.narration);
      expect(repair.rejectedDraftWords).toBe(
        draft.narration.split(/\s+/).length,
      );
      expect(repair.desiredWordChange).toBe(
        repair.budget.targetWords - repair.rejectedDraftWords,
      );
      expect(run.calls[3]).toContain(
        "Edit the supplied rejected narration itself",
      );
      expect(repair.thesis).toBeUndefined();
      expect(repair.sectionObjective).toBeUndefined();
      expect(repair.instructions).toBeUndefined();
      expect(repair.previousNarration).toBeUndefined();
      expect(repair.nextObjective).toBeUndefined();
      expect(repair.sceneObjective).toBe(plan[0]!.objective);
      expect(rejected).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(rejected.mock.calls)).not.toContain(
        draft.narration,
      );
      expect(result.checkpoint.scenes[0]?.narration.data).toEqual(first);
      expect(result.checkpoint.scenes[0]?.narration.attempts).toBe(2);
      expect(JSON.parse(run.requests[5]!).rejectedDraft).toBeUndefined();
    },
  );

  it("does not copy arbitrary provider error content into narration repairs", async () => {
    const run = fixture([
      ...plan,
      new AiError("SCHEMA_INVALID", "untrusted provider response"),
      first,
      title,
      second,
      diagram,
    ]);
    await generateMicroSection(run.provider, input, {
      onCheckpoint: async () => {},
    });
    const repair = JSON.parse(run.requests[3]!);
    expect(repair.rejectedDraft).toBeUndefined();
    expect(repair.repair).toBe(
      "Return a schema-valid response for only this narration.",
    );
    expect(run.requests[3]).not.toContain("untrusted provider response");
  });

  it("accepts uneven scene narration within the original section budget and replays exactly", async () => {
    const longer = {
      narration:
        "HTTP defines a common language that enables many different web applications to exchange messages reliably.",
    };
    const shorter = {
      narration: "The browser sends a request to the server.",
    };
    const run = fixture([...plan, longer, title, shorter, diagram]);
    const options = { adaptiveNarration: true, onCheckpoint: async () => {} };
    const result = await generateMicroSection(run.provider, input, options);
    expect(run.calls).toHaveLength(6);
    expect(result.script.segments.map((scene) => scene.narration)).toEqual([
      longer.narration,
      shorter.narration,
    ]);
    const durations = result.storyboard.scenes.map(
      (scene) => scene.estimatedDurationSec,
    );
    expect(durations[0]).toBeGreaterThan(durations[1]!);
    expect(durations.reduce((sum, duration) => sum + duration, 0)).toBeCloseTo(
      12,
    );
    expect(result.checkpoint.scenes[0]?.narration.pacingPolicy).toBe(
      "adaptive-section-v1",
    );
    const replay = fixture([]);
    const again = await generateMicroSection(replay.provider, input, {
      ...options,
      resume: result.checkpoint,
    });
    expect(replay.calls).toHaveLength(0);
    expect(again.storyboard).toEqual(result.storyboard);
    await expect(
      generateMicroSection(replay.provider, input, {
        resume: result.checkpoint,
        onCheckpoint: async () => {},
      }),
    ).rejects.toThrow("Invalid micro-checkpoint prefix");
    expect(replay.calls).toHaveLength(0);
  });

  it("reuses a frozen narration and repairs the exact hosted visual schema fields", async () => {
    let saved: MicroSectionCheckpoint | undefined;
    const initial = fixture([...plan, first, title, second, new AiError("TIMEOUT", "Interrupted visual")]);
    await expect(generateMicroSection(initial.provider, input, {
      onCheckpoint: async (checkpoint) => { saved = structuredClone(checkpoint); },
    })).rejects.toMatchObject({ code: "TIMEOUT" });
    // The following mocked Gateway run is independently bound to its own
    // identity. Never change identity of a saved production checkpoint.
    const hostedInput = {
      ...input,
      identity: {
        provider: "vercel-ai-gateway",
        model: GATEWAY_MODEL,
        upstream: "alibaba",
        modelRevision: "unpinned-upstream",
      },
    };
    const responses = [
      ...plan,
      first,
      title,
      second,
      {
        ...diagram,
        nodes: [{ label: "PRIVATE_FIXTURE_LABEL", kind: "not-an-object-kind" }, diagram.nodes[1]],
        edges: [{ from: "node-1", to: 2 }],
      },
      diagram,
    ];
    const fetchImpl = vi.fn<typeof fetch>();
    for (const data of responses) {
      fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify({
        model: GATEWAY_MODEL,
        choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(data) } }],
        usage: { prompt_tokens: 100, completion_tokens: 20 },
      })));
    }
    const provider = new GatewayProvider({
      authorized: true,
      apiKey: "test-key-not-real",
      model: GATEWAY_MODEL,
      rates: {
        inputNanoUsd: 60,
        outputNanoUsd: 480,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
      budgetNanoUsd: 120_000_000,
      recordUsage: () => {},
      fetchImpl,
    });
    const onRejected = vi.fn();
    const result = await generateMicroSection(provider, hostedInput, {
      onCheckpoint: async () => {},
      onRejected,
    });
    expect(saved?.scenes[1]?.narration.data).toEqual(second);
    expect(result.checkpoint.scenes[1]?.narration.data).toEqual(second);
    expect(result.checkpoint.scenes[1]?.visual?.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(7);
    const request = JSON.parse(String(fetchImpl.mock.calls[5]?.[1]?.body));
    const retry = JSON.parse(String(fetchImpl.mock.calls[6]?.[1]?.body));
    const context = JSON.parse(request.messages[1].content);
    const repair = JSON.parse(retry.messages[1].content);
    expect(context.example).toEqual({ ...diagram, title: "Request transfer" });
    expect(request.messages[0].content).toContain("Use generic when no specific kind fits");
    expect(repair.narration).toBe(second.narration);
    expect(repair.repair).toContain("nodes.0.kind");
    expect(repair.repair).toContain("edges.0.from");
    expect(retry.messages[1].content).not.toContain("PRIVATE_FIXTURE_LABEL");
    expect(retry.messages[1].content).not.toContain("not-an-object-kind");
    expect(JSON.stringify(onRejected.mock.calls)).not.toContain("PRIVATE_FIXTURE_LABEL");
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(provider.summary().requests).toBe(7);
  });

  it("uses the hosted adapter for bounded micro stages and accounts for rejected visuals", async () => {
    const responses = [
      { objective: plan[0]!.objective },
      { objective: plan[1]!.objective },
      first,
      title,
      second,
      broken,
      diagram,
    ];
    const events: GatewayUsageEvent[] = [];
    const fetchImpl = vi.fn<typeof fetch>();
    for (const data of responses) {
      fetchImpl.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: GATEWAY_MODEL,
            choices: [
              {
                finish_reason: "stop",
                message: { role: "assistant", content: JSON.stringify(data) },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 20 },
          }),
        ),
      );
    }
    const provider = new GatewayProvider({
      authorized: true,
      apiKey: "test-key-not-real",
      model: GATEWAY_MODEL,
      rates: {
        inputNanoUsd: 60,
        outputNanoUsd: 480,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
      budgetNanoUsd: 120_000_000,
      recordUsage: (event) => events.push(event),
      fetchImpl,
    });
    const onCheckpoint = vi.fn(async () => {});
    const result = await generateMicroSection(
      provider,
      {
        ...input,
        identity: {
          provider: "vercel-ai-gateway",
          model: GATEWAY_MODEL,
          upstream: "alibaba",
          modelRevision: "unpinned-upstream",
        },
      },
      { guidedPlanning: true, onCheckpoint },
    );
    expect(result.storyboard.scenes).toHaveLength(2);
    expect(onCheckpoint).toHaveBeenCalledTimes(6);
    expect(fetchImpl).toHaveBeenCalledTimes(7);
    expect(result.checkpoint.scenes[1]?.visual?.attempts).toBe(2);
    expect(provider.summary()).toMatchObject({
      requests: 7,
      unknownRequests: 0,
      blocked: false,
      estimatedReportedUsageNanoUsd: 109200,
    });
    expect(events.map((event) => event.event)).toEqual(
      Array.from({ length: 7 }, () => ["reserved", "settled"]).flat(),
    );
    const caps = fetchImpl.mock.calls.map(
      ([, init]) => JSON.parse(String(init?.body)).max_tokens,
    );
    expect(caps).toEqual([256, 256, 512, 512, 512, 512, 512]);
  });

  it("resumes a legacy objective prefix with role guidance and rejects repeated content", async () => {
    let saved: MicroSectionCheckpoint | undefined;
    const initial = fixture([
      plan[0],
      new AiError("TIMEOUT", "Interrupted planning"),
    ]);
    const onCheckpoint = async (value: MicroSectionCheckpoint) => {
      saved = structuredClone(value);
    };
    await expect(
      generateMicroSection(initial.provider, input, { onCheckpoint }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    const retained = structuredClone(saved!);
    const rejected = vi.fn();
    const resumed = fixture([
      { objective: plan[0]!.objective },
      { objective: plan[1]!.objective },
      first,
      title,
      second,
      diagram,
    ]);
    const result = await generateMicroSection(resumed.provider, input, {
      resume: retained,
      guidedPlanning: true,
      onCheckpoint,
      onRejected: rejected,
    });
    expect(resumed.calls).toHaveLength(6);
    expect(result.checkpoint.plan[0]).toEqual(retained.plan[0]);
    expect(result.checkpoint.plan[1]).toMatchObject({
      data: { heading: plan[1]!.objective, objective: plan[1]!.objective },
      headingSource: "objective-derived",
      planningSource: "role-guided-v1",
      attempts: 2,
    });
    expect(rejected).toHaveBeenCalledTimes(1);
    expect(JSON.parse(resumed.requests[0]!)).toMatchObject({
      position: 2,
      coveredObjectives: [plan[0]!.objective],
      narrativeRole: expect.stringContaining("takeaway"),
    });
    expect(JSON.parse(resumed.requests[1]!).repair).toContain(
      "Objective repeats scene 1",
    );
    expect(resumed.calls[0]).toContain("Do not write a heading");
    const replay = fixture([]);
    await generateMicroSection(replay.provider, input, {
      resume: result.checkpoint,
      guidedPlanning: true,
      onCheckpoint,
    });
    expect(replay.calls).toHaveLength(0);
  });

  it("derives a distinct heading from a unique objective on resume", async () => {
    let saved: MicroSectionCheckpoint | undefined;
    const run = fixture([
      plan[0],
      new AiError("TIMEOUT", "Interrupted planning"),
    ]);
    const onCheckpoint = async (value: MicroSectionCheckpoint) => {
      saved = structuredClone(value);
    };
    await expect(
      generateMicroSection(run.provider, input, { onCheckpoint }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    const retained = structuredClone(saved!);
    const collision = { ...plan[1]!, heading: plan[0]!.heading };
    const resume = fixture([collision, first, title, second, diagram]);
    const result = await generateMicroSection(resume.provider, input, {
      resume: retained,
      repairHeadingCollisions: true,
      onCheckpoint,
    });
    expect(resume.calls).toHaveLength(5);
    expect(result.checkpoint.plan[0]).toEqual(retained.plan[0]);
    expect(result.checkpoint.plan[1]).toMatchObject({
      data: {
        heading: plan[1]!.objective,
        objective: plan[1]!.objective,
      },
      headingSource: "objective-derived",
      attempts: 1,
    });
    expect(result.script.segments[1]?.heading).toBe(plan[1]!.objective);
    const replay = fixture([]);
    await generateMicroSection(replay.provider, input, {
      resume: result.checkpoint,
      repairHeadingCollisions: true,
      onCheckpoint,
    });
    expect(replay.calls).toHaveLength(0);
  });

  it("never disguises duplicate objectives or a colliding derived heading", async () => {
    const duplicate = {
      heading: plan[0]!.heading,
      objective: plan[0]!.objective,
    };
    const occupied = {
      heading: plan[0]!.heading,
      objective: "Earlier heading",
    };
    const run = fixture([plan[0], duplicate, occupied]);
    const rejected = vi.fn();
    const onCheckpoint = vi.fn(async () => {});
    await expect(
      generateMicroSection(
        run.provider,
        { ...input, priorHeadings: ["Earlier heading"] },
        {
          repairHeadingCollisions: true,
          onCheckpoint,
          onRejected: rejected,
        },
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(run.calls).toHaveLength(3);
    expect(onCheckpoint).toHaveBeenCalledTimes(1);
    expect(rejected.mock.calls[0]?.[0].detail).toContain(
      "Objective repeats scene 1",
    );
    expect(rejected.mock.calls[1]?.[0].detail).toContain(
      "Heading repeats scene 1",
    );
  });

  it("retains accepted objectives when another objective fails and resumes planning", async () => {
    const duplicate = { heading: "Protocol", objective: "Another aspect" };
    const repeated = { heading: "Different", objective: "Define HTTP" };
    const run = fixture([plan[0], duplicate, repeated]);
    let saved: MicroSectionCheckpoint | undefined;
    const rejected = vi.fn();
    const onCheckpoint = vi.fn(async (value: MicroSectionCheckpoint) => {
      saved = structuredClone(value);
    });
    await expect(
      generateMicroSection(run.provider, input, {
        onCheckpoint,
        onRejected: rejected,
      }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(run.calls).toHaveLength(3);
    expect(run.calls.every((call) => call.includes("exactly ONE scene"))).toBe(
      true,
    );
    expect(saved?.plan.map((item) => item.data)).toEqual([plan[0]]);
    expect(saved?.scenes).toEqual([]);
    expect(onCheckpoint).toHaveBeenCalledTimes(1);
    expect(JSON.parse(run.requests[2]!).repair).toContain(
      "Heading repeats scene 1",
    );
    expect(JSON.parse(run.requests[1]!).acceptedObjectives).toEqual([plan[0]]);
    expect(rejected.mock.calls[1]?.[0]).toMatchObject({
      stage: "plan",
      sceneIndex: 1,
      detail:
        "Objective repeats scene 1. Cover a different aspect of the selected section.",
    });
    const resume = fixture([plan[1], first, title, second, diagram]);
    const result = await generateMicroSection(resume.provider, input, {
      resume: saved,
      onCheckpoint,
    });
    expect(resume.calls).toHaveLength(5);
    expect(JSON.parse(resume.requests[0]!).position).toBe(2);
    expect(result.checkpoint.plan.map((item) => item.data)).toEqual(plan);
  });

  it("rejects prior-section heading collisions and repairs only the current objective", async () => {
    const run = fixture([
      { heading: "  Earlier heading ", objective: "Explain HTTP" },
      ...plan,
      first,
      title,
      second,
      diagram,
    ]);
    const result = await generateMicroSection(
      run.provider,
      { ...input, priorHeadings: ["earlier heading"] },
      { onCheckpoint: async () => {} },
    );
    expect(run.calls).toHaveLength(7);
    expect(JSON.parse(run.requests[1]!).repair).toContain(
      "Heading repeats an earlier documentary scene (1)",
    );
    expect(result.checkpoint.plan[0]?.attempts).toBe(2);
  });

  it("reopens durable checkpoints and preserves every accepted stage", async () => {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), "fp-micro-test-"));
    const initial = fixture([...plan, first, title, second, broken, broken]);
    const store = openMicroCheckpointStore(dir);
    try {
      expect(() => openMicroCheckpointStore(dir)).toThrow();
      await expect(
        generateMicroSection(initial.provider, input, {
          onCheckpoint: store.save,
        }),
      ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
      store.close();
      const names = readdirSync(dir).sort();
      expect(names).toEqual([
        "checkpoint-001.json",
        "checkpoint-002.json",
        "checkpoint-003.json",
        "checkpoint-004.json",
        "checkpoint-005.json",
      ]);
      const original = names.map((name) =>
        readFileSync(join(dir, name), "utf8"),
      );
      const reopened = openMicroCheckpointStore(dir);
      try {
        const resume = fixture([diagram]);
        const result = await generateMicroSection(resume.provider, input, {
          resume: reopened.load(),
          onCheckpoint: reopened.save,
        });
        expect(resume.calls).toHaveLength(1);
        expect(result.storyboard.scenes).toHaveLength(2);
        expect(reopened.load()).toEqual(result.checkpoint);
        expect(
          names.map((name) => readFileSync(join(dir, name), "utf8")),
        ).toEqual(original);
        await expect(reopened.save(result.checkpoint)).rejects.toThrow(
          "Checkpoint sequence differs",
        );
      } finally {
        reopened.close();
      }
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("persists narration before visual failure and resumes only that visual", async () => {
    const run = fixture([...plan, first, title, second, broken, broken]);
    let saved: MicroSectionCheckpoint | undefined;
    const rejected = vi.fn();
    const onCheckpoint = vi.fn(async (value: MicroSectionCheckpoint) => {
      saved = structuredClone(value);
    });
    await expect(
      generateMicroSection(run.provider, input, {
        onCheckpoint,
        onRejected: rejected,
      }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(run.calls).toHaveLength(7);
    expect(onCheckpoint).toHaveBeenCalledTimes(5);
    expect(saved?.scenes).toHaveLength(2);
    expect(saved?.scenes[0]?.visual?.data).toEqual(title);
    expect(saved?.scenes[1]?.narration.data).toEqual(second);
    expect(saved?.scenes[1]?.visual).toBeUndefined();
    expect(rejected).toHaveBeenCalledTimes(2);
    expect(JSON.parse(run.requests[6]!).repair).toContain("node positions");
    const resume = fixture([diagram]);
    const result = await generateMicroSection(resume.provider, input, {
      resume: saved,
      onCheckpoint,
    });
    expect(resume.calls).toHaveLength(1);
    expect(resume.calls[0]).toContain("selected scene visual concept");
    expect(result.script.segments.map((scene) => scene.narration)).toEqual([
      first.narration,
      second.narration,
    ]);
    expect(result.storyboard.scenes.map((scene) => scene.id)).toEqual([
      "scene-1",
      "scene-2",
    ]);
    expect(
      result.storyboard.scenes.reduce(
        (sum, scene) => sum + scene.estimatedDurationSec,
        0,
      ),
    ).toBe(12);
    expect(result.editorialApproval).toBe(false);
    const replay = fixture([]);
    const again = await generateMicroSection(replay.provider, input, {
      resume: result.checkpoint,
      onCheckpoint,
    });
    expect(replay.calls).toHaveLength(0);
    expect(again.storyboard).toEqual(result.storyboard);
  });

  it("repairs only the rejected narration and never repeats the plan", async () => {
    const run = fixture([
      ...plan,
      { narration: "Too short." },
      first,
      title,
      second,
      diagram,
    ]);
    const result = await generateMicroSection(run.provider, input, {
      onCheckpoint: async () => {},
    });
    expect(run.calls).toHaveLength(7);
    expect(JSON.parse(run.requests[3]!).repair).toContain(
      "Expand only this scene",
    );
    expect(result.checkpoint.scenes[0]?.narration.attempts).toBe(2);
  });

  it("does not issue the next request after checkpoint persistence fails", async () => {
    const run = fixture([...plan, first]);
    const persist = vi.fn(async () => {
      throw new Error("Disk unavailable");
    });
    await expect(
      generateMicroSection(run.provider, input, { onCheckpoint: persist }),
    ).rejects.toThrow("Disk unavailable");
    expect(run.calls).toHaveLength(1);
  });

  it("rejects altered inputs, model digest and invalid saved narration before inference", async () => {
    const original = fixture([...plan, first, title, second, diagram]);
    const result = await generateMicroSection(original.provider, input, {
      onCheckpoint: async () => {},
    });
    const tampered = structuredClone(result.checkpoint);
    tampered.scenes[0]!.narration.data.narration = "Too short.";
    const run = fixture([]);
    const options = { onCheckpoint: async () => {} };
    await expect(
      generateMicroSection(
        run.provider,
        { ...input, runId: "other" },
        {
          ...options,
          resume: result.checkpoint,
        },
      ),
    ).rejects.toThrow("input changed");
    await expect(
      generateMicroSection(run.provider, input, {
        ...options,
        resume: tampered,
      }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    const duplicatePlan = structuredClone(result.checkpoint);
    duplicatePlan.plan[1] = structuredClone(duplicatePlan.plan[0]!);
    await expect(
      generateMicroSection(run.provider, input, {
        ...options,
        resume: duplicatePlan,
      }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    const incompletePlan = structuredClone(result.checkpoint);
    incompletePlan.plan.pop();
    await expect(
      generateMicroSection(run.provider, input, {
        ...options,
        resume: incompletePlan,
      }),
    ).rejects.toThrow("Invalid micro-checkpoint prefix");
    const changed = fixture([], "b".repeat(64));
    await expect(
      generateMicroSection(changed.provider, input, {
        ...options,
        resume: result.checkpoint,
      }),
    ).rejects.toThrow("digest changed");
    expect(run.calls).toHaveLength(0);
    expect(changed.calls).toHaveLength(0);
  });

  it("does not retry transport errors and stops on cancellation after a saved stage", async () => {
    const failed = fixture([new AiError("TIMEOUT", "Transport timeout")]);
    await expect(
      generateMicroSection(failed.provider, input, {
        onCheckpoint: async () => {},
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(failed.calls).toHaveLength(1);
    const controller = new AbortController();
    const run = fixture([plan[0]]);
    await expect(
      generateMicroSection(run.provider, input, {
        signal: controller.signal,
        onCheckpoint: async () => controller.abort(),
      }),
    ).rejects.toThrow();
    expect(run.calls).toHaveLength(1);
  });
});
