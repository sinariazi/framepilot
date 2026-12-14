import { describe, expect, it, vi } from "vitest";
import {
  CreativeBriefSchema,
  ScriptSchema,
  SceneSchema,
  cacheExampleNarration,
  cacheExampleIssue,
  cacheExampleDiagram,
  cacheExamplePlan,
  compileExecutionLayout,
  CacheWorkedExampleSchema,
  APPROVED_LOCAL_MODEL,
} from "@framepilot/schemas";
import {
  generateDraft,
  generateScript,
  generateStoryboard,
  resolveDraftAuthoringOptions,
  OllamaProvider,
  mechanismNarrationBudget,
  reviseMechanismNarration,
} from "./index.ts";
import { semanticSource } from "../../schemas/src/channel-semantic-plan.fixture.ts";

const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "Cache-aside repeated database reads",
  audience: "Adults",
  tone: "educational",
  language: "en",
  targetDurationSec: 30,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "midnight",
  visualSources: ["technical-artwork"],
});
const example = CacheWorkedExampleSchema.parse({
  version: 1,
  title: "Cache-aside reads",
  recordLabel: "product",
  serviceRole: "Product Service",
  request: "A browser requests a product.",
  lookupMiss: "The service checks the cache and finds a miss.",
  databaseResult: "The database returns the product record.",
  fill: "The service stores it in the cache.",
  response: "The browser receives the response.",
  repeatRequest: "A second request asks for the same product.",
  hitResponse: "A cache hit returns the record without another database read.",
});
const options = {
  mechanismFirstCache: true,
  executionPlanning: true,
  requireExecutionExample: true,
  automaticPrivateProduction: true,
  model: APPROVED_LOCAL_MODEL,
};
function setup(...outputs: unknown[]) {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const output of outputs)
    fetchImpl.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: APPROVED_LOCAL_MODEL,
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(output) },
        }),
      ),
    );
  return {
    provider: new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: APPROVED_LOCAL_MODEL,
      fetchImpl,
    }),
    fetchImpl,
  };
}
function wire() {
  const { version, ...fields } = example;
  void version;
  return {
    schemaVersion: 1,
    title: "Cache-aside",
    language: "en",
    segments: [
      {
        id: "intro",
        heading: "Context",
        narration:
          "Repeated database reads create unnecessary load on the primary store.",
      },
      {
        id: "ending",
        heading: "Tradeoff",
        narration:
          "The service must manage freshness when the underlying data changes.",
      },
    ],
    cacheExample: {
      sceneId: "example",
      heading: "Worked example",
      position: 1,
      ...fields,
    },
  };
}
function source() {
  const { version, title, recordLabel, serviceRole, ...phrases } = example;
  void version;
  void title;
  void recordLabel;
  void serviceRole;
  const captions = Object.values(phrases).map((text, index) => ({
    id: "cue-" + (index + 1),
    startMs: index * 3000,
    endMs: (index + 1) * 3000,
    text,
  }));
  return {
    ...semanticSource,
    sceneId: "example",
    audioDurationMs: 21000,
    durationInFrames: 630,
    captions,
  };
}
describe("standard Fast authored mechanism routing", () => {
  const standard = {
    automaticPrivateProduction: true,
    executionPlanning: true,
    requireExecutionExample: true,
    model: APPROVED_LOCAL_MODEL,
  };
  it("uses the existing authored script and conceptual graph compiler without an experimental flag", async () => {
    const { provider, fetchImpl } = setup(wire(), {
      scenes: {
        scene_1: { title: "Database load", view: "database" },
        scene_2: { title: "Data freshness", view: "cache-database" },
      },
    });
    const onScriptAccepted = vi.fn();
    const draft = await generateDraft(provider, brief, {
      ...standard,
      onScriptAccepted,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(onScriptAccepted).toHaveBeenCalledTimes(1);
    expect(draft.promptVersion).toContain("/exec-v4");
    expect(draft.script.segments[1]).toMatchObject({ cacheExample: example });
    expect(draft.storyboard.scenes[1]).toMatchObject({
      cacheExample: example,
      props: cacheExampleDiagram("example", example, false),
    });
    expect(draft.storyboard.scenes[0]).toMatchObject({
      visualIntent: "conceptual-v1",
    });
    expect(draft.storyboard.scenes[2]).toMatchObject({
      visualIntent: "conceptual-v1",
    });
    expect(JSON.stringify(standard)).not.toContain("mechanismFirst");
    const request = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body));
    expect(JSON.stringify(request.format)).not.toContain('"routes"');
  });
  it("preserves the qualification boundary, explicit overrides and unrelated topics", () => {
    expect(resolveDraftAuthoringOptions(brief, standard)).toMatchObject({
      mechanismFirstCache: true,
      mechanismFirstAutoPacing: true,
    });
    for (const disabled of [
      { ...standard, automaticPrivateProduction: false },
      { ...standard, executionPlanning: false },
      { ...standard, requireExecutionExample: false },
      { ...standard, model: undefined },
      { ...standard, mechanismFirstCache: false },
      { ...standard, mechanismFirstCache: true },
      { ...standard, mechanismFirstRepair: {} },
    ])
      expect(resolveDraftAuthoringOptions(brief, disabled)).toBe(disabled);
    for (const unrelated of [
      { ...brief, topic: "Asynchronous email notification queues" },
      { ...brief, language: "de" },
      { ...brief, targetDurationSec: 120 },
    ])
      expect(resolveDraftAuthoringOptions(unrelated, standard)).toBe(standard);
  });
});

