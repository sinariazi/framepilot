import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { CreativeBriefSchema, StoryboardSchema } from "@framepilot/schemas";
import { OllamaProvider } from "./ollama.ts";
import { proposeScene, applySceneProposal } from "./scene-proposal.ts";
const brief = CreativeBriefSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../../../examples/creative-brief.json", import.meta.url),
      "utf8",
    ),
  ),
);
const storyboard = StoryboardSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../../../examples/storyboard.json", import.meta.url),
      "utf8",
    ),
  ),
);
const input = {
  brief,
  storyboard,
  sceneId: "character",
  instructions: "Use a short diagram instead.",
};
const candidate = {
  type: "diagram",
  narration: "Small steps become habits.",
  props: {
    title: "Small steps",
    layout: "horizontal",
    nodes: [
      { id: "a", label: "Steps" },
      { id: "b", label: "Habits" },
    ],
    edges: [{ from: "a", to: "b" }],
    animation: "flow",
  },
};
const reply = (data: unknown) =>
  new Response(
    JSON.stringify({
      model: "gemma4:12b",
      done: true,
      done_reason: "stop",
      message: { role: "assistant", content: JSON.stringify(data) },
    }),
  );
function setup(...responses: unknown[]) {
  const fetchImpl = vi.fn<typeof fetch>();
  responses.forEach((data) => fetchImpl.mockResolvedValueOnce(reply(data)));
  return {
    provider: new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: "gemma4:12b",
      fetchImpl,
    }),
    fetchImpl,
  };
}
const semanticCandidate = {
  type: "diagram",
  narration: "The agent calls a tool.",
  props: {
    objectVersion: 1,
    title: "Agent runtime",
    layout: "horizontal",
    animation: "flow",
    nodes: [
      { id: "agent", label: "AI agent", kind: "ai-agent", groupId: "runtime" },
      { id: "tool", label: "Tool", kind: "tool", groupId: "runtime" },
    ],
    groups: [{ id: "runtime", label: "Runtime" }],
    edges: [{ from: "agent", to: "tool" }],
  },
};

