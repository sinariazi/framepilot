import { describe, expect, it, vi } from "vitest";
import {
  CreativeBriefSchema,
  ScriptSchema,
  StoryboardSchema,
  productionVisualBrief,
  productionVisualIssue,
} from "@framepilot/schemas";
import {
  OllamaProvider,
  GatewayProvider,
  GPT_OSS_DIRECTOR_MODEL,
  generateDraft,
  generateScript,
  generateStoryboard,
  generateTechnicalVisuals,
  generatePropertiesDraft,
  selectTechnicalTypes,
  allocateDurations,
  segmentCount,
} from "./index.ts";

import {
  automaticShortNarrationBudget,
  VisualPlanSchema,
} from "./generation.ts";
import { ModelStandardArtworkDiagramPropsSchema } from "./model-diagram-schema.ts";

const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "Small daily habits",
  audience: "Adults",
  tone: "educational",
  language: "en",
  targetDurationSec: 30,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
});
const script = ScriptSchema.parse({
  schemaVersion: 1,
  title: "Small Habits",
  language: "en",
  segments: [
    {
      id: "intro",
      heading: "Start small",
      narration:
        "Small actions are easy to repeat, and repetition helps a new habit become a familiar part of your day.",
    },
    {
      id: "example",
      heading: "Try reading",
      narration:
        "Read a few pages each evening instead of waiting for a free afternoon to finish an entire book.",
    },
    {
      id: "ending",
      heading: "Keep going",
      narration:
        "Choose an achievable action, connect it to a routine, and let consistent practice gradually build your confidence.",
    },
  ],
});
const plan = {
  scenes: [
    {
      id: "intro",
      type: "typography",
      props: { headline: "Start small", animation: "fade-up" },
    },
    {
      id: "example",
      type: "stick-figure",
      props: {
        character: "person",
        pose: "sitting",
        emotion: "neutral",
        animation: "idle",
      },
    },
    {
      id: "ending",
      type: "diagram",
      props: {
        title: "Build a habit",
        layout: "horizontal",
        nodes: [
          { id: "a", label: "Action" },
          { id: "b", label: "Routine" },
        ],
        edges: [{ from: "a", to: "b" }],
        animation: "flow",
      },
    },
  ],
};
const semanticScene = {
  id: "ending",
  type: "diagram",
  props: {
    objectVersion: 1,
    title: "Architecture",
    layout: "horizontal",
    animation: "flow",
    nodes: [
      { id: "client", label: "Browser", kind: "browser" },
      { id: "api", label: "API", kind: "api", groupId: "cloud" },
      { id: "db", label: "Database", kind: "database", groupId: "data" },
    ],
    groups: [
      { id: "cloud", label: "Cloud" },
      { id: "data", label: "Data services", parentId: "cloud" },
    ],
    edges: [
      { from: "client", to: "api" },
      { from: "api", to: "db" },
    ],
  },
};
const semanticPlan = { scenes: [...plan.scenes.slice(0, 2), semanticScene] };

const reply = (data: unknown) =>
  new Response(
    JSON.stringify({
      model: "gemma4:12b",
      done: true,
      done_reason: "stop",
      message: { role: "assistant", content: JSON.stringify(data) },
    }),
  );
function setup(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();
  responses.forEach((response) => fetchMock.mockResolvedValueOnce(response));
  return {
    provider: new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: "gemma4:12b",
      fetchImpl: fetchMock,
    }),
    fetchMock,
  };
}
const bodyAt = (mock: ReturnType<typeof setup>["fetchMock"], index: number) =>
  JSON.parse(String(mock.mock.calls[index]?.[1]?.body));

