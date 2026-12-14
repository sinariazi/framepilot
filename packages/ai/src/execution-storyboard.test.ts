import { describe, expect, it, vi } from "vitest";
import {
  CreativeBriefSchema,
  ScriptSchema,
  executionSceneIssue,
  executionExampleReady,
  executionStoryboardIssue,
} from "@framepilot/schemas";
import {
  OllamaProvider,
  generateStoryboard,
  generateScript,
  generateDraft,
} from "./index.ts";
import {
  standardRoutePairs,
  ModelStandardArtworkSlotPropsSchema,
  compileStandardRouteSlots,
} from "./model-diagram-schema.ts";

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
const script = ScriptSchema.parse({
  schemaVersion: 1,
  title: "Cache-aside",
  language: "en",
  segments: [
    {
      id: "intro",
      heading: "Context",
      narration:
        "Repeated database reads can increase the load on a profile service.",
    },
    {
      id: "example",
      heading: "Example",
      narration:
        "In a separate example, a browser requests a profile. The cache misses, the service reads the database, stores the returned record in the cache and replies.",
    },
    {
      id: "ending",
      heading: "Tradeoff",
      narration:
        "A cache can reduce repeated reads, but updates require an invalidation strategy.",
    },
  ],
});
function diagram(id: string, prefix: string, complete: boolean, client = true) {
  const key = (part: string) => prefix + part;
  const pairs = [
    ...(client ? [["browser", "service"]] : []),
    ["service", "cache"],
    ["service", "db"],
    ...(complete
      ? [
          ...(client ? [["service", "browser"]] : []),
          ["cache", "service"],
          ["db", "service"],
        ]
      : []),
  ];
  return {
    id,
    type: "diagram" as const,
    props: {
      objectVersion: 1 as const,
      title: "Profile read",
      layout: "horizontal" as const,
      animation: "flow" as const,
      nodes: [
        ...(client
          ? [{ id: key("browser"), kind: "browser" as const, label: "Browser" }]
          : []),
        {
          id: key("service"),
          kind: "server" as const,
          label: "Profile Service",
        },
        { id: key("cache"), kind: "server" as const, label: "Cache" },
        { id: key("db"), kind: "database" as const, label: "Database" },
      ],
      groups: [],
      edges: pairs.map(([from, to]) => ({ from: key(from!), to: key(to!) })),
    },
  };
}
const related = {
  scenes: [
    diagram("intro", "old-", false),
    diagram("example", "old-", false),
    diagram("ending", "old-", false, false),
  ],
};
const selectedExample = {
  example: {
    sceneId: "example",
    title: "Profile read",
    roles: [
      { kind: "browser", label: "Browser" },
      { kind: "server", label: "Profile Service" },
      { kind: "server", label: "Cache" },
      { kind: "database", label: "Database" },
    ],
    routes: {
      oneToTwo: true,
      oneToThree: false,
      oneToFour: false,
      twoToOne: true,
      twoToThree: true,
      twoToFour: true,
      threeToOne: false,
      threeToTwo: true,
      threeToFour: false,
      fourToOne: false,
      fourToTwo: true,
      fourToThree: false,
    },
  },
};
function slotBoard(input: typeof related) {
  return {
    scenes: input.scenes.map(({ id, type, props: { edges, ...props } }) => ({
      id,
      type,
      props: {
        ...props,
        routes: Object.fromEntries(
          standardRoutePairs.map(([key, from, to]) => [
            key,
            edges.some(
              (edge) =>
                edge.from === props.nodes[from]?.id &&
                edge.to === props.nodes[to]?.id,
            ),
          ]),
        ),
      },
    })),
  };
}
function setup(...outputs: unknown[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const output of outputs)
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(output) },
        }),
      ),
    );
  return {
    fetchMock,
    provider: new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: "gemma4:12b",
      fetchImpl: fetchMock,
    }),
  };
}
const options = {
  automaticPrivateProduction: true,
  executionPlanning: true,
  requireExecutionExample: true,
};
describe("execution-ready storyboard preflight", () => {
  it("reports observed related-world and absent-client exclusions", async () => {
    const { provider } = setup(related);
    const board = (await generateStoryboard(provider, brief, script)).data;
    expect(executionSceneIssue(board.scenes, 1)).toBe("ADJACENT_CONTINUITY");
    expect(executionSceneIssue(board.scenes, 2)).toBe("MISSING_CLIENT");
    expect(executionStoryboardIssue(board.scenes)).toContain(
      "Execution example required",
    );
  });
  it("repairs only the model-selected example before narration and preserves its neighbors", async () => {
    const { provider, fetchMock } = setup(slotBoard(related), selectedExample);
    const result = await generateStoryboard(provider, brief, script, options);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).messages[1]
        .content,
    ).toContain("directed edges for narrated requests AND replies");
    expect(
      JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).messages[1]
        .content,
    ).toContain("Execution example required");
    const firstRequest = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(firstRequest.messages[0].content).toContain(
      "use props.routes, NOT props.edges",
    );
    expect(firstRequest.options.num_predict).toBe(3072);
    expect(result.data.scenes[0]?.props).toEqual(related.scenes[0]!.props);
    expect(result.data.scenes[2]?.props).toEqual(related.scenes[2]!.props);
    expect(result.attempts).toBe(2);
    expect(result.data.scenes.map((s) => s.narration)).toEqual(
      script.segments.map((s) => s.narration),
    );
    expect(executionExampleReady(result.data.scenes, 1)).toBe(true);
    expect(executionStoryboardIssue(result.data.scenes)).toBeUndefined();
  });
  it("stops an explicit model decline without regenerating the base board", async () => {
    const { provider, fetchMock } = setup(slotBoard(related), {
      example: null,
    });
    await expect(
      generateStoryboard(provider, brief, script, options),
    ).rejects.toMatchObject({ stage: "storyboard", code: "INVALID_REQUEST" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("repairs an invalid unused actor route without resubmitting the base storyboard", async () => {
    const invalid = structuredClone(selectedExample);
    invalid.example.roles.pop();
    const { provider, fetchMock } = setup(
      slotBoard(related),
      invalid,
      selectedExample,
    );
    const result = await generateStoryboard(provider, brief, script, options);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(
      JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body)).messages[1]
        .content,
    ).toContain("unused actor slot");
    expect(executionExampleReady(result.data.scenes, 1)).toBe(true);
    expect(result.attempts).toBe(3);
  });
  it("stops after the bounded repair budget; no whole-board replay", async () => {
    const invalid = structuredClone(selectedExample);
    invalid.example.routes.fourToTwo = false;
    const { provider, fetchMock } = setup(slotBoard(related), invalid, invalid);
    await expect(
      generateStoryboard(provider, brief, script, options),
    ).rejects.toMatchObject({
      stage: "storyboard",
      code: "SCHEMA_INVALID",
      message: expect.stringContaining(
        "Scene 2: INCOMPLETE_ROUTES_OR_UNSUPPORTED_TOPOLOGY",
      ),
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const feedback = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))
      .messages[1].content;
    expect(feedback).toContain(
      "actor kinds in slot order: browser, server, server, database",
    );
    expect(feedback).toContain("selected directed slots:");
  });
  it("retains a valid base with an eligible example without extra inference", async () => {
    const { provider, fetchMock } = setup(
      slotBoard({
        scenes: [
          related.scenes[0]!,
          diagram("example", "example-", true),
          related.scenes[2]!,
        ],
      }),
    );
    const result = await generateStoryboard(provider, brief, script, options);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(executionExampleReady(result.data.scenes, 1)).toBe(true);
  });
  it("rejects a structurally isolated outbound-only diagram at the preflight", async () => {
    const { provider } = setup({
      scenes: [
        related.scenes[0]!,
        diagram("example", "example-", false),
        related.scenes[2]!,
      ],
    });
    const board = (await generateStoryboard(provider, brief, script)).data;
    expect(executionSceneIssue(board.scenes, 1)).toBeUndefined();
    expect(executionExampleReady(board.scenes, 1)).toBe(false);
  });
});