describe("selective scene proposals", () => {
  it("accepts a semantic proposal without changing protected scene identity", async () => {
    const { provider } = setup(semanticCandidate);
    const before = structuredClone(storyboard);
    const result = await proposeScene(provider, input);
    expect(result.proposed).toMatchObject({
      ...semanticCandidate,
      id: "character",
      estimatedDurationSec: 6,
    });
    expect(result.promptVersion).toBe("scene-1.10.1");
    const updated = applySceneProposal(
      storyboard,
      result.original,
      result.proposed,
    );
    expect(updated.scenes[1]).toEqual(result.proposed);
    expect(updated.scenes.filter((s) => s.id !== "character")).toEqual(
      storyboard.scenes.filter((s) => s.id !== "character"),
    );
    expect(storyboard).toEqual(before);
  });

  it("rejects empty-object titles and repairs with a valid string", async () => {
    const invalid = {
      ...semanticCandidate,
      props: { ...semanticCandidate.props, title: {} },
    };
    const { provider, fetchImpl } = setup(invalid, semanticCandidate);
    const result = await proposeScene(provider, input);
    expect(result.attempts).toBe(2);
    expect(result.proposed.props).toEqual(semanticCandidate.props);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("repairs a cyclic semantic group once", async () => {
    const invalid = {
      ...semanticCandidate,
      props: {
        ...semanticCandidate.props,
        groups: [{ id: "runtime", label: "Runtime", parentId: "runtime" }],
      },
    };
    const { provider, fetchImpl } = setup(invalid, semanticCandidate);
    const result = await proposeScene(provider, input);
    expect(result.attempts).toBe(2);
    expect(result.proposed.props).toEqual(semanticCandidate.props);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid semantic references after two attempts", async () => {
    const invalid = {
      ...semanticCandidate,
      props: {
        ...semanticCandidate.props,
        edges: [{ from: "agent", to: "missing" }],
      },
    };
    const { provider, fetchImpl } = setup(invalid, invalid);
    await expect(proposeScene(provider, input)).rejects.toMatchObject({
      code: "SCHEMA_INVALID",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it.each(["walking-cycle", "celebrating"])(
    "accepts an explicit %s action",
    async (action) => {
      const replacement = {
        type: "stick-figure",
        narration: "A simple movement.",
        props: {
          character: "guide",
          pose: action === "walking-cycle" ? "walking" : "standing",
          emotion: "happy",
          animation: "idle",
          action,
        },
      };
      const { provider } = setup(replacement);
      expect((await proposeScene(provider, input)).proposed).toMatchObject({
        ...replacement,
        id: "character",
        estimatedDurationSec: 6,
      });
    },
  );
  it("does not trust model claims of creator-provided chart data", async () => {
    const { provider } = setup({
      type: "line-chart",
      narration: "Consider an example.",
      props: {
        title: "Example",
        xLabel: "Time",
        yLabel: "Value",
        values: [1, 2],
        animation: "draw-line",
        provenance: "creator-provided",
      },
    });
    expect((await proposeScene(provider, input)).proposed).toMatchObject({
      props: { provenance: "illustrative" },
    });
  });
  it("accepts a typed comparison proposal", async () => {
    const replacement = {
      type: "comparison",
      narration: "Consider two structures.",
      props: {
        title: "Two structures",
        left: { label: "Hub", detail: "One coordinator", symbol: "hub" },
        right: { label: "Peers", detail: "Connected nodes", symbol: "network" },
        animation: "reveal",
      },
    };
    const { provider } = setup(replacement);
    expect((await proposeScene(provider, input)).proposed).toMatchObject({
      ...replacement,
      id: "character",
      estimatedDurationSec: 6,
    });
  });
  it("accepts a bounded whiteboard proposal", async () => {
    const replacement = {
      type: "whiteboard",
      narration: "Observe, then take action.",
      props: {
        title: "Learn and act",
        steps: [
          { label: "Observe", symbol: "observe" },
          { label: "Act", symbol: "action" },
        ],
        animation: "draw",
      },
    };
    const { provider } = setup(replacement);
    expect((await proposeScene(provider, input)).proposed).toMatchObject({
      ...replacement,
      id: "character",
      estimatedDurationSec: 6,
    });
  });
  it("accepts a takeaway proposal", async () => {
    const replacement = {
      type: "quote",
      narration: "Small steps matter.",
      props: {
        mode: "takeaway",
        text: "Small steps matter.",
        animation: "reveal",
      },
    };
    const { provider } = setup(replacement);
    expect((await proposeScene(provider, input)).proposed).toMatchObject({
      ...replacement,
      id: "character",
      estimatedDurationSec: 6,
    });
  });
  it("rejects model-generated attribution metadata", async () => {
    const replacement = {
      type: "quote",
      narration: "Small steps matter.",
      props: {
        mode: "quotation",
        text: "Invented",
        attribution: "Invented author",
        source: "Invented book",
        animation: "reveal",
      },
    };
    const { provider, fetchImpl } = setup(replacement, replacement);
    await expect(proposeScene(provider, input)).rejects.toMatchObject({
      code: "SCHEMA_INVALID",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("produces one reviewed replacement without mutating source", async () => {
    const { provider, fetchImpl } = setup(candidate);
    const snapshot = structuredClone(storyboard);
    const proposal = await proposeScene(provider, input);
    expect(proposal.original.id).toBe("character");
    expect(proposal.proposed).toMatchObject({
      ...candidate,
      id: "character",
      estimatedDurationSec: 6,
    });
    expect(proposal.model).toBe("gemma4:12b");
    expect(proposal.attempts).toBe(1);
    expect(storyboard).toEqual(snapshot);
    const changed = applySceneProposal(
      storyboard,
      proposal.original,
      proposal.proposed,
    );
    expect(changed.scenes.map((s) => s.id)).toEqual(
      storyboard.scenes.map((s) => s.id),
    );
    expect(changed.scenes.filter((s) => s.id !== "character")).toEqual(
      storyboard.scenes.filter((s) => s.id !== "character"),
    );
    expect(changed.scenes[1]).toEqual(proposal.proposed);
    const request = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(request.keep_alive).toBe(0);
    expect(request.messages[1].content).not.toContain(
      "Illustrative comparison",
    );
  });
  it("rejects unknown scene before inference", async () => {
    const { provider, fetchImpl } = setup();
    await expect(
      proposeScene(provider, { ...input, sceneId: "unknown" }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("rejects empty instructions before inference", async () => {
    const { provider, fetchImpl } = setup();
    await expect(
      proposeScene(provider, { ...input, instructions: " " }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("repairs invalid diagram edges once", async () => {
    const { provider, fetchImpl } = setup(
      {
        ...candidate,
        props: { ...candidate.props, edges: [{ from: "a", to: "missing" }] },
      },
      candidate,
    );
    expect((await proposeScene(provider, input)).attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("rejects model-controlled identity and stops after two attempts", async () => {
    const invalid = { ...candidate, id: "other" };
    const { provider, fetchImpl } = setup(invalid, invalid);
    await expect(proposeScene(provider, input)).rejects.toMatchObject({
      code: "SCHEMA_INVALID",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("rejects blank narration after bounded repair", async () => {
    const invalid = { ...candidate, narration: " " };
    const { provider } = setup(invalid, invalid);
    await expect(proposeScene(provider, input)).rejects.toMatchObject({
      code: "SCHEMA_INVALID",
    });
  });
  it("does not generate when already cancelled", async () => {
    const { provider, fetchImpl } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(
      proposeScene(provider, input, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("rejects stale replacement and protected changes", async () => {
    const { provider } = setup(candidate);
    const p = await proposeScene(provider, input);
    const changed = {
      ...storyboard,
      scenes: storyboard.scenes.map((s) =>
        s.id === "character" ? { ...s, narration: "Edited elsewhere" } : s,
      ),
    };
    expect(() => applySceneProposal(changed, p.original, p.proposed)).toThrow();
    expect(() =>
      applySceneProposal(storyboard, p.original, {
        ...p.proposed,
        id: "other",
      }),
    ).toThrow();
    expect(() =>
      applySceneProposal(storyboard, p.original, {
        ...p.proposed,
        estimatedDurationSec: 7,
      }),
    ).toThrow();
  });
});
