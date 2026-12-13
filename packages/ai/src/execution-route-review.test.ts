import { describe, expect, it, vi } from "vitest";
import { CreativeBriefSchema, StoryboardSchema } from "@framepilot/schemas";
import { OllamaProvider } from "./ollama.ts";
import { reviewExecutionRoutes } from "./execution-route-review.ts";
import { standardRoutePairs } from "./model-diagram-schema.ts";

const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "Profile service cache-aside",
  audience: "Adults",
  tone: "educational",
  language: "en",
  targetDurationSec: 30,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "midnight",
  visualSources: ["technical-artwork"],
});
const graph = (id: string, narration: string, example: boolean) => {
  const nodes = [
    { id: id + "-browser", kind: "browser", label: "Browser" },
    { id: id + "-service", kind: "server", label: "Profile Service" },
    { id: id + "-cache", kind: "server", label: "Cache" },
    { id: id + "-db", kind: "database", label: "Database" },
  ];
  const links = example
    ? [
        [0, 1],
        [1, 0],
        [1, 2],
        [2, 1],
        [1, 3],
        [3, 1],
      ]
    : [
        [0, 1],
        [0, 3],
      ];
  return {
    id,
    narration,
    estimatedDurationSec: 15,
    type: "diagram",
    props: {
      objectVersion: 1,
      title: example ? "Worked example" : "Database pressure",
      layout: "horizontal",
      nodes,
      groups: [],
      edges: links.map(([from, to]) => ({
        from: nodes[from!]!.id,
        to: nodes[to!]!.id,
      })),
      animation: example ? "flow" : "reveal",
    },
  };
};
const board = StoryboardSchema.parse({
  schemaVersion: 1,
  title: "Cache-aside",
  format: brief.format,
  themeId: brief.themeId,
  scenes: [
    graph(
      "intro",
      "The profile service reads the database for every request.",
      false,
    ),
    graph(
      "example",
      "Imagine a separate request: a browser asks the service, which checks the cache, misses, reads the database, fills the cache and replies.",
      true,
    ),
  ],
});
type MockReview = {
  sceneId: string;
  verdict: string;
  reason: string;
  evidence?: string;
  routes?: Record<string, boolean>;
};
function output(): { reviews: MockReview[] } {
  return {
    reviews: [
      {
        sceneId: "intro",
        verdict: "revise",
        reason: "The service, not the browser, reads the database.",
        evidence: "The profile service reads the database",
        routes: Object.fromEntries(
          standardRoutePairs.map(([key]) => [
            key,
            key === "oneToTwo" || key === "twoToFour",
          ]),
        ),
      },
      {
        sceneId: "example",
        verdict: "keep",
        reason: "The full graph matches the lifecycle.",
      },
    ],
  };
}
function providerFor(data: unknown) {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(data) },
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
const signal = new AbortController().signal;
describe("retained execution architecture route review", () => {
  it("applies only the model-selected relationships and retains the exact protected example", async () => {
    const { provider, fetchMock } = providerFor(output());
    const result = await reviewExecutionRoutes(provider, brief, board, signal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("review-required");
    expect(result.candidate?.scenes[1]).toEqual(board.scenes[1]);
    expect(result.candidate?.scenes[0]).toEqual({
      ...board.scenes[0],
      props: {
        ...board.scenes[0]!.props,
        edges: [
          { from: "intro-browser", to: "intro-service" },
          { from: "intro-service", to: "intro-db" },
        ],
      },
    });
    expect(board.scenes[0]).toMatchObject({
      props: {
        edges: [
          { from: "intro-browser", to: "intro-service" },
          { from: "intro-browser", to: "intro-db" },
        ],
      },
    });
  });
  it("rejects unordered or duplicate reviews", async () => {
    const value = output();
    value.reviews.reverse();
    const { provider } = providerFor(value);
    await expect(
      reviewExecutionRoutes(provider, brief, board, signal),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
  it("rejects invented quotations", async () => {
    const value = output();
    value.reviews[0]!.evidence = "invented text";
    const { provider } = providerFor(value);
    await expect(
      reviewExecutionRoutes(provider, brief, board, signal),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
  it("rejects changes to the previously eligible execution example", async () => {
    const value = output();
    value.reviews[1] = {
      ...value.reviews[0]!,
      sceneId: "example",
      evidence: "Imagine a separate request",
    };
    const { provider } = providerFor(value);
    await expect(
      reviewExecutionRoutes(provider, brief, board, signal),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
  it("preserves an explicit model block without accepting partial edits", async () => {
    const value = output();
    value.reviews[1] = {
      sceneId: "example",
      verdict: "block",
      reason: "Needs a different roster.",
    };
    const { provider, fetchMock } = providerFor(value);
    const result = await reviewExecutionRoutes(provider, brief, board, signal);
    expect(result.status).toBe("blocked");
    expect(result.candidate).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("rejects nominal revise decisions that leave all directed relationships unchanged", async () => {
    const value = output();
    value.reviews[0]!.routes = Object.fromEntries(
      standardRoutePairs.map(([key]) => [
        key,
        key === "oneToTwo" || key === "oneToFour",
      ]),
    );
    const { provider } = providerFor(value);
    await expect(
      reviewExecutionRoutes(provider, brief, board, signal),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
});