describe("mechanism-first cache authoring", () => {
  it("uses one bounded ordinary narration revision for a fresh domain-valid over-budget script", async () => {
    const raw = wire();
    raw.segments[0]!.narration =
      "Repeated database reads create unnecessary load on the primary store. "
        .repeat(5)
        .trim();
    const revised = {
      narrations: [
        {
          id: "intro",
          narration:
            "Repeated database requests increase load on the primary store.",
        },
        {
          id: "ending",
          narration:
            "Cache freshness requires a strategy when underlying records change.",
        },
      ],
    };
    const { provider, fetchImpl } = setup(raw, revised);
    const result = await generateScript(provider, brief, {
      ...options,
      mechanismFirstAutoPacing: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.attempts).toBe(2);
    expect(result.metrics.attempts).toBe(2);
    const repairRequest = JSON.parse(
      String(fetchImpl.mock.calls[1]?.[1]?.body),
    );
    expect(repairRequest.options.num_predict).toBe(2048);
    expect(repairRequest.options.num_ctx).toBe(8192);
    expect(repairRequest.think).toBe(false);
    expect(result.data.segments[1]).toMatchObject({
      cacheExample: example,
      narration: cacheExampleNarration(example),
    });
    expect(result.data.segments[0]!.narration).toBe(
      revised.narrations[0]!.narration,
    );
  });
  it.each([
    "Let's observe how this mechanism handles a specific record request.",
    "Observe how this flow handles a specific product request.",
  ])(
    "repairs a late introduction using the existing single ordinary revision: %s",
    async (narration) => {
      const raw = wire();
      raw.segments[1]!.narration = narration;
      const revised = {
        narrations: wire().segments.map(({ id, narration }) => ({
          id,
          narration,
        })),
      };
      const { provider, fetchImpl } = setup(raw, revised);
      const result = await generateScript(provider, brief, {
        ...options,
        mechanismFirstAutoPacing: true,
      });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(result.data.segments[1]).toMatchObject({
        cacheExample: example,
        narration: cacheExampleNarration(example),
      });
      expect(result.data.segments[2]!.narration).toBe(
        revised.narrations[1]!.narration,
      );
      const body = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body));
      expect(body.messages[1].content).toContain("after it has occurred");
    },
  );
  it("fails closed when the single ordinary revision retains the late introduction", async () => {
    const raw = wire();
    raw.segments[1]!.narration =
      "Observe how this flow handles a specific product request.";
    const revised = {
      narrations: raw.segments.map(({ id, narration }) => ({ id, narration })),
    };
    const { provider, fetchImpl } = setup(raw, revised);
    await expect(
      generateScript(provider, brief, {
        ...options,
        mechanismFirstAutoPacing: true,
      }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID", attempts: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("reports a length-terminated pacing repair without retrying or accepting partial JSON", async () => {
    const raw = wire();
    raw.segments[0]!.narration =
      "Repeated database reads create unnecessary load on the primary store. "
        .repeat(5)
        .trim();
    const { provider, fetchImpl } = setup(raw);
    fetchImpl.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: APPROVED_LOCAL_MODEL,
          done: true,
          done_reason: "length",
          eval_count: 2048,
          prompt_eval_count: 634,
          message: { role: "assistant", content: '{"narrations":' },
        }),
      ),
    );
    const rejected = vi.fn();
    await expect(
      generateScript(provider, brief, {
        ...options,
        mechanismFirstAutoPacing: true,
        onAttemptRejected: rejected,
      }),
    ).rejects.toMatchObject({ code: "GENERATION_FAILED", attempts: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(rejected).toHaveBeenLastCalledWith({
      stage: "script",
      attempt: 2,
      code: "GENERATION_FAILED",
      detail: expect.stringContaining(
        "output tokens: 2048, prompt tokens: 634",
      ),
    });
  });
  it("allows a retrospective conclusion about the worked example", async () => {
    const raw = wire();
    raw.segments[1]!.narration =
      "The example showed how cached reads avoid repeated database lookups.";
    const { provider, fetchImpl } = setup(raw);
    const result = await generateScript(provider, brief, {
      ...options,
      mechanismFirstAutoPacing: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.data.segments[2]!.narration).toBe(raw.segments[1]!.narration);
  });
  it("authors one example from named prose slots and preserves all other segments", async () => {
    const data = wire();
    const { provider, fetchImpl } = setup(data);
    const result = await generateScript(provider, brief, options);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.data.segments[1]!.cacheExample).toEqual(example);
    expect(result.data.segments[1]!.narration).toBe(
      cacheExampleNarration(example),
    );
    expect(result.data.segments[0]).toEqual(data.segments[0]);
    expect(result.data.segments[2]).toEqual(data.segments[1]);
    expect(ScriptSchema.safeParse(result.data).success).toBe(true);
  });
  it("rejects duplicate scene identity without another inference", async () => {
    const data = wire();
    data.cacheExample.sceneId = data.segments[0]!.id;
    const { provider, fetchImpl } = setup(data);
    await expect(generateScript(provider, brief, options)).rejects.toThrow(
      /cacheExample.sceneId/,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("preserves domain error location for a rejected named phase", async () => {
    const data = wire();
    data.cacheExample.hitResponse = "A cache hit returns the record.";
    const { provider, fetchImpl } = setup(data);
    await expect(generateScript(provider, brief, options)).rejects.toThrow(
      /segments.1.cacheExample/,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("accepts a technical record identifier and a later same-record request", () => {
    const candidate = {
      ...example,
      recordLabel: "User_101",
      request: "A browser requests User_101.",
      repeatRequest: "A later request for User_101 arrives.",
    };
    expect(cacheExampleIssue(candidate)).toBeUndefined();
  });
  it("rejects the observed service-led request and fragment independently", () => {
    const candidate = {
      ...example,
      recordLabel: "User_101",
      request: "The service requests record User_101.",
      repeatRequest: "A later request for User_101 arrives.",
      hitResponse: "Cache hit, successful response and no database read.",
    };
    expect(cacheExampleIssue(candidate)).toContain("Phase request");
    expect(
      cacheExampleIssue({
        ...candidate,
        request: "A browser requests User_101.",
      }),
    ).toContain("Phase hitResponse");
  });
  it("passes the exact rejected candidate to one AI revision and accepts only validated replacement", async () => {
    const rejected = wire();
    rejected.cacheExample.request = "The service requests a product.";
    rejected.cacheExample.repeatRequest =
      "A later request for the product arrives.";
    rejected.cacheExample.hitResponse =
      "Cache hit, successful response and no database read.";
    const replacement = wire();
    const before = structuredClone(rejected);
    const { provider, fetchImpl } = setup(replacement);
    const result = await generateScript(provider, brief, {
      ...options,
      mechanismFirstRepair: rejected,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(
      JSON.parse(request.messages.at(-1).content.split("\n").at(-1)),
    ).toEqual(rejected);
    expect(request.messages.at(-1).content).toContain("Phase request");
    expect(result.data.segments[1]!.cacheExample).toEqual(example);
    expect(rejected).toEqual(before);
  });
  it("rejects a repair that changes the retained identity without a second inference", async () => {
    const rejected = wire(),
      changed = wire();
    rejected.cacheExample.request = "The service requests a product.";
    changed.cacheExample.sceneId = "different-example";
    const { provider, fetchImpl } = setup(changed);
    await expect(
      generateScript(provider, brief, {
        ...options,
        mechanismFirstRepair: rejected,
      }),
    ).rejects.toThrow(/cacheExample/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("rejects unsupported instant response claims during authoring", async () => {
    const candidate = wire();
    candidate.segments[0]!.narration =
      "Every cached request is served instantly.";
    const { provider } = setup(candidate);
    await expect(generateScript(provider, brief, options)).rejects.toThrow(
      /segments.0.narration/,
    );
  });
  it("compiles canonical storyboard graph from authored metadata, not visual placeholder", async () => {
    const script = await generateScript(setup(wire()).provider, brief, options);
    const { provider, fetchImpl } = setup({
      scenes: {
        scene_1: { title: "Database load", view: "database" },
        scene_2: { title: "Data freshness", view: "cache-database" },
      },
    });
    const board = (
      await generateStoryboard(provider, brief, script.data, options)
    ).data;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const scene = board.scenes[1]!;
    expect(scene.type).toBe("diagram");
    if (scene.type !== "diagram") throw Error();
    expect(scene.cacheExample).toEqual(example);
    expect(scene.props).toMatchObject(cacheExampleDiagram(scene.id, example));
    expect(board.scenes[0]!.narration).toBe(script.data.segments[0]!.narration);
    expect(board.scenes[0]).toMatchObject({ visualIntent: "conceptual-v1" });
    expect(board.scenes[2]).toMatchObject({ visualIntent: "conceptual-v1" });
    expect(scene.visualIntent).toBeUndefined();
    const intro = board.scenes[0]!;
    if (intro.type !== "diagram" || !("objectVersion" in intro.props))
      throw Error("Expected conceptual diagram");
    expect(intro.props.nodes.map((node) => node.id)).toEqual([
      "conceptual-service",
      "conceptual-database",
    ]);
    expect(intro.props.edges).toEqual([
      { from: "conceptual-service", to: "conceptual-database" },
      { from: "conceptual-database", to: "conceptual-service" },
    ]);
    const ending = board.scenes[2]!;
    if (ending.type !== "diagram" || !("objectVersion" in ending.props))
      throw Error("Expected conceptual diagram");
    expect(ending.props.nodes.map((node) => node.id)).toEqual([
      "conceptual-service",
      "conceptual-cache",
      "conceptual-database",
    ]);
    expect(ending.props.edges).toHaveLength(4);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(JSON.stringify(body.format)).not.toContain('"edges"');
    expect(JSON.stringify(body.format)).not.toContain('"routes"');
  });
  it("rejects an actor subset omitting an explicitly narrated database and repairs only the bounded projection selection", async () => {
    const script = await generateScript(setup(wire()).provider, brief, options);
    const good = {
      scenes: {
        scene_1: { title: "Database load", view: "database" },
        scene_2: { title: "Data freshness", view: "cache-database" },
      },
    };
    const bad = structuredClone(good);
    bad.scenes.scene_1.view = "client";
    const { provider, fetchImpl } = setup(bad, good);
    const result = await generateStoryboard(
      provider,
      brief,
      script.data,
      options,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.data.scenes[1]).toMatchObject({ cacheExample: example });
    expect(
      JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body)).messages[1]
        .content,
    ).toContain("database");
  });
  it("requires the narrated caching layer in the observed catalog opening", async () => {
    const raw = wire();
    raw.segments[0]!.narration =
      "Large product catalogs face heavy read traffic. To maintain performance, systems often separate the primary database from a high-speed caching layer.";
    const script = await generateScript(setup(raw).provider, brief, options);
    const good = {
      scenes: {
        scene_1: { title: "Scaling Product Data", view: "cache-database" },
        scene_2: { title: "Data freshness", view: "cache-database" },
      },
    };
    const bad = structuredClone(good);
    bad.scenes.scene_1.view = "database";
    const { provider, fetchImpl } = setup(bad, good);
    const result = await generateStoryboard(
      provider,
      brief,
      script.data,
      options,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(
      body.format.properties.scenes.properties.scene_1.properties.view.enum,
    ).not.toContain("database");
    const opening = result.data.scenes[0]!;
    if (opening.type !== "diagram" || !("objectVersion" in opening.props))
      throw Error("Expected conceptual diagram");
    expect(opening.props.nodes.map((node) => node.id)).toEqual([
      "conceptual-service",
      "conceptual-cache",
      "conceptual-database",
    ]);
    expect(opening.props.edges).toHaveLength(4);
    expect(opening.narration).toBe(raw.segments[0]!.narration);
    expect(result.data.scenes[1]).toMatchObject({ cacheExample: example });
  });
  it("authors explicit illustrative lenses with spoken anchors without changing the execution example", async () => {
    const raw = wire();
    raw.segments[0]!.narration =
      "Slow database reads create significant latency for the service.";
    raw.segments[1]!.narration =
      "The cache may hold stale data when the database changes.";
    const script = await generateScript(setup(raw).provider, brief, options);
    const selection = {
      scenes: {
        scene_1: { title: "Read latency", view: "database__database-latency" },
        scene_2: {
          title: "Record freshness",
          view: "cache-database__cache-freshness",
        },
      },
    };
    const { provider, fetchImpl } = setup(selection);
    const result = await generateStoryboard(
      provider,
      brief,
      script.data,
      options,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.data.scenes[0]).toMatchObject({
      conceptualDetail: { kind: "database-latency", anchor: "Slow database" },
    });
    expect(result.data.scenes[2]).toMatchObject({
      conceptualDetail: { kind: "cache-freshness", anchor: "hold stale" },
    });
    expect(result.data.scenes[1]).toMatchObject({ cacheExample: example });
    expect(result.data.scenes[1]).not.toHaveProperty("conceptualDetail");
    const wrong = structuredClone(selection);
    wrong.scenes.scene_1.view = "database__cache-freshness";
    const rejected = setup(wrong, wrong);
    await expect(
      generateStoryboard(rejected.provider, brief, script.data, options),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(rejected.fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("exposes no latency lens when the narrated scene has no eligible anchor", async () => {
    const script = await generateScript(setup(wire()).provider, brief, options);
    const good = {
      scenes: {
        scene_1: { title: "Database load", view: "database" },
        scene_2: { title: "Trade-offs", view: "cache-database" },
      },
    };
    const invalid = structuredClone(good);
    invalid.scenes.scene_1.view = "database__database-latency";
    const { provider, fetchImpl } = setup(invalid, good);
    const result = await generateStoryboard(
      provider,
      brief,
      script.data,
      options,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.data.scenes[0]).not.toHaveProperty("conceptualDetail");
    const format = JSON.parse(
      String(fetchImpl.mock.calls[0]?.[1]?.body),
    ).format;
    const fields = format.properties.scenes.properties;
    expect(fields.scene_1.properties.view.enum).not.toContain(
      "database__database-latency",
    );
    expect(fields.scene_1.properties.view.enum).not.toContain("client");
    expect(fields.scene_1.additionalProperties).toBe(false);
    expect(format.properties.scenes.additionalProperties).toBe(false);
  });
  it("rejects unknown actor sets and explicit graph fields rather than adapting them", async () => {
    const script = await generateScript(setup(wire()).provider, brief, options);
    const bad = {
      scenes: {
        scene_1: { title: "Database load", view: "database", edges: [] },
        scene_2: { title: "Data freshness", view: "cache-database" },
      },
    };
    const { provider, fetchImpl } = setup(bad, bad);
    await expect(
      generateStoryboard(provider, brief, script.data, options),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("rejects stale authored script and diagram mutations", () => {
    const scene = {
      id: "example",
      type: "diagram",
      estimatedDurationSec: 21,
      narration: cacheExampleNarration(example),
      cacheExample: example,
      props: cacheExampleDiagram("example", example),
    };
    expect(SceneSchema.safeParse(scene).success).toBe(true);
    expect(
      SceneSchema.safeParse({ ...scene, narration: "Changed." }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...scene,
        props: { ...scene.props, edges: scene.props.edges.slice(1) },
      }).success,
    ).toBe(false);
  });
  it("aligns exact measured phrases and compiles miss then hit without model action choices", () => {
    const measured = source(),
      plan = cacheExamplePlan("example", example, measured.captions);
    const compiled = compileExecutionLayout(
      measured,
      plan,
      brief.format,
      "burned-in",
    ).compiled;
    expect(plan.events.map((e) => e.action)).toEqual([
      "send",
      "accept",
      "cache-lookup",
      "cache-miss",
      "call",
      "database-result",
      "cache-fill",
      "reply",
      "send",
      "accept",
      "cache-lookup",
      "cache-hit",
      "reply",
    ]);
    expect(compiled.at(629).counts.completed).toBe(2);
    expect(compiled.at(629).dataStore?.cachedKeys).toEqual(["product"]);
  });
  it("aligns named phases when captions merge or split sentence boundaries", () => {
    const measured = source();
    const tokens = cacheExampleNarration(example).split(" ");
    const ends = [8, 18, 29, 39, tokens.length];
    let start = 0;
    measured.captions = ends.map((end, index) => {
      const text = tokens.slice(start, end).join(" ");
      start = end;
      return {
        id: "cue-" + (index + 1),
        startMs: index * 4200,
        endMs: (index + 1) * 4200,
        text,
      };
    });
    const plan = cacheExamplePlan("example", example, measured.captions);
    expect(
      compileExecutionLayout(
        measured,
        plan,
        brief.format,
        "burned-in",
      ).compiled.at(629).counts.completed,
    ).toBe(2);
    expect(new Set(plan.events.map((e) => e.captionId)).size).toBeGreaterThan(
      1,
    );
  });
  it("fails closed on uncorrected or incomplete measured source", () => {
    const measured = source();
    measured.captions[1]!.text = "The service checks the cash.";
    expect(() =>
      cacheExamplePlan("example", example, measured.captions),
    ).toThrow(/exactly match/);
  });
});

describe("independent mechanism narration pacing", () => {
  function rejectedScript() {
    const raw = wire();
    return ScriptSchema.parse({
      schemaVersion: 1,
      title: raw.title,
      language: raw.language,
      segments: [
        {
          ...raw.segments[0]!,
          narration: raw.segments[0]!.narration.repeat(8),
        },
        {
          id: "example",
          heading: "Worked example",
          narration: cacheExampleNarration(example),
          cacheExample: example,
        },
        raw.segments[1]!,
      ],
    });
  }
  const short = {
    narrations: [
      {
        id: "intro",
        narration:
          "Repeated database requests increase load on the primary store.",
      },
      {
        id: "ending",
        narration:
          "Cache freshness requires a strategy when underlying records change.",
      },
    ],
  };
  it("allocates separate integer ordinary budgets after reserving the frozen example", () => {
    const script = rejectedScript();
    const budget = mechanismNarrationBudget(script, brief);
    expect(budget.fixedSceneId).toBe("example");
    expect(budget.ordinaryTarget + budget.fixedWords).toBe(budget.totalTarget);
    expect(
      budget.ordinary.reduce((sum, item) => sum + item.targetWords, 0),
    ).toBe(budget.ordinaryTarget);
    expect(budget.ordinary.map((item) => item.id)).toEqual(["intro", "ending"]);
  });
  it("revises only ordinary prose once and preserves the exact authored example", async () => {
    const script = rejectedScript(),
      before = structuredClone(script);
    const { provider, fetchImpl } = setup(short);
    const result = await reviseMechanismNarration(provider, brief, script);
    expect(result.data.segments[1]).toEqual(before.segments[1]);
    expect(result.data.segments[0]!.narration).toBe(
      short.narrations[0]!.narration,
    );
    expect(result.words).toBeGreaterThanOrEqual(result.budget.totalLower);
    expect(result.words).toBeLessThanOrEqual(result.budget.totalUpper);
    expect(script).toEqual(before);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.messages[1].content).toContain(
      "The frozen example already contains",
    );
    expect(body.format.properties).toHaveProperty("narrations");
    expect(body.format.properties).not.toHaveProperty("cacheExample");
  });
  it("rejects a replacement of the frozen identity and over-budget prose without retries", async () => {
    for (const response of [
      {
        narrations: [
          { ...short.narrations[0]!, id: "example" },
          short.narrations[1]!,
        ],
      },
      {
        narrations: [
          {
            ...short.narrations[0]!,
            narration: short.narrations[0]!.narration.repeat(20),
          },
          short.narrations[1]!,
        ],
      },
    ]) {
      const { provider, fetchImpl } = setup(response);
      await expect(
        reviseMechanismNarration(provider, brief, rejectedScript()),
      ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });
  it("does not ask for a revision when the script is already within budget", async () => {
    const source = rejectedScript();
    source.segments[0]!.narration = short.narrations[0]!.narration;
    source.segments[2]!.narration = short.narrations[1]!.narration;
    const { provider, fetchImpl } = setup();
    await expect(
      reviseMechanismNarration(provider, brief, source),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("conceptual scene domain", () => {
  const base = {
    id: "concept",
    type: "diagram",
    visualIntent: "conceptual-v1",
    estimatedDurationSec: 5,
    narration: "The cache reduces load on the database.",
    props: { ...cacheExampleDiagram("concept", example), animation: "reveal" },
  };
  it("keeps historical operational scenes readable and rejects disconnected explanatory graphs", () => {
    expect(SceneSchema.safeParse(base).success).toBe(true);
    const disconnected = {
      ...base,
      props: {
        ...base.props,
        edges: base.props.edges.filter(
          (edge) => !edge.from.endsWith("-db") && !edge.to.endsWith("-db"),
        ),
      },
    };
    expect(SceneSchema.safeParse(disconnected).success).toBe(false);
    const { visualIntent, ...legacy } = disconnected;
    void visualIntent;
    expect(SceneSchema.safeParse(legacy).success).toBe(true);
    expect(
      SceneSchema.safeParse({
        ...base,
        props: { ...base.props, animation: "flow" },
      }).success,
    ).toBe(false);
  });
  it("does not allow the authored mechanism to be misclassified as conceptual", () => {
    expect(
      SceneSchema.safeParse({
        ...base,
        cacheExample: example,
        narration: cacheExampleNarration(example),
      }).success,
    ).toBe(false);
  });
});