describe("constrained technical base graph authoring", () => {
  it("compiles each model-selected route exactly once, including distinct return directions", () => {
    const props = ModelStandardArtworkSlotPropsSchema.parse(
      slotBoard({ scenes: [diagram("example", "example-", true)] }).scenes[0]!
        .props,
    );
    const edges = compileStandardRouteSlots(props.nodes, props.routes);
    expect(edges).toHaveLength(6);
    expect(new Set(edges.map((edge) => edge.from + ":" + edge.to)).size).toBe(
      6,
    );
    expect(edges).toContainEqual({ from: "example-db", to: "example-service" });
    expect(edges).not.toContainEqual({
      from: "example-db",
      to: "example-cache",
    });
  });
  it("rejects a selected route to an absent fourth actor at the provider contract", () => {
    const props = slotBoard({
      scenes: [diagram("ending", "old-", false, false)],
    }).scenes[0]!.props;
    expect(
      ModelStandardArtworkSlotPropsSchema.safeParse({
        ...props,
        routes: { ...props.routes, oneToFour: true },
      }).success,
    ).toBe(false);
  });
  it("rejects duplicate node identities rather than silently dropping routes", () => {
    const props = ModelStandardArtworkSlotPropsSchema.parse(
      slotBoard(related).scenes[0]!.props,
    );
    const nodes = [...props.nodes];
    nodes[1] = { ...nodes[1]!, id: nodes[0]!.id };
    expect(() => compileStandardRouteSlots(nodes, props.routes)).toThrow(
      "Duplicate architecture node identity",
    );
  });
  it("repairs one invalid scene using the same slot contract and preserves valid neighbors", async () => {
    const invalid = slotBoard(related);
    // A shared ID changing its kind violates the existing continuity
    // contract even though its individual route slots are all valid.
    invalid.scenes[1]!.props.nodes = [...invalid.scenes[1]!.props.nodes];
    invalid.scenes[1]!.props.nodes[0] = {
      id: "old-browser",
      kind: "server",
      label: "Backend Service",
    };
    const fixed = slotBoard({ scenes: [diagram("example", "example-", true)] });
    const { provider, fetchMock } = setup(invalid, fixed);
    const result = await generateStoryboard(provider, brief, script, options);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).messages[0]
        .content,
    ).toContain("use props.routes, NOT props.edges");
    expect(executionExampleReady(result.data.scenes, 1)).toBe(true);
    expect(result.data.scenes[0]?.props).toEqual(related.scenes[0]!.props);
    expect(result.data.scenes[2]?.props).toEqual(related.scenes[2]!.props);
  });
});

