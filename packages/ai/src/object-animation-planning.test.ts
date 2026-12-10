import { describe, expect, it, vi } from "vitest";
import { StoryboardSchema } from "@framepilot/schemas";
import { OllamaProvider } from "./ollama.ts";
import {
  applyObjectAnimationProposal,
  MAX_GENERATED_ANIMATION_EVENTS,
  proposeObjectAnimation,
} from "./object-animation-planning.ts";

const storyboard = StoryboardSchema.parse({
  schemaVersion: 1,
  title: "Architecture",
  themeId: "minimal-ink",
  format: { width: 1920, height: 1080, fps: 30 },
  scenes: [
    {
      id: "request",
      type: "diagram",
      estimatedDurationSec: 5,
      narration: "The browser sends a request. The API returns a response.",
      props: {
        objectVersion: 1,
        title: "Request and response",
        layout: "horizontal",
        animation: "reveal",
        nodes: [
          { id: "client", label: "Browser", kind: "browser" },
          { id: "api", label: "API", kind: "api" },
        ],
        groups: [],
        edges: [
          { from: "client", to: "api" },
          { from: "api", to: "client" },
        ],
      },
    },
    {
      id: "summary",
      type: "typography",
      estimatedDurationSec: 3,
      narration: "The request is complete.",
      props: { headline: "Complete", animation: "fade-up" },
    },
  ],
});
const input = { storyboard, sceneId: "request", durationInFrames: 150 };
const request = {
  type: "packet",
  from: "client",
  to: "api",
  startFrame: 10,
  endFrame: 50,
};
const response = {
  ...request,
  from: "api",
  to: "client",
  startFrame: 70,
  endFrame: 110,
};
const candidate = {
  events: [
    request,
    { type: "highlight", nodeId: "api", startFrame: 40, endFrame: 70 },
    response,
  ],
};

function setup(...responses: unknown[]) {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const data of responses)
    fetchImpl.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(data) },
        }),
      ),
    );
  const provider = new OllamaProvider({
    baseUrl: "http://localhost:11434",
    model: "gemma4:12b",
    fetchImpl,
  });
  return { provider, fetchImpl };
}