describe("creative generation", () => {
  it("accepts both legacy and versioned semantic diagram plans", () => {
    expect(VisualPlanSchema.safeParse(plan).success).toBe(true);
    expect(VisualPlanSchema.safeParse(semanticPlan).success).toBe(true);
  });

  it("preserves semantic objects, nested groups and original narration", async () => {
    const { provider, fetchMock } = setup(reply(semanticPlan));
    const result = await generateStoryboard(provider, brief, script);
    expect(result.attempts).toBe(1);
    expect(result.data.scenes[2]).toMatchObject({
      ...semanticPlan.scenes[2],
      narration: script.segments[2]!.narration,
    });
    expect(result.data.scenes[0]?.props).toEqual(plan.scenes[0]?.props);
    expect(bodyAt(fetchMock, 0).messages[0].content).toContain(
      "Prefer semantic objects",
    );
    expect(JSON.stringify(bodyAt(fetchMock, 0).format)).toContain(
      "objectVersion",
    );
  });

  it.each([{}, " ", "two\nlines", "x".repeat(41)])(
    "rejects invalid semantic label %j despite the simpler provider schema",
    async (label) => {
      const invalid = {
        scenes: [
          ...plan.scenes.slice(0, 2),
          {
            ...semanticScene,
            props: {
              ...semanticScene.props,
              nodes: [
                { ...semanticScene.props.nodes[0], label },
                ...semanticScene.props.nodes.slice(1),
              ],
            },
          },
        ],
      };
      const { provider, fetchMock } = setup(reply(invalid), reply(invalid));
      await expect(
        generateStoryboard(provider, brief, script),
      ).rejects.toMatchObject({
        stage: "storyboard",
        code: "SCHEMA_INVALID",
        attempts: 2,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it("repairs dangling semantic group membership once", async () => {
    const invalidScene = {
      ...semanticScene,
      props: {
        ...semanticScene.props,
        nodes: [
          {
            id: "client",
            label: "Browser",
            kind: "browser",
            groupId: "missing",
          },
          ...semanticScene.props.nodes.slice(1),
        ],
      },
    };
    const broken = { scenes: [...plan.scenes.slice(0, 2), invalidScene] };
    const { provider, fetchMock } = setup(reply(broken), reply(semanticPlan));
    const result = await generateStoryboard(provider, brief, script);
    expect(result.attempts).toBe(2);
    expect(result.data.scenes[2]?.props).toEqual(semanticScene.props);
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
      "group membership and hierarchy",
    );
  });

  it.each([
    { id: "pool", label: "Backend Pool", parentId: "server-a" },
    { id: "pool", label: "Backend Pool" },
  ])(
    "rejects invalid group hierarchy %j and requests explicit repair",
    async (group) => {
      const invalid = {
        scenes: [
          ...plan.scenes.slice(0, 2),
          {
            ...semanticScene,
            props: {
              ...semanticScene.props,
              nodes: [
                { id: "balancer", label: "Load balancer", kind: "api" },
                { id: "server-a", label: "Server A", kind: "server" },
                { id: "server-b", label: "Server B", kind: "server" },
              ],
              groups: [group],
              edges: [
                { from: "balancer", to: "server-a" },
                { from: "balancer", to: "server-b" },
              ],
            },
          },
        ],
      };
      const { provider, fetchMock } = setup(
        reply(invalid),
        reply(semanticPlan),
      );
      const onAttemptRejected = vi.fn();
      const result = await generateStoryboard(provider, brief, script, {
        shortDraftVisuals: true,
        onAttemptRejected,
      });
      expect(result.attempts).toBe(2);
      expect(result.data.scenes[2]?.props).toEqual(semanticScene.props);
      expect(onAttemptRejected).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "SCHEMA_INVALID",
          stage: "storyboard",
        }),
      );
      expect(bodyAt(fetchMock, 0).messages[0].content).toContain(
        "A group parentId may reference only another group id, never a node id",
      );
      expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
        "assign every group at least one descendant node through groupId",
      );
      expect(bodyAt(fetchMock, 1).format).toEqual(bodyAt(fetchMock, 0).format);

      const repeated = setup(reply(invalid), reply(invalid));
      await expect(
        generateStoryboard(repeated.provider, brief, script, {
          shortDraftVisuals: true,
        }),
      ).rejects.toMatchObject({
        stage: "storyboard",
        code: "SCHEMA_INVALID",
        attempts: 2,
      });
      expect(repeated.fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it("rejects model-supplied SVG after the bounded repair", async () => {
    const invalid = {
      scenes: [
        ...plan.scenes.slice(0, 2),
        {
          ...semanticScene,
          props: {
            ...semanticScene.props,
            nodes: [
              { ...semanticScene.props.nodes[0], svg: "<svg/>" },
              ...semanticScene.props.nodes.slice(1),
            ],
          },
        },
      ],
    };
    const { provider, fetchMock } = setup(reply(invalid), reply(invalid));
    await expect(
      generateStoryboard(provider, brief, script),
    ).rejects.toMatchObject({ stage: "storyboard", attempts: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("repairs an overlong script using the tighter budget without truncation", async () => {
    const long = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: s.narration + " " + s.narration,
      })),
    };
    const { provider, fetchMock } = setup(reply(long), reply(script));
    const result = await generateScript(provider, brief);
    expect(result.attempts).toBe(2);
    expect(result.data).toEqual(script);
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain("48–67");
  });
  it("retains a valid overlong draft after bounded repair", async () => {
    const long = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: s.narration + " " + s.narration,
      })),
    };
    const { provider, fetchMock } = setup(reply(long), reply(long));
    expect(await generateScript(provider, brief)).toMatchObject({
      data: long,
      attempts: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("retains the closest valid candidate when both miss the preferred budget", async () => {
    const short = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: "Start small.",
      })),
    };
    const closer = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: "Start small and practice a little every day.",
      })),
    };
    const { provider } = setup(reply(short), reply(closer), reply(plan));
    const draft = await generateDraft(provider, brief);
    expect(draft.script).toEqual(closer);
    expect(draft.generation.script.attempts).toBe(2);
    expect(draft.storyboard.scenes.map((s) => s.narration)).toEqual(
      closer.segments.map((s) => s.narration),
    );
  });
  it("retains the valid first candidate if the repair is structurally invalid", async () => {
    const short = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: "Start small.",
      })),
    };
    const { provider } = setup(
      reply(short),
      reply({ ...script, language: "de" }),
    );
    expect(await generateScript(provider, brief)).toMatchObject({
      data: short,
      attempts: 2,
    });
  });
  it("does not hide transport failure during quality repair", async () => {
    const short = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: "Start small.",
      })),
    };
    const { provider } = setup(
      reply(short),
      new Response("error", { status: 503 }),
    );
    await expect(generateScript(provider, brief)).rejects.toMatchObject({
      code: "HTTP_ERROR",
      attempts: 2,
    });
  });
  it("creates an editorial draft with validated narration and visuals", async () => {
    const { provider, fetchMock } = setup(reply(script), reply(plan));
    const onStage = vi.fn();
    const draft = await generateDraft(provider, brief, { onStage });
    expect(draft.status).toBe("review");
    expect(draft.promptVersion).toBe("short-draft-1.13.2");
    expect(StoryboardSchema.safeParse(draft.storyboard).success).toBe(true);
    expect(draft.storyboard.scenes.map((scene) => scene.narration)).toEqual(
      script.segments.map((segment) => segment.narration),
    );
    expect(draft.storyboard.scenes.map((scene) => scene.id)).toEqual(
      script.segments.map((segment) => segment.id),
    );
    expect(draft.storyboard.format).toEqual(brief.format);
    expect(draft.storyboard.themeId).toBe(brief.themeId);
    expect(
      draft.storyboard.scenes.reduce(
        (sum, scene) => sum + scene.estimatedDurationSec,
        0,
      ),
    ).toBeCloseTo(30);
    expect(onStage.mock.calls).toEqual([["script"], ["storyboard"]]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodyAt(fetchMock, 0).keep_alive).toBe(0);
    expect(bodyAt(fetchMock, 1).format).toBeDefined();
  });
  it("uses versioned prompts containing the brief and script", async () => {
    const { provider, fetchMock } = setup(reply(script), reply(plan));
    await generateDraft(provider, brief);
    expect(bodyAt(fetchMock, 0).messages[1].content).toContain(brief.topic);
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
      script.segments[1]!.narration,
    );
    expect(bodyAt(fetchMock, 0).messages[1].content).toContain(
      "Prompt version: 1.13.1",
    );
  });
  it("repairs an invalid script once with semantic feedback", async () => {
    const { provider, fetchMock } = setup(
      reply({ ...script, language: "de" }),
      reply(script),
    );
    expect((await generateScript(provider, brief)).attempts).toBe(2);
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
      "Script language must match",
    );
  });
  it("rejects structurally invalid empty narration after two attempts", async () => {
    const invalid = {
      ...script,
      segments: script.segments.map((segment) => ({
        ...segment,
        narration: " ",
      })),
    };
    const { provider, fetchMock } = setup(reply(invalid), reply(invalid));
    await expect(generateScript(provider, brief)).rejects.toMatchObject({
      stage: "script",
      attempts: 2,
      code: "SCHEMA_INVALID",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("repairs reordered scene IDs without regenerating narration", async () => {
    const { provider, fetchMock } = setup(
      reply(script),
      reply({ scenes: [...plan.scenes].reverse() }),
      reply(plan),
    );
    const draft = await generateDraft(provider, brief);
    expect(draft.generation.script.attempts).toBe(1);
    expect(draft.generation.storyboard.attempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("tries one meaningful visual repair for an all-text process plan", async () => {
    const process = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: s.narration + " This is a process.",
      })),
    };
    const allText = {
      scenes: process.segments.map((s) => ({
        id: s.id,
        type: "typography",
        props: { headline: s.heading, animation: "fade-up" },
      })),
    };
    const { provider, fetchMock } = setup(reply(allText), reply(plan));
    const result = await generateStoryboard(provider, brief, process);
    expect(result.attempts).toBe(2);
    expect(result.data.scenes[2]?.type).toBe("diagram");
    expect(result.data.scenes.map((s) => s.narration)).toEqual(
      process.segments.map((s) => s.narration),
    );
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
      "only typography",
    );
  });
  it("retains an honest text fallback after an invalid diversity repair", async () => {
    const process = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: s.narration + " This is a process.",
      })),
    };
    const allText = {
      scenes: process.segments.map((s) => ({
        id: s.id,
        type: "typography",
        props: { headline: s.heading, animation: "fade-up" },
      })),
    };
    const { provider, fetchMock } = setup(
      reply(allText),
      reply({ scenes: [] }),
    );
    const result = await generateStoryboard(provider, brief, process);
    expect(result.attempts).toBe(2);
    expect(result.data.scenes.every((s) => s.type === "typography")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("does not force diversity for abstract narration", async () => {
    const abstract = {
      ...script,
      segments: script.segments.map((s) => ({
        ...s,
        narration: "Kindness matters.",
      })),
    };
    const allText = {
      scenes: abstract.segments.map((s) => ({
        id: s.id,
        type: "typography",
        props: { headline: s.heading, animation: "fade-up" },
      })),
    };
    const { provider, fetchMock } = setup(reply(allText));
    expect((await generateStoryboard(provider, brief, abstract)).attempts).toBe(
      1,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("labels model-generated chart values illustrative even when the model claims creator provenance", async () => {
    const chart = {
      id: "example",
      type: "bar-chart",
      props: {
        title: "Example",
        xLabel: "Day",
        yLabel: "Value",
        values: [1, 2],
        animation: "grow-bars",
        provenance: "creator-provided",
      },
    };
    const { provider } = setup(
      reply({ scenes: [plan.scenes[0], chart, plan.scenes[2]] }),
    );
    const result = await generateStoryboard(provider, brief, script);
    expect(result.data.scenes[1]).toMatchObject({
      props: { provenance: "illustrative", values: [1, 2] },
    });
  });
  it("preserves a supported action and narration in generated scenes", async () => {
    const reading = {
      id: "example",
      type: "stick-figure",
      props: {
        character: "person",
        pose: "sitting",
        emotion: "neutral",
        animation: "idle",
        action: "reading",
      },
    };
    const { provider } = setup(
      reply({ scenes: [plan.scenes[0], reading, plan.scenes[2]] }),
    );
    expect(
      (await generateStoryboard(provider, brief, script)).data.scenes[1],
    ).toMatchObject({
      props: { action: "reading" },
      narration: script.segments[1]!.narration,
    });
  });
  it.each(["waving", "presenting", "walking-cycle", "celebrating"])(
    "preserves the %s action and original narration",
    async (action) => {
      const gesture = {
        id: "example",
        type: "stick-figure",
        props: {
          character: "guide",
          pose: action === "walking-cycle" ? "walking" : "standing",
          emotion: "happy",
          animation: "idle",
          action,
        },
      };
      const { provider } = setup(
        reply({ scenes: [plan.scenes[0], gesture, plan.scenes[2]] }),
      );
      expect(
        (await generateStoryboard(provider, brief, script)).data.scenes[1],
      ).toMatchObject({
        props: { action },
        narration: script.segments[1]!.narration,
      });
    },
  );
  it("preserves a typed presentation board and original narration", async () => {
    const presentation = {
      title: "Small steps",
      points: ["Start small", "Repeat"],
    };
    const presenter = {
      id: "example",
      type: "stick-figure",
      props: {
        character: "guide",
        pose: "standing",
        emotion: "neutral",
        animation: "idle",
        action: "presenting",
        presentation,
      },
    };
    const { provider } = setup(
      reply({ scenes: [plan.scenes[0], presenter, plan.scenes[2]] }),
    );
    expect(
      (await generateStoryboard(provider, brief, script)).data.scenes[1],
    ).toMatchObject({
      props: { action: "presenting", presentation },
      narration: script.segments[1]!.narration,
    });
  });
  it("accepts a qualitative comparison without altering narration", async () => {
    const props = {
      title: "Two structures",
      left: { label: "Hub", detail: "One coordinating node", symbol: "hub" },
      right: { label: "Peers", detail: "Connected nodes", symbol: "network" },
      animation: "reveal",
    };
    const { provider } = setup(
      reply({
        scenes: [
          plan.scenes[0],
          { id: "example", type: "comparison", props },
          plan.scenes[2],
        ],
      }),
    );
    expect(
      (await generateStoryboard(provider, brief, script)).data.scenes[1],
    ).toMatchObject({
      type: "comparison",
      props,
      narration: script.segments[1]!.narration,
    });
  });
  it("preserves whiteboard steps and original narration", async () => {
    const props = {
      title: "Learn and act",
      steps: [
        { label: "Observe", symbol: "observe" },
        { label: "Try an idea", symbol: "idea" },
      ],
      animation: "draw",
    };
    const { provider } = setup(
      reply({
        scenes: [
          plan.scenes[0],
          { id: "example", type: "whiteboard", props },
          plan.scenes[2],
        ],
      }),
    );
    expect(
      (await generateStoryboard(provider, brief, script)).data.scenes[1],
    ).toMatchObject({
      type: "whiteboard",
      props,
      narration: script.segments[1]!.narration,
    });
  });
  it("accepts an unattributed takeaway without changing narration", async () => {
    const props = {
      mode: "takeaway",
      text: "Small steps matter.",
      animation: "reveal",
    };
    const { provider } = setup(
      reply({
        scenes: [
          plan.scenes[0],
          { id: "example", type: "quote", props },
          plan.scenes[2],
        ],
      }),
    );
    expect(
      (await generateStoryboard(provider, brief, script)).data.scenes[1],
    ).toMatchObject({
      type: "quote",
      props,
      narration: script.segments[1]!.narration,
    });
  });
  it("rejects model-generated attributed quotations after bounded repair", async () => {
    const invalid = {
      scenes: [
        plan.scenes[0],
        {
          id: "example",
          type: "quote",
          props: {
            mode: "quotation",
            text: "Invented text",
            attribution: "Invented person",
            source: "Invented book",
            animation: "reveal",
          },
        },
        plan.scenes[2],
      ],
    };
    const { provider, fetchMock } = setup(reply(invalid), reply(invalid));
    await expect(
      generateStoryboard(provider, brief, script),
    ).rejects.toMatchObject({
      stage: "storyboard",
      attempts: 2,
      code: "SCHEMA_INVALID",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("rejects unsupported scene types after the repair limit", async () => {
    const invalid = {
      scenes: plan.scenes.map((scene) => ({ ...scene, type: "custom-jsx" })),
    };
    const { provider, fetchMock } = setup(reply(invalid), reply(invalid));
    await expect(
      generateStoryboard(provider, brief, script),
    ).rejects.toMatchObject({
      stage: "storyboard",
      attempts: 2,
      code: "SCHEMA_INVALID",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("rejects a semantic diagram error and repairs it", async () => {
    const broken = {
      scenes: plan.scenes.map((scene) =>
        scene.type === "diagram"
          ? {
              ...scene,
              props: { ...scene.props, edges: [{ from: "a", to: "missing" }] },
            }
          : scene,
      ),
    };
    const { provider, fetchMock } = setup(reply(broken), reply(plan));
    expect((await generateStoryboard(provider, brief, script)).attempts).toBe(
      2,
    );
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
      "invalid scene properties",
    );
  });
  it("rejects invalid brief and unsupported long generation before inference", async () => {
    const { provider, fetchMock } = setup();
    await expect(
      generateDraft(provider, { ...brief, topic: " " }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      generateDraft(provider, { ...brief, targetDurationSec: 121 }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not retry service errors", async () => {
    const { provider, fetchMock } = setup(
      new Response("error", { status: 503 }),
    );
    await expect(generateDraft(provider, brief)).rejects.toMatchObject({
      stage: "script",
      attempts: 1,
      code: "HTTP_ERROR",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("honors cancellation before starting inference", async () => {
    const { provider, fetchMock } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(
      generateDraft(provider, brief, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "ABORTED", attempts: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("allocates the target duration with a positive minimum per scene", () => {
    const durations = allocateDurations(script, brief);
    expect(durations.every((duration) => duration >= 1)).toBe(true);
    expect(durations.reduce((sum, duration) => sum + duration, 0)).toBeCloseTo(
      30,
    );
    expect(segmentCount(5)).toBe(2);
    expect(segmentCount(120)).toBe(8);
  });
  it("repairs an unsupported pose using exact enum guidance and optional final reasoning", async () => {
    const invalid = {
      scenes: plan.scenes.map((scene) =>
        scene.type === "stick-figure"
          ? { ...scene, props: { ...scene.props, pose: "reading" } }
          : scene,
      ),
    };
    const { provider, fetchMock } = setup(
      reply(invalid),
      reply(invalid),
      reply(plan),
    );
    const result = await generateStoryboard(provider, brief, script, {
      finalStoryboardReasoningRepair: true,
    });
    expect(result.attempts).toBe(3);
    expect(result.data.scenes[1]?.props).toEqual(plan.scenes[1]?.props);
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
      "standing, sitting, thinking, pointing, walking",
    );
    expect(bodyAt(fetchMock, 0).think).toBe(false);
    expect(bodyAt(fetchMock, 1).think).toBe(false);
    expect(bodyAt(fetchMock, 2).think).toBe(true);
    expect(bodyAt(fetchMock, 2).options).toMatchObject({
      num_predict: 8192,
      num_ctx: 12288,
    });
  });

  it("does not accept an invalid pose after final reasoning repair", async () => {
    const invalid = {
      scenes: plan.scenes.map((scene) =>
        scene.type === "stick-figure"
          ? { ...scene, props: { ...scene.props, pose: "reading" } }
          : scene,
      ),
    };
    const { provider, fetchMock } = setup(
      reply(invalid),
      reply(invalid),
      reply(invalid),
    );
    await expect(
      generateStoryboard(provider, brief, script, {
        finalStoryboardReasoningRepair: true,
      }),
    ).rejects.toMatchObject({
      stage: "storyboard",
      attempts: 3,
      code: "SCHEMA_INVALID",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("runs the bounded final storyboard repair within GPT-OSS output limits", async () => {
    const invalid = {
      scenes: plan.scenes.map((scene) =>
        scene.type === "stick-figure"
          ? { ...scene, props: { ...scene.props, pose: "reading" } }
          : scene,
      ),
    };
    const gatewayReply = (value: unknown) =>
      new Response(
        JSON.stringify({
          model: GPT_OSS_DIRECTOR_MODEL,
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: JSON.stringify(value) },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }),
      );
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(gatewayReply(invalid))
      .mockResolvedValueOnce(gatewayReply(invalid))
      .mockResolvedValueOnce(gatewayReply(plan));
    const recordUsage = vi.fn();
    const provider = new GatewayProvider({
      authorized: true,
      apiKey: "test-key-not-real",
      model: GPT_OSS_DIRECTOR_MODEL,
      rates: {
        inputNanoUsd: 350,
        outputNanoUsd: 750,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
      budgetNanoUsd: 100_000_000,
      fetchImpl,
      recordUsage,
    });
    const result = await generateStoryboard(provider, brief, script, {
      model: GPT_OSS_DIRECTOR_MODEL,
      finalStoryboardReasoningRepair: true,
    });
    expect(result.attempts).toBe(3);
    expect(result.data.scenes[1]?.props).toEqual(plan.scenes[1]?.props);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(bodyAt(fetchImpl, 2)).toMatchObject({
      model: GPT_OSS_DIRECTOR_MODEL,
      max_tokens: 8000,
      reasoning: { effort: "medium" },
    });
    expect(recordUsage).toHaveBeenNthCalledWith(
      5,
      expect.objectContaining({
        event: "reserved",
        request: 3,
        outputTokenAllowance: 8000,
      }),
    );
  });

  it("retains a detached accepted script before any failed visual generation", async () => {
    const { provider, fetchMock } = setup(
      reply(script),
      new Response("unavailable", { status: 503 }),
    );
    const accepted = vi.fn();
    accepted.mockImplementation((value: { data: typeof script }) => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(value.data).toEqual(script);
      value.data.segments[0]!.narration = "Changed copy";
    });
    await expect(
      generateDraft(provider, brief, { onScriptAccepted: accepted }),
    ).rejects.toMatchObject({
      stage: "storyboard",
      code: "HTTP_ERROR",
    });
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(bodyAt(fetchMock, 1).messages[1].content).not.toContain(
      "Changed copy",
    );
  });

  it("uses automatic types and properties-only calls for a new draft", async () => {
    expect(selectTechnicalTypes(script)).toEqual([
      "typography",
      "whiteboard",
      "typography",
    ]);
    const { provider, fetchMock } = setup(
      reply(script),
      reply(plan.scenes[0]!.props),
      reply({
        title: "Read a little",
        steps: [
          { label: "Choose a book", symbol: "observe" },
          { label: "Read a page", symbol: "action" },
        ],
        animation: "draw",
      }),
      reply({ headline: "Keep going", animation: "fade-up" }),
    );
    const scriptAccepted = vi.fn();
    const visualAccepted = vi.fn();
    const draft = await generatePropertiesDraft(provider, brief, {
      model: "gemma4:12b",
      onScriptAccepted: scriptAccepted,
      onTechnicalVisualAccepted: visualAccepted,
    });
    expect(draft.storyboard.scenes.map((scene) => scene.type)).toEqual([
      "typography",
      "whiteboard",
      "typography",
    ]);
    expect(draft.script).toEqual(script);
    expect(draft.generation.storyboard.attempts).toBe(3);
    expect(scriptAccepted).toHaveBeenCalledTimes(1);
    expect(visualAccepted).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("generates one technical visual at a time and preserves narration", async () => {
    const before = structuredClone(script);
    const { provider, fetchMock } = setup(
      reply(plan.scenes[0]!.props),
      reply(plan.scenes[1]!.props),
      reply({ headline: "Try reading", animation: "fade-up" }),
      reply(semanticScene.props),
    );
    const accepted = vi.fn();
    const result = await generateTechnicalVisuals(provider, brief, script, {
      model: "gemma4:12b",
      onVisualAccepted: accepted,
    });
    expect(result.stages.map((stage) => stage.attempts)).toEqual([1, 2, 1]);
    expect(result.storyboard.scenes.map((scene) => scene.narration)).toEqual(
      script.segments.map((segment) => segment.narration),
    );
    expect(
      result.storyboard.scenes.map((scene) => scene.estimatedDurationSec),
    ).toEqual(allocateDurations(script, brief));
    expect(accepted).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(bodyAt(fetchMock, 2).think).toBe(false);
    expect(script).toEqual(before);
  });

  it("does not regenerate earlier visuals after a later scene fails", async () => {
    const { provider, fetchMock } = setup(
      reply(plan.scenes[0]!.props),
      reply(plan.scenes[1]!.props),
      reply(plan.scenes[1]!.props),
    );
    const accepted = vi.fn();
    await expect(
      generateTechnicalVisuals(provider, brief, script, {
        onVisualAccepted: accepted,
      }),
    ).rejects.toMatchObject({
      stage: "storyboard",
      attempts: 2,
      code: "SCHEMA_INVALID",
    });
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("reuses a verified visual without another request and rejects a stale source", async () => {
    const retained = {
      data: StoryboardSchema.parse({
        schemaVersion: 1,
        title: script.title,
        format: brief.format,
        themeId: brief.themeId,
        scenes: [
          {
            ...plan.scenes[0],
            narration: script.segments[0]!.narration,
            estimatedDurationSec: allocateDurations(script, brief)[0],
          },
        ],
      }).scenes[0]!,
      model: "gemma4:12b",
      metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      attempts: 1,
    };
    const { provider, fetchMock } = setup(
      reply({ headline: "Try reading", animation: "fade-up" }),
      reply(semanticScene.props),
    );
    const options = { model: "gemma4:12b", retainedVisuals: [retained] };
    const result = await generateTechnicalVisuals(
      provider,
      brief,
      script,
      options,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.stages[0]).toEqual(retained);
    expect(result.storyboard.scenes[0]).toEqual(retained.data);
    await expect(
      generateTechnicalVisuals(provider, brief, script, {
        ...options,
        retainedVisuals: [
          { ...retained, data: { ...retained.data, narration: "Stale" } },
        ],
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("allows visual regeneration from an independently reviewed script", async () => {
    const edited = {
      ...script,
      segments: script.segments.map((segment, index) =>
        index === 0
          ? { ...segment, narration: segment.narration + " Start today." }
          : segment,
      ),
    };
    const { provider, fetchMock } = setup(reply(plan));
    const result = await generateStoryboard(provider, brief, edited);
    expect(result.data.scenes[0]?.narration).toBe(
      edited.segments[0]?.narration,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("documentary visual planning integration", () => {
  it("repairs incorrect orientation and unjustified flow within the existing call ceiling", async () => {
    const bad = { ...semanticScene.props, layout: "vertical" };
    const good = { ...semanticScene.props, animation: "reveal" };
    const { provider, fetchMock } = setup(
      reply(plan.scenes[0]!.props),
      reply({ headline: "Try reading", animation: "fade-up" }),
      reply(bad),
      reply(good),
    );
    const result = await generateTechnicalVisuals(provider, brief, script, {
      documentaryVisualPlanning: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(result.stages.map((stage) => stage.attempts)).toEqual([1, 1, 2]);
    expect(result.storyboard.scenes.at(-1)?.props).toMatchObject({
      layout: "horizontal",
      animation: "reveal",
    });
    expect(bodyAt(fetchMock, 3).messages[1].content).toContain(
      "horizontal layout",
    );
  });

  it("does not apply the new documentary policy to legacy generation", async () => {
    const vertical = { ...semanticScene.props, layout: "vertical" };
    const { provider, fetchMock } = setup(
      reply(plan.scenes[0]!.props),
      reply({ headline: "Try reading", animation: "fade-up" }),
      reply(vertical),
    );
    const result = await generateTechnicalVisuals(provider, brief, script);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.storyboard.scenes.at(-1)?.props).toMatchObject({
      layout: "vertical",
      animation: "flow",
    });
  });
});

describe("documentary property-only intent routing", () => {
  it.each([false, true])(
    "repairs invalid diagram references once (repair succeeds=%s)",
    async (repairSucceeds) => {
      const transfer = {
        objectVersion: 1,
        title: "HTTP request",
        layout: "horizontal",
        nodes: [
          { id: "client", label: "Browser", kind: "browser" },
          { id: "server", label: "Server", kind: "server" },
        ],
        groups: [],
        edges: [{ from: "client", to: "server" }],
        animation: "flow",
      };
      const broken = {
        ...transfer,
        edges: [{ from: "client", to: "private-missing-node" }],
      };
      const input = {
        ...script,
        segments: script.segments.map((segment, index) =>
          index === 0
            ? {
                ...segment,
                narration: "The browser sends a request to the server.",
              }
            : segment,
        ),
      };
      const { provider, fetchMock } = setup(
        reply(broken),
        reply(repairSucceeds ? transfer : broken),
        reply({ headline: "Try reading", animation: "fade-up" }),
        reply({ headline: "Keep going", animation: "fade-up" }),
      );
      const rejected = vi.fn();
      const run = generateTechnicalVisuals(provider, brief, input, {
        visualTypes: ["diagram", "typography", "typography"],
        documentaryVisualPlanning: true,
        onAttemptRejected: rejected,
      });
      if (repairSucceeds) {
        const result = await run;
        expect(result.storyboard.scenes[0]?.props).toEqual(transfer);
        expect(result.stages[0]?.attempts).toBe(2);
        expect(
          result.storyboard.scenes.map((scene) => scene.narration),
        ).toEqual(input.segments.map((segment) => segment.narration));
      } else {
        await expect(run).rejects.toMatchObject({
          code: "SCHEMA_INVALID",
          stage: "storyboard",
          attempts: 2,
        });
      }
      expect(fetchMock).toHaveBeenCalledTimes(repairSucceeds ? 4 : 2);
      const system = bodyAt(fetchMock, 0).messages[0].content;
      const repair = JSON.parse(
        bodyAt(fetchMock, 1).messages[1].content,
      ).repair;
      expect(system).toContain("Never refer to a group ID as an edge endpoint");
      expect(repair).toContain("props.edges.0 (custom)");
      expect(repair).toContain("minimum meaningful topology");
      expect(repair).not.toContain("private-missing-node");
      expect(rejected).toHaveBeenCalledTimes(repairSucceeds ? 1 : 2);
      expect(JSON.stringify(rejected.mock.calls)).not.toContain(
        "private-missing-node",
      );
    },
  );

  it("uses a mixed technical plan without additional model stages or narration changes", async () => {
    const mixed = ScriptSchema.parse({
      ...script,
      title: "HTTP requests",
      segments: [
        {
          id: "request",
          heading: "Request transfer",
          narration:
            "The browser sends an HTTP request to the server, carrying the information needed to identify the resource it wants.",
        },
        {
          id: "methods",
          heading: "Methods",
          narration:
            "Unlike a GET request that retrieves a resource, a POST request can submit data for processing by the server.",
        },
        {
          id: "review",
          heading: "Review the response",
          narration:
            "First inspect the status code, then check the headers and body when present, before deciding how the client should proceed.",
        },
      ],
    });
    const transfer = {
      objectVersion: 1,
      title: "HTTP request",
      layout: "horizontal",
      nodes: [
        { id: "client", label: "Browser", kind: "browser" },
        { id: "server", label: "Server", kind: "server" },
      ],
      groups: [],
      edges: [{ from: "client", to: "server" }],
      animation: "flow",
    };
    const { provider, fetchMock } = setup(
      reply(mixed),
      reply(transfer),
      reply({
        title: "GET and POST",
        left: {
          label: "GET",
          detail: "Retrieve a resource",
          symbol: "sequence",
        },
        right: { label: "POST", detail: "Submit data", symbol: "sequence" },
        animation: "reveal",
      }),
      reply({
        title: "Review response",
        steps: [
          { label: "Inspect status", symbol: "observe" },
          { label: "Check headers and body", symbol: "check" },
        ],
        animation: "draw",
      }),
    );
    const draft = await generatePropertiesDraft(provider, brief, {
      documentaryVisualPlanning: true,
    });
    expect(draft.script).toEqual(mixed);
    expect(draft.storyboard.scenes.map((scene) => scene.type)).toEqual([
      "diagram",
      "comparison",
      "whiteboard",
    ]);
    expect(draft.storyboard.scenes.map((scene) => scene.narration)).toEqual(
      mixed.segments.map((segment) => segment.narration),
    );
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(draft.generation.storyboard.attempts).toBe(3);
  });

  it("gives a static diagram the matching layout and reveal example without another request", async () => {
    const staticScript = {
      ...script,
      segments: script.segments.map((segment, i) => ({
        ...segment,
        ...(i === 2
          ? { narration: "A service consists of a gateway and a database." }
          : {}),
      })),
    };
    const { provider, fetchMock } = setup(
      reply(plan.scenes[0]!.props),
      reply({ headline: "Try reading", animation: "fade-up" }),
      reply({ ...semanticScene.props, animation: "reveal" }),
    );
    await generateTechnicalVisuals(provider, brief, staticScript, {
      documentaryVisualPlanning: true,
    });
    const system = bodyAt(fetchMock, 2).messages[0].content;
    expect(system).toContain('"layout":"horizontal"');
    expect(system).toContain('"animation":"reveal"');
    expect(system).toContain("No explicit affirmative transfer cue");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("automatic private production preflight", () => {
  const options = { automaticPrivateProduction: true };
  it("uses a provisional measured short narration budget, not the legacy 120 wpm budget", () => {
    expect(automaticShortNarrationBudget(60, 6)).toEqual({
      targetWords: 144,
      minWords: 134,
      maxWords: 154,
    });
  });
  it.each([128, 155])(
    "accepts the observed %i-word near miss without another inference request",
    async (total) => {
      const minuteBrief = CreativeBriefSchema.parse({
        ...brief,
        targetDurationSec: 60,
      });
      const candidate = {
        ...script,
        segments: Array.from({ length: 6 }, (_, index) => ({
          id: "segment-" + index,
          heading: "Step " + (index + 1),
          narration: Array.from(
            {
              length: Math.floor(total / 6) + (index < total % 6 ? 1 : 0),
            },
            () => "word",
          ).join(" "),
        })),
      };
      const { provider, fetchMock } = setup(reply(candidate));
      const onAttemptRejected = vi.fn();
      const result = await generateScript(provider, minuteBrief, {
        ...options,
        onAttemptRejected,
      });
      expect(result.data).toEqual(candidate);
      expect(result.attempts).toBe(1);
      expect(onAttemptRejected).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );
  it("repairs short narration before asking for visuals", async () => {
    const paced = {
      ...script,
      segments: script.segments.map((segment) => ({
        ...segment,
        narration: Array.from({ length: 24 }, () => "word").join(" "),
      })),
    };
    const { provider, fetchMock } = setup(
      reply(script),
      reply(paced),
      reply(plan),
    );
    const draft = await generateDraft(provider, brief, options);
    expect(draft.script).toEqual(paced);
    expect(draft.generation.script.attempts).toBe(2);
    expect(draft.promptVersion).toBe(
      "short-draft-1.13.2/automatic-short-pacing-v3",
    );
    expect(bodyAt(fetchMock, 0).messages[1].content).toContain("67–77");
    expect(bodyAt(fetchMock, 0).messages[1].content).toContain(
      "avoid promising error-free outcomes",
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("refuses a known out-of-budget automatic script after bounded repair", async () => {
    const { provider, fetchMock } = setup(
      reply(script),
      reply(script),
      reply(script),
    );
    await expect(generateDraft(provider, brief, options)).rejects.toMatchObject(
      {
        stage: "script",
        code: "SCHEMA_INVALID",
        attempts: 3,
      },
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("repairs unsupported artwork before approving a storyboard", async () => {
    const supported = {
      ...semanticScene,
      props: {
        ...semanticScene.props,
        nodes: [
          { id: "lb", label: "Load Balancer", kind: "api" },
          { id: "srv", label: "Server 1", kind: "server" },
        ],
        groups: [],
        edges: [{ from: "lb", to: "srv" }],
      },
    };
    const unsupported = {
      ...supported,
      props: {
        ...supported.props,
        nodes: [
          { id: "lb", label: "Unknown vendor load balancer", kind: "api" },
          supported.props.nodes[1]!,
        ],
      },
    };
    const { provider, fetchMock } = setup(
      reply({ scenes: [...plan.scenes.slice(0, 2), unsupported] }),
      reply({ scenes: [...plan.scenes.slice(0, 2), supported] }),
    );
    const result = await generateStoryboard(provider, brief, script, options);
    expect(result.attempts).toBe(2);
    expect(result.data.scenes[2]!.props).toEqual(supported.props);
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
      "Unsupported or ambiguous architecture artwork",
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("recommended human visual planner contract", () => {
  const human = productionVisualBrief(
    CreativeBriefSchema.parse({
      ...brief,
      topic: "Why procrastination increases anxiety",
    }),
  );
  const unsupported = {
    ...plan,
    scenes: [
      ...plan.scenes.slice(0, 2),
      {
        ...plan.scenes[2],
        props: {
          ...plan.scenes[2]!.props,
          objectVersion: 1,
          groups: [],
          nodes: [
            { id: "a", label: "Avoidance", kind: "generic" },
            { id: "b", label: "Anxiety", kind: "generic" },
          ],
        },
      },
    ],
  };
  it("offers plain conceptual diagrams, illustrated storytelling and characters without typed object artwork", async () => {
    const { provider, fetchMock } = setup(reply(plan));
    const result = await generateStoryboard(provider, human, script, {
      shortDraftVisuals: true,
    });
    expect(result.data.scenes[2]!.props).toEqual(plan.scenes[2]!.props);
    const request = bodyAt(fetchMock, 0);
    expect(JSON.stringify(request.format)).not.toContain("objectVersion");
    expect(JSON.stringify(request.format)).toContain("illustrated-composition");
    expect(JSON.stringify(request.format)).toContain("stick-figure");
    expect(request.messages[0].content).toContain("plain conceptual diagram");
    expect(request.messages[0].content).not.toContain(
      "Prefer semantic objects",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("retains accepted neighbors and uses the same restricted grammar for individual scene repair", async () => {
    const { provider, fetchMock } = setup(
      reply(unsupported),
      reply({ scenes: [plan.scenes[2]] }),
    );
    const rejected = vi.fn();
    const result = await generateStoryboard(provider, human, script, {
      automaticPrivateProduction: true,
      shortDraftVisuals: true,
      onAttemptRejected: rejected,
    });
    expect(
      result.data.scenes.map(({ id, narration }) => ({ id, narration })),
    ).toEqual(script.segments.map(({ id, narration }) => ({ id, narration })));
    expect(result.data.scenes.map(({ props }) => props)).toEqual(
      plan.scenes.map(({ props }) => props),
    );
    expect(rejected).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining("Unsupported object artwork"),
      }),
    );
    expect(JSON.stringify(bodyAt(fetchMock, 1).format)).not.toContain(
      "objectVersion",
    );
    expect(bodyAt(fetchMock, 1).messages.at(-1).content).toContain(
      "Repair only scene 3",
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("preserves explicitly selected nonrecommended semantic diagram planning", async () => {
    const custom = CreativeBriefSchema.parse({
      ...brief,
      visualSources: ["typography", "characters", "diagrams"],
    });
    const { provider, fetchMock } = setup(reply(semanticPlan));
    const result = await generateStoryboard(provider, custom, script, {
      shortDraftVisuals: true,
    });
    expect(result.data.scenes[2]!.props).toEqual(semanticScene.props);
    expect(JSON.stringify(bodyAt(fetchMock, 0).format)).toContain(
      "objectVersion",
    );
  });
});

describe("explicit visual source selection", () => {
  const technical = {
    ...semanticScene,
    props: {
      objectVersion: 1,
      title: "Architecture",
      layout: "horizontal",
      animation: "flow",
      groups: [],
      nodes: [
        { id: "lb", label: "Load Balancer", kind: "api" },
        { id: "server", label: "Server 1", kind: "server" },
      ],
      edges: [{ from: "lb", to: "server" }],
    },
  };
  const supported = { scenes: [plan.scenes[0], plan.scenes[1], technical] };
  it("rejects unselected visual families and repairs using only selected families", async () => {
    const custom = CreativeBriefSchema.parse({
      ...brief,
      visualSources: ["typography", "characters", "technical-artwork"],
    });
    const { provider, fetchMock } = setup(reply(plan), reply(supported));
    const result = await generateStoryboard(provider, custom, script);
    expect(result.attempts).toBe(2);
    expect(result.data.scenes[2]).toMatchObject(technical);
    expect(bodyAt(fetchMock, 0).messages[0].content).toContain(
      "Allowed visual sources: typography, characters, technical-artwork.",
    );
    expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
      "Visual source at scene 3 is diagrams.",
    );
  });
  it("holds an unresolved required architecture diagram instead of inventing standard artwork", async () => {
    const custom = CreativeBriefSchema.parse({
      ...brief,
      visualSources: ["typography", "characters", "technical-artwork"],
    });
    const unresolved = {
      scenes: [
        ...supported.scenes.slice(0, 2),
        {
          ...technical,
          props: {
            ...technical.props,
            nodes: [
              technical.props.nodes[0],
              { id: "server", label: "Unknown vendor widget", kind: "server" },
            ],
          },
        },
      ],
    };
    const { provider, fetchMock } = setup(reply(unresolved), reply(unresolved));
    await expect(
      generateStoryboard(provider, custom, script),
    ).rejects.toMatchObject({
      stage: "storyboard",
      code: "SCHEMA_INVALID",
      attempts: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("does not let a supported standard artwork diagram bypass a diagrams-only selection", async () => {
    const custom = CreativeBriefSchema.parse({
      ...brief,
      visualSources: ["typography", "characters", "diagrams"],
    });
    const { provider } = setup(reply(supported), reply(plan));
    const result = await generateStoryboard(provider, custom, script);
    expect(result.attempts).toBe(2);
    expect(result.data.scenes[2]?.props).toEqual(plan.scenes[2]?.props);
  });
  it.each([false, true])(
    "applies the same persisted choices in both local draft modes (automatic=%s)",
    async (automaticPrivateProduction) => {
      const custom = CreativeBriefSchema.parse({
        ...brief,
        visualSources: ["typography", "characters", "technical-artwork"],
      });
      // 72 words falls in the automatic short budget; the detailed path may repair its pacing.
      const paced = {
        ...script,
        segments: script.segments.map((segment) => ({
          ...segment,
          narration: Array.from({ length: 24 }, () => "word").join(" "),
        })),
      };
      const { provider, fetchMock } = automaticPrivateProduction
        ? setup(reply(paced), reply(supported))
        : setup(reply(script), reply(supported));
      const result = await generateDraft(provider, custom, {
        automaticPrivateProduction,
      });
      expect(result.brief.visualSources).toEqual(custom.visualSources);
      expect(result.promptVersion).toContain("/visual-sources-v1");
      expect(result.promptVersion.length).toBeLessThanOrEqual(80);
      expect(result.storyboard.scenes[2]).toMatchObject(technical);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );
  it("does not pass selection silently into the unsupported hosted properties route", async () => {
    const custom = CreativeBriefSchema.parse({
      ...brief,
      visualSources: ["characters"],
    });
    const { provider, fetchMock } = setup();
    await expect(
      generatePropertiesDraft(provider, custom),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("explicit reusable illustrated storytelling", () => {
  const visual = {
    type: "illustrated-composition",
    props: {
      version: 1,
      packVersion: 1,
      title: "Attention and time",
      layout: "character-story",
      objects: [
        {
          id: "person",
          kind: "person",
          label: "Person",
          appearance: {
            kind: "person",
            expression: "confused",
            pose: "thinking",
          },
        },
        {
          id: "time",
          kind: "clock",
          label: "Time",
          appearance: { kind: "clock", state: "running" },
        },
      ],
      relationships: [{ from: "person", to: "time" }],
    },
  };
  const illustratedPlan = {
    scenes: script.segments.map((segment) => ({ id: segment.id, ...visual })),
  };
  it.each([false, true])(
    "selects the same illustrated pack in both modes (automatic=%s)",
    async (automaticPrivateProduction) => {
      const custom = CreativeBriefSchema.parse({
        ...brief,
        visualSources: ["illustrated-storytelling"],
      });
      const paced = {
        ...script,
        segments: script.segments.map((segment) => ({
          ...segment,
          narration: Array.from({ length: 24 }, () => "word").join(" "),
        })),
      };
      const { provider, fetchMock } = automaticPrivateProduction
        ? setup(reply(paced), reply(illustratedPlan))
        : setup(reply(script), reply(illustratedPlan));
      const result = await generateDraft(provider, custom, {
        automaticPrivateProduction,
      });
      expect(result.storyboard.scenes.map((scene) => scene.type)).toEqual(
        Array(3).fill("illustrated-composition"),
      );
      expect(result.storyboard.scenes[0]?.props).toEqual(visual.props);
      expect(bodyAt(fetchMock, 1).messages[0].content).toContain(
        "illustrated-storytelling",
      );
      expect(JSON.stringify(bodyAt(fetchMock, 1).format)).toContain(
        "illustrated-composition",
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );
  it("does not expose the new scene in historical default model grammar or accept unsolicited illustrated scenes", async () => {
    const { provider, fetchMock } = setup(reply(illustratedPlan), reply(plan));
    const result = await generateStoryboard(provider, brief, script);
    expect(result.attempts).toBe(2);
    expect(result.data.scenes.map((scene) => scene.type)).toEqual([
      "typography",
      "stick-figure",
      "diagram",
    ]);
    expect(JSON.stringify(bodyAt(fetchMock, 0).format)).not.toContain(
      "illustrated-composition",
    );
  });
  it("repairs changes to recurring object identity and layout", async () => {
    const custom = CreativeBriefSchema.parse({
      ...brief,
      visualSources: ["illustrated-storytelling"],
    });
    const first = illustratedPlan.scenes[0]!;
    const wrongKind = {
      ...illustratedPlan,
      scenes: illustratedPlan.scenes.map((scene, i) =>
        i !== 1
          ? scene
          : {
              ...scene,
              props: {
                ...visual.props,
                objects: [
                  visual.props.objects[0],
                  { id: "time", kind: "brain", label: "Thoughts" },
                ],
              },
            },
      ),
    };
    const wrongLayout = {
      ...illustratedPlan,
      scenes: illustratedPlan.scenes.map((scene, i) =>
        i !== 1
          ? scene
          : {
              ...scene,
              props: {
                ...visual.props,
                layout: "comparison",
                relationships: [],
              },
            },
      ),
    };
    for (const bad of [wrongKind, wrongLayout]) {
      const { provider, fetchMock } = setup(reply(bad), reply(illustratedPlan));
      const result = await generateStoryboard(provider, custom, script);
      expect(result.attempts).toBe(2);
      expect(result.data.scenes[1]?.props).toEqual(first.props);
      expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
        "Visual continuity at scene 2",
      );
    }
  });
  it("rejects unregistered objects with a bounded repair", async () => {
    const custom = CreativeBriefSchema.parse({
      ...brief,
      visualSources: ["illustrated-storytelling"],
    });
    const bad = {
      scenes: illustratedPlan.scenes.map((scene) => ({
        ...scene,
        props: {
          ...scene.props,
          objects: [
            scene.props.objects[0],
            {
              id: "time",
              kind: "arbitrary-svg",
              label: "Unknown",
            },
          ],
        },
      })),
    };
    const { provider, fetchMock } = setup(reply(bad), reply(illustratedPlan));
    const result = await generateStoryboard(provider, custom, script);
    expect(result.attempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("topic-aware existing artwork in new short workflows", () => {
  const technicalBrief = productionVisualBrief(
    CreativeBriefSchema.parse({
      ...brief,
      topic: "How a circuit breaker prevents cascading failures",
    }),
  );
  const technicalScript = ScriptSchema.parse({
    ...script,
    title: "Circuit breaker in distributed software",
    segments: script.segments.map((segment) => ({
      ...segment,
      narration:
        "The API gateway sends requests to a backend service. The circuit breaker protects the client from repeated failures while the service recovers.",
    })),
  });
  const diagram = {
    type: "diagram",
    props: {
      objectVersion: 1,
      title: "Software resilience",
      layout: "horizontal",
      animation: "flow",
      groups: [],
      nodes: [
        { id: "gate", label: "Circuit Breaker", kind: "api" },
        { id: "backend", label: "Backend Service", kind: "server" },
      ],
      edges: [{ from: "gate", to: "backend" }],
    },
  };
  const supported = {
    scenes: technicalScript.segments.map((segment) => ({
      ...diagram,
      id: segment.id,
    })),
  };
  const primitive = {
    scenes: supported.scenes.map((scene) => ({
      ...scene,
      props: {
        ...scene.props,
        nodes: [
          { id: "gate", label: "Circuit Breaker", kind: "tool" },
          scene.props.nodes[1]!,
        ],
      },
    })),
  };
  it.each([false, true])(
    "requires exact catalog roles instead of wrench glyphs (fast=%s)",
    async (automaticPrivateProduction) => {
      const { provider, fetchMock } = setup(reply(primitive), reply(supported));
      const result = await generateStoryboard(
        provider,
        technicalBrief,
        technicalScript,
        { automaticPrivateProduction },
      );
      expect(result.attempts).toBe(2);
      expect(
        productionVisualIssue(
          technicalBrief,
          result.data.scenes.map((scene) => ({ scene })),
        ),
      ).toBeUndefined();
      expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
        "Standard technical artwork required",
      );
      const grammar = JSON.stringify(bodyAt(fetchMock, 0).format);
      expect(grammar).not.toContain('"whiteboard"');
      expect(grammar).not.toContain('"comparison"');
      expect(grammar).not.toContain('"stick-figure"');
    },
  );
  it("retains a domain-valid 189-word draft across pacing and domain failures without expanding the reasoning budget", async () => {
    const minuteBrief = CreativeBriefSchema.parse({
      ...technicalBrief,
      targetDurationSec: 60,
    });
    const make = (total: number, word: string) => ({
      ...technicalScript,
      segments: Array.from({ length: 6 }, (_, index) => ({
        id: "step-" + index,
        heading: "Step " + (index + 1),
        narration: Array.from(
          { length: Math.floor(total / 6) + (index < total % 6 ? 1 : 0) },
          () => word,
        ).join(" "),
      })),
    });
    const overlong = make(189, "software");
    const wrongDomain = make(144, "copper");
    const corrected = make(144, "software");
    const { provider, fetchMock } = setup(
      reply(overlong),
      reply(wrongDomain),
      reply(corrected),
    );
    const rejected = vi.fn();
    const result = await generateScript(provider, minuteBrief, {
      automaticPrivateProduction: true,
      onAttemptRejected: rejected,
    });
    expect(result.data).toEqual(corrected);
    expect(result.attempts).toBe(3);
    expect(rejected.mock.calls.map(([event]) => event.code)).toEqual([
      "QUALITY",
      "SCHEMA_INVALID",
    ]);
    for (const index of [1, 2]) {
      const body = bodyAt(fetchMock, index);
      expect(body.messages[1].content).toContain(JSON.stringify(overlong));
      expect(body.messages[1].content).toContain(
        "Preserve topic, segment IDs, order",
      );
      expect(body.messages[1].content).toContain(
        "Resolved subject domain: software/IT architecture",
      );
      expect(body.think).toBe(false);
      expect(body.options).toMatchObject({ num_ctx: 8192, num_predict: 2048 });
    }
    expect(bodyAt(fetchMock, 2).messages[1].content).not.toContain(
      JSON.stringify(wrongDomain),
    );
    expect(bodyAt(fetchMock, 2).messages[1].content).toContain(
      "Narration contains 189 words",
    );
  });

  it("persists automatic technical recovery provenance within the 80-character storage contract", async () => {
    const { provider, fetchMock } = setup(
      reply(technicalScript),
      reply(supported),
    );
    const result = await generateDraft(provider, technicalBrief, {
      automaticPrivateProduction: true,
    });
    expect(result.promptVersion).toBe(
      "short-draft-1.13.2/auto-pacing-v3-visual-v1/mandatory-standard-artwork",
    );
    expect(result.promptVersion.length).toBeLessThanOrEqual(80);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("offers only bindable label-kind pairs and flat two-to-four-node diagrams", () => {
    const grammar = ModelStandardArtworkDiagramPropsSchema;
    expect(grammar.safeParse(diagram.props).success).toBe(true);
    expect(grammar.safeParse(primitive.scenes[0]!.props).success).toBe(false);
    expect(
      grammar.safeParse({
        ...diagram.props,
        nodes: [
          { id: "unknown", kind: "server", label: "Imaginary Product" },
          diagram.props.nodes[1],
        ],
      }).success,
    ).toBe(false);
    expect(
      grammar.safeParse({
        ...diagram.props,
        groups: [{ id: "cloud", label: "Cloud" }],
      }).success,
    ).toBe(false);
    expect(
      grammar.safeParse({
        ...diagram.props,
        nodes: [diagram.props.nodes[0]],
      }).success,
    ).toBe(false);
  });

  it("automatically retains accepted scenes when scene three needs two repair attempts", async () => {
    const partial = {
      scenes: [...supported.scenes.slice(0, 2), primitive.scenes[2]!],
    };
    const { provider, fetchMock } = setup(
      reply(partial),
      reply({ scenes: [primitive.scenes[2]] }),
      reply({ scenes: [supported.scenes[2]] }),
    );
    const rejected = vi.fn();
    const result = await generateStoryboard(
      provider,
      technicalBrief,
      technicalScript,
      { automaticPrivateProduction: true, onAttemptRejected: rejected },
    );
    expect(result.attempts).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(
      result.data.scenes.map(({ id, type, props }) => ({ id, type, props })),
    ).toEqual(supported.scenes);
    expect(result.data.scenes.map((scene) => scene.narration)).toEqual(
      technicalScript.segments.map((segment) => segment.narration),
    );
    expect(bodyAt(fetchMock, 1).messages[2].content).toContain(
      "Repair only scene 3",
    );
    expect(bodyAt(fetchMock, 1).messages[1].content).not.toContain(
      '"id":"intro"',
    );
    expect(rejected).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining("Scene 3"),
      }),
    );
    expect(
      productionVisualIssue(
        technicalBrief,
        result.data.scenes.map((scene) => ({ scene })),
      ),
    ).toBeUndefined();
  });

  it("recovers automatically from two wholly invalid batches using single-scene planning", async () => {
    const { provider, fetchMock } = setup(
      reply(primitive),
      reply(primitive),
      ...supported.scenes.map((scene) => reply({ scenes: [scene] })),
    );
    const result = await generateStoryboard(
      provider,
      technicalBrief,
      technicalScript,
      { automaticPrivateProduction: true },
    );
    expect(result.attempts).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(
      result.data.scenes.map(({ id, type, props }) => ({ id, type, props })),
    ).toEqual(supported.scenes);
  });

  it("does not bypass standard artwork or continue indefinitely after invalid scene repair", async () => {
    const partial = {
      scenes: [...supported.scenes.slice(0, 2), primitive.scenes[2]!],
    };
    const { provider, fetchMock } = setup(
      reply(partial),
      reply({ scenes: [primitive.scenes[2]] }),
      reply({ scenes: [primitive.scenes[2]] }),
    );
    await expect(
      generateStoryboard(provider, technicalBrief, technicalScript, {
        automaticPrivateProduction: true,
      }),
    ).rejects.toMatchObject({ stage: "storyboard", code: "SCHEMA_INVALID" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("repairs an unselected visual family for a nontechnical automatic video", async () => {
    const human = productionVisualBrief(
      CreativeBriefSchema.parse({
        ...brief,
        topic: "Why procrastination increases anxiety",
      }),
    );
    const wrong = {
      id: script.segments[1]!.id,
      type: "whiteboard",
      props: {
        title: "Generic steps",
        animation: "draw",
        steps: [
          { label: "Observe", symbol: "observe" },
          { label: "Act", symbol: "action" },
        ],
      },
    };
    const { provider, fetchMock } = setup(
      reply({ scenes: [plan.scenes[0], wrong, plan.scenes[2]] }),
      reply({ scenes: [plan.scenes[1]] }),
    );
    const result = await generateStoryboard(provider, human, script, {
      automaticPrivateProduction: true,
    });
    expect(result.attempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      result.data.scenes.map(({ id, type, props }) => ({ id, type, props })),
    ).toEqual(plan.scenes);
    expect(bodyAt(fetchMock, 1).messages[2].content).toContain(
      "Repair only scene 2",
    );
  });

  it("uses the frozen narration to recognize an otherwise ambiguous software topic", async () => {
    const ambiguous = productionVisualBrief(
      CreativeBriefSchema.parse({
        ...brief,
        topic: "How systems remain responsive under pressure",
      }),
    );
    const narrative = ScriptSchema.parse({
      ...technicalScript,
      segments: technicalScript.segments.map((segment) => ({
        ...segment,
        narration: "In distributed systems, " + segment.narration,
      })),
    });
    const { provider, fetchMock } = setup(reply(plan), reply(supported));
    const result = await generateStoryboard(provider, ambiguous, narrative);
    expect(result.attempts).toBe(2);
    expect(bodyAt(fetchMock, 0).messages[0].content).toContain(
      "MANDATORY standard technical artwork",
    );
    expect(
      productionVisualIssue(
        ambiguous,
        result.data.scenes.map((scene) => ({ scene })),
      ),
    ).toBeUndefined();
  });
  it.each([false, true])(
    "selects existing human illustrations without forcing technical assets (fast=%s)",
    async (automaticPrivateProduction) => {
      const human = productionVisualBrief(
        CreativeBriefSchema.parse({
          ...brief,
          topic: "Why procrastination increases anxiety",
        }),
      );
      const visual = {
        type: "illustrated-composition",
        props: {
          version: 1,
          packVersion: 1,
          title: "Attention and time",
          layout: "character-story",
          objects: [
            { id: "person", kind: "person", label: "Person" },
            { id: "clock", kind: "clock", label: "Time" },
          ],
          relationships: [{ from: "person", to: "clock" }],
        },
      };
      const good = {
        scenes: script.segments.map((segment) => ({
          id: segment.id,
          ...visual,
        })),
      };
      const bad = {
        scenes: script.segments.map((segment) => ({
          id: segment.id,
          type: "whiteboard",
          props: {
            title: "Generic steps",
            animation: "draw",
            steps: [
              { label: "Observe", symbol: "observe" },
              { label: "Act", symbol: "action" },
            ],
          },
        })),
      };
      const { provider, fetchMock } = setup(reply(bad), reply(good));
      const result = await generateStoryboard(provider, human, script, {
        automaticPrivateProduction,
      });
      expect(result.attempts).toBe(2);
      expect(
        result.data.scenes.every(
          (scene) => scene.type === "illustrated-composition",
        ),
      ).toBe(true);
      expect(bodyAt(fetchMock, 1).messages[1].content).toContain(
        "is whiteboard",
      );
      const grammar = JSON.stringify(bodyAt(fetchMock, 0).format);
      expect(grammar).toContain("illustrated-composition");
      expect(grammar).not.toContain('"whiteboard"');
    },
  );
});

describe("explicit cartoon theme planning", () => {
  it("uses only the staged illustrated grammar and preserves every narrated segment", async () => {
    const cartoon = productionVisualBrief({
      ...brief,
      visualStyle: "psychology-cartoon-v1",
    });
    const staged = {
      scenes: script.segments.map((segment) => ({
        id: segment.id,
        type: "illustrated-composition",
        props: {
          version: 1,
          packVersion: 1,
          title: segment.heading,
          layout: "character-story",
          storybook: {
            version: 1,
            setting: "paper",
            composition: "reflection",
          },
          objects: [
            {
              id: "protagonist",
              kind: "person",
              label: "Person",
              appearance: {
                kind: "person",
                expression: "determined",
                pose: "thinking",
              },
            },
            { id: "time", kind: "clock", label: "Time" },
          ],
          relationships: [{ from: "protagonist", to: "time" }],
        },
      })),
    };
    const { provider, fetchMock } = setup(reply(staged));
    const result = await generateStoryboard(provider, cartoon, script, {
      shortDraftVisuals: true,
    });
    expect(
      result.data.scenes.map(({ id, narration }) => ({ id, narration })),
    ).toEqual(script.segments.map(({ id, narration }) => ({ id, narration })));
    expect(result.data.scenes.map(({ props }) => props)).toEqual(
      staged.scenes.map(({ props }) => props),
    );
    const request = bodyAt(fetchMock, 0);
    expect(JSON.stringify(request.format)).toContain("storybook");
    expect(JSON.stringify(request.format)).not.toContain("cartoonStage");
    expect(JSON.stringify(request.format)).not.toContain("stick-figure");
    expect(JSON.stringify(request.format)).not.toContain("objectVersion");
    expect(request.messages[0].content).toContain("Same person");
    expect(
      productionVisualIssue(
        cartoon,
        result.data.scenes.map((scene) => ({ scene })),
      ),
    ).toBeUndefined();
    expect(
      productionVisualIssue(
        brief,
        result.data.scenes.map((scene) => ({ scene })),
      ),
    ).toContain("Cartoon staging mismatch");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("does not advertise new staging in the existing human storyboard grammar", async () => {
    const { provider, fetchMock } = setup(reply(plan));
    await generateStoryboard(provider, productionVisualBrief(brief), script, {
      shortDraftVisuals: true,
    });
    expect(JSON.stringify(bodyAt(fetchMock, 0).format)).not.toContain(
      "cartoonStage",
    );
    expect(JSON.stringify(bodyAt(fetchMock, 0).format)).not.toContain(
      "cartoonWorld",
    );
    expect(JSON.stringify(bodyAt(fetchMock, 0).format)).not.toContain(
      "storybook",
    );
  });
});