describe("bounded Detailed queue authoring", () => {
  const queueBrief = CreativeBriefSchema.parse({
    ...brief,
    topic:
      "How an asynchronous API accepts an email notification job before its worker finishes",
  });
  const queueOptions = {
    executionPlanning: true,
    requireExecutionExample: true,
    model: "gemma4:12b",
  };
  const queuePhases = {
    request: "A client submits an email request to the API.",
    enqueue: "The API enqueues the job in the message queue.",
    acknowledge: "The API returns 202 Accepted.",
    receive: "The worker receives the job from the queue.",
    process: "The worker processes the job.",
  };
  const queueScript = ScriptSchema.parse({
    schemaVersion: 1,
    title: "Asynchronous jobs",
    language: "en",
    segments: [
      {
        id: "intro",
        heading: "Context",
        narration:
          "An asynchronous API separates accepting a request from processing a background job.",
      },
      {
        id: "queue-worked-example",
        heading: "Example",
        narration: Object.values(queuePhases).join(" "),
        queueExample: { version: 1, ...queuePhases },
      },
      {
        id: "end",
        heading: "Scaling",
        narration:
          "The client does not wait for the worker to finish. Workers can be scaled independently when job volume increases.",
      },
    ],
  });
  const queueWire = {
    ...queueScript,
    segments: queueScript.segments.filter(
      (s) => s.id !== "queue-worked-example",
    ),
    queueExample: {
      ...queuePhases,
      heading: "Example",
      position: 1,
    },
  };
  const views = {
    exampleTitle: "Accept before completion",
    scenes: {
      scene_1: { title: "Background jobs", view: "queue-worker" },
      scene_2: { title: "Independent scaling", view: "client-queue-worker" },
    },
  };
  it("uses the existing draft path with a connected conceptual remainder and one canonical queue example", async () => {
    const { provider, fetchMock } = setup(queueWire, views);
    const draft = await generateDraft(provider, queueBrief, queueOptions);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(draft.promptVersion).toContain("/exec-v6");
    expect(draft.script.segments[1]?.id).toBe("queue-worked-example");
    const scriptBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(scriptBody.messages[1].content).toContain(
      "Create exactly 2 ordinary segments and one separate queueExample object",
    );
    expect(
      scriptBody.format.properties.queueExample.properties,
    ).not.toHaveProperty("sceneId");
    expect(draft.storyboard.scenes.map((s) => s.narration)).toEqual(
      queueScript.segments.map((s) => s.narration),
    );
    const scenes = draft.storyboard.scenes;
    expect(scenes[0]).toMatchObject({ visualIntent: "conceptual-v1" });
    expect(scenes[2]).toMatchObject({ visualIntent: "conceptual-v1" });
    expect(executionExampleReady(scenes, 1)).toBe(true);
    expect(scenes[1]).toMatchObject({
      queueExample: { version: 1, ...queuePhases },
      props: {
        nodes: [
          { label: "Client", kind: "computer" },
          { label: "API", kind: "api" },
          { label: "Message Queue", kind: "queue" },
          { label: "Worker", kind: "server" },
        ],
        edges: [
          { from: "queue-example-client", to: "queue-example-service" },
          { from: "queue-example-service", to: "queue-example-client" },
          { from: "queue-example-service", to: "queue-example-queue" },
          { from: "queue-example-queue", to: "queue-example-worker" },
        ],
      },
    });
    const body = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(
      body.format.properties.scenes.properties.scene_2.properties.view.enum,
    ).toEqual(["client-queue-worker"]);
    expect(JSON.stringify(body.format)).not.toContain('"routes"');
  });
  it("uses actionable repair feedback for the observed missing API, fragment and ordinary polling", async () => {
    const bad = {
      ...queueWire,
      segments: [
        queueWire.segments[0]!,
        {
          ...queueWire.segments[1]!,
          narration: "The worker independently pulls tasks from the queue.",
        },
      ],
      queueExample: {
        ...queueWire.queueExample,
        request: "Client sends a submitted request.",
        receive: "Worker receiving job from queue.",
      },
    };
    const { provider, fetchMock } = setup(bad, queueWire);
    const rejections = vi.fn();
    const result = await generateScript(provider, queueBrief, {
      ...queueOptions,
      onAttemptRejected: rejections,
    });
    expect(result.data).toEqual(queueScript);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const repair = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))
      .messages[1].content;
    expect(repair).toContain("include the receiving API");
    expect(repair).toContain(
      "use a complete sentence saying the worker receives",
    );
    expect(repair).toContain("explicit polling or pull routes");
    expect(rejections.mock.calls[0]?.[0]).toMatchObject({
      stage: "script",
      code: "SCHEMA_INVALID",
    });
  });
  it("allocates a noncolliding worked-example ID without changing ordinary IDs or prose", async () => {
    const wire = {
      ...queueWire,
      segments: [
        { ...queueWire.segments[0]!, id: "queue-worked-example" },
        queueWire.segments[1]!,
      ],
    };
    const { provider, fetchMock } = setup(wire, wire);
    const result = await generateScript(provider, queueBrief, queueOptions);
    expect(result.data.segments.map((segment) => segment.id)).toEqual([
      "queue-worked-example",
      "queue-worked-example-2",
      "end",
    ]);
    expect(result.data.segments.map((segment) => segment.narration)).toEqual(
      queueScript.segments.map((segment) => segment.narration),
    );
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2);
  });
  it("rejects the observed missing database actor before new storyboard inference", async () => {
    const invalid = structuredClone(queueScript);
    delete invalid.segments[1]!.queueExample;
    invalid.segments[1]!.narration =
      "A user submits a 'Send Email' request. The API validates the input, generates a unique job ID, and pushes the payload to a queue. The API immediately returns a 202 Accepted status. Meanwhile, a worker pulls the job, processes the email, and updates the database.";
    const { provider, fetchMock } = setup();
    await expect(
      generateStoryboard(provider, queueBrief, invalid, queueOptions),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchMock).not.toHaveBeenCalled();
    const { provider: scriptProvider, fetchMock: scriptFetch } = setup(
      {
        ...queueWire,
        queueExample: {
          ...queueWire.queueExample,
          process: "The worker updates the database.",
        },
      },
      queueWire,
    );
    const result = await generateScript(
      scriptProvider,
      queueBrief,
      queueOptions,
    );
    expect(scriptFetch).toHaveBeenCalledTimes(2);
    expect(result.data).toEqual(queueScript);
    const { provider: boardProvider } = setup(views);
    const resultBoard = await generateStoryboard(
      boardProvider,
      queueBrief,
      queueScript,
      queueOptions,
    );
    const changed = structuredClone(resultBoard.data.scenes);
    changed[1]!.narration = invalid.segments[1]!.narration;
    expect(executionExampleReady(changed, 1)).toBe(false);
  });
});
