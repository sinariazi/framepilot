import { describe, expect, it, vi } from "vitest";
import type { PoolClient } from "pg";
import { StoryboardSchema, JobInputSchema } from "@framepilot/schemas";
import storyboard from "../../../examples/storyboard.json" with { type: "json" };
import brief from "../../../examples/creative-brief.json" with { type: "json" };
import {
  automaticStoryboardIssues,
  automaticDurationWithin,
  enqueueAutomaticStage,
} from "./automatic-private-export.ts";

const board = StoryboardSchema.parse(storyboard);
const generation = {
  schemaVersion: 1,
  projectId: "project",
  revisionId: "revision",
  kind: "generate-storyboard",
  brief,
  generationSelection: { provider: "ollama" },
  automaticPrivateExport: true,
};

describe("automatic private export policy", () => {
  it("allows local short drafts and rejects remote or documentary selection", () => {
    expect(JobInputSchema.safeParse(generation).success).toBe(true);
    for (const change of [
      { generationSelection: undefined },
      { generationSelection: { provider: "vercel-ai-gateway" } },
      {
        generationSelection: {
          provider: "ollama",
          documentaryEngine: "micro-documentary-v1",
        },
      },
      { brief: { ...brief, targetDurationSec: 900 } },
    ])
      expect(
        JobInputSchema.safeParse({ ...generation, ...change }).success,
      ).toBe(false);
  });

  it("blocks unsourced charts and text-only drafts but permits explanatory visuals", () => {
    expect(automaticStoryboardIssues(board)).toContain(
      "Chart values require human review",
    );
    expect(
      automaticStoryboardIssues({ ...board, scenes: board.scenes.slice(0, 1) }),
    ).toContain("No explanatory visual");
    expect(
      automaticStoryboardIssues({ ...board, scenes: board.scenes.slice(0, 3) }),
    ).toEqual([]);
  });

  it("requires the actual timeline to be within the existing ten percent tolerance", () => {
    const format = board.format;
    expect(
      automaticDurationWithin(60, { format, durationInFrames: 1620 }),
    ).toBe(true);
    expect(
      automaticDurationWithin(60, { format, durationInFrames: 1980 }),
    ).toBe(true);
    expect(
      automaticDurationWithin(60, { format, durationInFrames: 1619 }),
    ).toBe(false);
    expect(
      automaticDurationWithin(60, { format, durationInFrames: 1981 }),
    ).toBe(false);
  });

  it("inserts one generation job and binds it without replacing an existing pointer", async () => {
    const query = vi
      .fn<(sql: string, values?: unknown[]) => Promise<{ rowCount: number }>>()
      .mockResolvedValue({ rowCount: 1 });
    const client = { query } as unknown as PoolClient;
    const input = JobInputSchema.parse(generation);
    const id = await enqueueAutomaticStage(client, input);
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[0]?.[1]).toEqual([
      id,
      "project",
      "revision",
      "generate-storyboard",
      JSON.stringify(input),
      1,
    ]);
    expect(query.mock.calls[2]?.[0]).toContain("generation_job_id IS NULL");
    expect(query.mock.calls[2]?.[1]).toEqual(["revision", id]);
    query
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 0 });
    await expect(enqueueAutomaticStage(client, input)).rejects.toThrow(
      "Automatic stage already exists",
    );
  });
});
