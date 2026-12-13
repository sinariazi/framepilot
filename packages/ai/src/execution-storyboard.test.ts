import { describe, expect, it, vi } from "vitest";
import {
  CreativeBriefSchema,
  ScriptSchema,
  executionSceneIssue,
  executionExampleReady,
  executionStoryboardIssue,
} from "@framepilot/schemas";
import { OllamaProvider, generateStoryboard } from "./index.ts";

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
const independent = {
  scenes: [
    related.scenes[0]!,
    diagram("example", "example-", true),
    related.scenes[2]!,
  ],
};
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
  it("repairs an incompatible batch before narration, preserving the exact script", async () => {
    const { provider, fetchMock } = setup(related, independent);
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
    expect(result.data.scenes.map((s) => s.narration)).toEqual(
      script.segments.map((s) => s.narration),
    );
    expect(executionExampleReady(result.data.scenes, 1)).toBe(true);
    expect(executionStoryboardIssue(result.data.scenes)).toBeUndefined();
  });
  it("stops a second incompatible batch without per-scene inference", async () => {
    const { provider, fetchMock } = setup(related, related);
    await expect(
      generateStoryboard(provider, brief, script, options),
    ).rejects.toMatchObject({ stage: "storyboard", code: "SCHEMA_INVALID" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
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
