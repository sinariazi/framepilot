import { describe, it, expect } from "vitest";
import type { Scene, Storyboard } from "@framepilot/schemas";
import { newScene, approvalIssues } from "./storyboard-editor";
import { reviewStoryboard, reviewScene } from "./visual-review";

const board = (scenes: Scene[]): Storyboard => ({
  schemaVersion: 1,
  title: "Review",
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
  scenes,
});
describe("advisory visual review", () => {
  it("flags all-text boards without blocking approval or mutating drafts", () => {
    const draft = board([
      newScene("a", "typography", "Start small."),
      newScene("b", "typography", "Keep going."),
    ]);
    const before = structuredClone(draft);
    expect(reviewStoryboard(draft).map((f) => f.code)).toEqual([
      "all-typography",
    ]);
    expect(approvalIssues(draft)).toEqual([]);
    expect(draft).toEqual(before);
  });
  it("distinguishes all three provenance states", () => {
    const chart = newScene("a", "line-chart", "An example.");
    if (chart.type !== "line-chart") throw Error("Expected chart");
    for (const [provenance, code] of [
      [undefined, "chart-unspecified"],
      ["illustrative", "chart-illustrative"],
      ["creator-provided", "chart-creator"],
    ] as const) {
      expect(
        reviewScene({ ...chart, props: { ...chart.props, provenance } }),
      ).toMatchObject([{ code, sceneId: "a" }]);
    }
  });
  it("suggests a matching action only when not already selected", () => {
    const figure = newScene(
      "a",
      "stick-figure",
      "Read a few pages each evening.",
    );
    if (figure.type !== "stick-figure") throw Error("Expected figure");
    expect(reviewScene(figure).map((f) => f.code)).toEqual(["action-mismatch"]);
    expect(
      reviewScene({
        ...figure,
        props: { ...figure.props, action: "reading", pose: "sitting" },
      }),
    ).toEqual([]);
  });
  it("advises an honest fallback for a recognizable unsupported activity", () => {
    expect(
      reviewScene(newScene("a", "stick-figure", "Try swimming every day.")).map(
        (f) => f.code,
      ),
    ).toEqual(["action-unsupported"]);
  });
  it("flags disconnected components even when every node has an edge", () => {
    const diagram = newScene("a", "diagram", "Two groups.");
    if (diagram.type !== "diagram") throw Error("Expected diagram");
    const nodes = ["a", "b", "c", "d"].map((id) => ({ id, label: id }));
    const edges = [
      { from: "b", to: "a" },
      { from: "c", to: "d" },
    ];
    expect(
      reviewScene({
        ...diagram,
        props: { ...diagram.props, nodes, edges },
      }).map((f) => f.code),
    ).toEqual(["diagram-disconnected"]);
    expect(
      reviewScene({
        ...diagram,
        props: {
          ...diagram.props,
          nodes,
          edges: [...edges, { from: "c", to: "a" }],
        },
      }),
    ).toEqual([]);
  });
  it("does not treat a mixed visual plan or a one-node diagram as a failure", () => {
    const diagram = newScene("b", "diagram", "A concept.");
    if (diagram.type !== "diagram") throw Error("Expected diagram");
    expect(
      reviewStoryboard(
        board([
          newScene("a", "typography", "Intro."),
          {
            ...diagram,
            props: {
              ...diagram.props,
              nodes: [{ id: "one", label: "Concept" }],
              edges: [],
            },
          },
        ]),
      ),
    ).toEqual([]);
  });
});
