import { describe, expect, it } from "vitest";
import {
  CreateNativeVideoRequestSchema,
  AuthoredStoryboardRecordSchema,
  DOCUMENTARY_PACING_PROFILE_ID,
  standardTechnicalArtworkIssue,
} from "./index.ts";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v1.json" with { type: "json" };

describe("externally authored technical documentary", () => {
  it("imports the complete original authored film with exact production constraints", () => {
    const request = CreateNativeVideoRequestSchema.parse(film);
    const board = request.authoredStoryboard!;
    expect(board.scenes).toHaveLength(48);
    expect(
      board.scenes.reduce(
        (sum, scene) => sum + Math.round(scene.estimatedDurationSec * 10),
        0,
      ),
    ).toBe(9000);
    expect(
      standardTechnicalArtworkIssue(board.scenes.map((scene) => ({ scene }))),
    ).toBeUndefined();
    const words = board.scenes.reduce(
      (sum, scene) =>
        sum +
        Array.from(
          new Intl.Segmenter("en", { granularity: "word" }).segment(
            scene.narration,
          ),
        ).filter((word) => word.isWordLike).length,
      0,
    );
    expect(words).toBe(2564);
    expect(
      board.scenes.filter(
        (scene) => scene.type === "diagram" && scene.queueExample,
      ),
    ).toHaveLength(1);
    expect(
      board.scenes.filter(
        (scene) =>
          scene.type === "diagram" && scene.visualIntent === "conceptual-v1",
      ),
    ).toHaveLength(38);
    for (const scene of board.scenes) {
      expect(scene.type).toBe("diagram");
      if (scene.type !== "diagram" || !("objectVersion" in scene.props))
        throw new Error("Expected semantic artwork");
      const { nodes, edges } = scene.props;
      const seen = new Set([nodes[0]!.id]);
      for (let i = 0; i < nodes.length; i++) {
        for (const edge of edges) {
          if (seen.has(edge.from)) seen.add(edge.to);
          if (seen.has(edge.to)) seen.add(edge.from);
        }
      }
      expect(seen.size).toBe(nodes.length);
    }
  });

  it("retains normal native creation and rejects invalid import combinations", () => {
    const { authoredStoryboard, ...ordinary } = film;
    expect(CreateNativeVideoRequestSchema.safeParse(ordinary).success).toBe(
      true,
    );
    for (const input of [
      { ...film, automaticPrivateExport: true },
      {
        ...film,
        authoredStoryboard: { ...authoredStoryboard, themeId: "different" },
      },
      {
        ...film,
        authoredStoryboard: {
          ...authoredStoryboard,
          scenes: authoredStoryboard.scenes.slice(1),
        },
      },
      {
        ...film,
        authoredStoryboard: {
          ...authoredStoryboard,
          scenes: [
            { ...authoredStoryboard.scenes[0], narration: " " },
            ...authoredStoryboard.scenes.slice(1),
          ],
        },
      },
      {
        ...film,
        authoredStoryboard: {
          ...authoredStoryboard,
          scenes: [
            {
              ...authoredStoryboard.scenes[0],
              props: {
                ...authoredStoryboard.scenes[0]!.props,
                nodes: authoredStoryboard.scenes[0]!.props.nodes.map(
                  (node) => ({ ...node, label: "Unrecognized role" }),
                ),
              },
            },
            ...authoredStoryboard.scenes.slice(1),
          ],
        },
      },
    ])
      expect(CreateNativeVideoRequestSchema.safeParse(input).success).toBe(
        false,
      );
  });

  it("keeps authored receipts separate from inference and rejects extra grant fields", () => {
    const receipt = {
      kind: "externally-authored-storyboard",
      version: 1,
      storyboardSha256: "a".repeat(64),
      pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
    };
    expect(AuthoredStoryboardRecordSchema.safeParse(receipt).success).toBe(
      true,
    );
    expect(
      AuthoredStoryboardRecordSchema.safeParse({ ...receipt, budgetNanoUsd: 1 })
        .success,
    ).toBe(false);
    expect(
      AuthoredStoryboardRecordSchema.safeParse({
        ...receipt,
        storyboardSha256: "wrong",
      }).success,
    ).toBe(false);
  });
});