describe("bounded AI object animation planning", () => {
  it("generates a detached proposal and changes only the selected scene", async () => {
    const { provider, fetchImpl } = setup(candidate);
    const before = structuredClone(storyboard);
    const result = await proposeObjectAnimation(provider, input);
    expect(result.attempts).toBe(1);
    expect(result.promptVersion).toBe("object-animation-1.2.0");
    expect(result.model).toBe("gemma4:12b");
    expect(result.objectAnimation).toEqual({
      fps: 30,
      plan: {
        animationVersion: 1,
        durationInFrames: 150,
        events: candidate.events.map((event, index) => ({
          ...event,
          id: "animation-" + (index + 1),
        })),
      },
    });
    const applied = applyObjectAnimationProposal(
      storyboard,
      result.original,
      result.objectAnimation,
      150,
    );
    expect(applied.scenes[0]).toEqual({
      ...before.scenes[0],
      objectAnimation: result.objectAnimation,
    });
    expect(applied.scenes[1]).toEqual(before.scenes[1]);
    expect(storyboard).toEqual(before);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.options.num_predict).toBe(2048);
    expect(body.think).toBe(false);
    expect(body.keep_alive).toBe(0);
    expect(JSON.stringify(body.messages)).not.toContain(
      "The request is complete.",
    );
  });

  it.each([
    { events: [] },
    { events: [{ ...request, to: "unknown" }] },
    { events: [{ ...request, to: "client" }] },
    { events: [{ ...request, endFrame: 151 }] },
    { events: [{ ...request, startFrame: 50 }] },
    { events: [{ ...request, id: "model-owned" }] },
    { events: [request, { ...request, startFrame: 20 }] },
    { events: [request], durationInFrames: 150 },
    {
      events: [
        request,
        { ...request, type: "draw", startFrame: 50, endFrame: 60 },
      ],
    },
    {
      events: [
        request,
        { type: "enter", nodeId: "api", startFrame: 60, endFrame: 80 },
      ],
    },
    {
      events: Array.from(
        { length: MAX_GENERATED_ANIMATION_EVENTS + 1 },
        () => request,
      ),
    },
  ])("repairs an invalid provider response once", async (invalid) => {
    const { provider, fetchImpl } = setup(invalid, candidate);
    const result = await proposeObjectAnimation(provider, input);
    expect(result.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.objectAnimation.plan.events).toHaveLength(3);
  });

  it("rejects two invalid attempts without a synthetic fallback", async () => {
    const invalid = { events: [{ ...request, to: "unknown" }] };
    const { provider, fetchImpl } = setup(invalid, invalid);
    await expect(proposeObjectAnimation(provider, input)).rejects.toMatchObject(
      {
        code: "SCHEMA_INVALID",
      },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it.each([
    { sceneId: "summary" },
    { sceneId: "missing" },
    { durationInFrames: 0 },
    { durationInFrames: 3601 },
  ])("rejects invalid requests before inference", async (patch) => {
    const { provider, fetchImpl } = setup(candidate);
    await expect(
      proposeObjectAnimation(provider, { ...input, ...patch }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not overwrite a creator-owned animation", async () => {
    const { provider, fetchImpl } = setup(candidate);
    const result = await proposeObjectAnimation(provider, input);
    const applied = applyObjectAnimationProposal(
      storyboard,
      result.original,
      result.objectAnimation,
      150,
    );
    await expect(
      proposeObjectAnimation(provider, { ...input, storyboard: applied }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects stale scene content and changed timing at application", async () => {
    const { provider } = setup(candidate);
    const result = await proposeObjectAnimation(provider, input);
    const changed = StoryboardSchema.parse({
      ...storyboard,
      scenes: [
        { ...result.original, narration: "Different narration." },
        storyboard.scenes[1],
      ],
    });
    expect(() =>
      applyObjectAnimationProposal(
        changed,
        result.original,
        result.objectAnimation,
        150,
      ),
    ).toThrow("stale");
    expect(() =>
      applyObjectAnimationProposal(
        storyboard,
        result.original,
        result.objectAnimation,
        151,
      ),
    ).toThrow("timing");
  });

  it("honors cancellation without inference", async () => {
    const { provider, fetchImpl } = setup(candidate);
    const controller = new AbortController();
    controller.abort();
    await expect(
      proposeObjectAnimation(provider, input, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("semantic flow animation planning", () => {
  const flowStoryboard = StoryboardSchema.parse({
    ...storyboard,
    scenes: storyboard.scenes.map((scene) =>
      scene.type === "diagram"
        ? {
            ...scene,
            props: {
              ...scene.props,
              animation: "flow",
            },
          }
        : scene,
    ),
  });

  const flowInput = {
    ...input,
    storyboard: flowStoryboard,
  };

  const transfers = {
    transfers: ["client:api", "api:client"],
  };

  it("requests bounded reasoning with labeled directed edges", async () => {
    const { provider, fetchImpl } = setup(transfers);

    await proposeObjectAnimation(provider, flowInput);

    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));

    expect(body.think).toBe(true);
    expect(body.options.num_predict).toBe(4096);
    expect(body.keep_alive).toBe(0);

    const context = JSON.parse(body.messages[1].content);

    expect(context.allowedTransfers).toEqual([
      {
        id: "client:api",
        source: "Browser",
        destination: "API",
      },
      {
        id: "api:client",
        source: "API",
        destination: "Browser",
      },
    ]);
  });

  it("compiles AI-selected edges into ordered packet events", async () => {
    const { provider, fetchImpl } = setup(transfers);
    const before = structuredClone(flowStoryboard);

    const result = await proposeObjectAnimation(provider, flowInput);

    expect(result.attempts).toBe(1);

    expect(result.objectAnimation.plan.events).toEqual([
      {
        id: "animation-1",
        type: "packet",
        from: "client",
        to: "api",
        startFrame: 15,
        endFrame: 75,
      },
      {
        id: "animation-2",
        type: "packet",
        from: "api",
        to: "client",
        startFrame: 75,
        endFrame: 135,
      },
    ]);

    expect(flowStoryboard).toEqual(before);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const applied = applyObjectAnimationProposal(
      flowStoryboard,
      result.original,
      result.objectAnimation,
      150,
    );

    expect(applied.scenes[0]).toEqual({
      ...before.scenes[0],
      objectAnimation: result.objectAnimation,
    });

    expect(applied.scenes[1]).toEqual(before.scenes[1]);
  });

  it.each([
    { transfers: [] },
    { transfers: ["api:unknown"] },
    { transfers: ["client:client"] },
    { events: candidate.events },
    { transfers: ["client:api"], startFrame: 5 },
    {
      transfers: Array.from(
        { length: MAX_GENERATED_ANIMATION_EVENTS + 1 },
        () => "client:api",
      ),
    },
  ])("repairs an invalid semantic response once", async (invalid) => {
    const { provider, fetchImpl } = setup(invalid, transfers);

    const result = await proposeObjectAnimation(provider, flowInput);

    expect(result.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.objectAnimation.plan.events).toHaveLength(2);
  });

  it("rejects repeated invalid semantic responses without fallback", async () => {
    const invalid = { transfers: ["api:unknown"] };
    const { provider, fetchImpl } = setup(invalid, invalid);

    await expect(
      proposeObjectAnimation(provider, flowInput),
    ).rejects.toMatchObject({
      code: "SCHEMA_INVALID",
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("preserves repeated narrated transfers", async () => {
    const { provider } = setup({
      transfers: ["client:api", "api:client", "client:api"],
    });

    const result = await proposeObjectAnimation(provider, flowInput);

    expect(result.objectAnimation.plan.events).toEqual([
      {
        id: "animation-1",
        type: "packet",
        from: "client",
        to: "api",
        startFrame: 15,
        endFrame: 55,
      },
      {
        id: "animation-2",
        type: "packet",
        from: "api",
        to: "client",
        startFrame: 55,
        endFrame: 95,
      },
      {
        id: "animation-3",
        type: "packet",
        from: "client",
        to: "api",
        startFrame: 95,
        endFrame: 135,
      },
    ]);
  });

  it("allocates positive frame ranges for very short scenes", async () => {
    const { provider } = setup(transfers);

    const result = await proposeObjectAnimation(provider, {
      ...flowInput,
      durationInFrames: 2,
    });

    expect(result.objectAnimation.plan.events).toEqual([
      {
        id: "animation-1",
        type: "packet",
        from: "client",
        to: "api",
        startFrame: 0,
        endFrame: 1,
      },
      {
        id: "animation-2",
        type: "packet",
        from: "api",
        to: "client",
        startFrame: 1,
        endFrame: 2,
      },
    ]);
  });
});
