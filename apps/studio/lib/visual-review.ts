import type { FigureAction, Scene, Storyboard } from "@framepilot/schemas";

export type VisualReviewFinding = {
  code:
    | "all-typography"
    | "text-heavy-documentary"
    | "long-repeated-visual-run"
    | "chart-unspecified"
    | "chart-illustrative"
    | "chart-creator"
    | "action-mismatch"
    | "action-unsupported"
    | "diagram-disconnected";
  sceneId?: string;
  message: string;
};

const actionHints: readonly [FigureAction, RegExp][] = [
  [
    "reading",
    /\b(?:read(?:ing)? (?:a |the |some )?(?:book|pages?)|read a few pages|reading books)\b/i,
  ],
  [
    "watering",
    /\b(?:water(?:ing)? (?:a |the |your )?(?:plant|plants|flowers))\b/i,
  ],
  [
    "computer-work",
    /\b(?:typ(?:e|ing) (?:on |at )?(?:a |the |your )?(?:computer|laptop|keyboard)|work(?:ing)? (?:on|at) (?:a |the |your )?(?:computer|laptop))\b/i,
  ],
];

// These narrow English hints are editorial prompts, not semantic or factual verification.
export function reviewScene(scene: Scene): VisualReviewFinding[] {
  const findings: VisualReviewFinding[] = [];
  const add = (code: VisualReviewFinding["code"], message: string) =>
    findings.push({ code, sceneId: scene.id, message });
  if (scene.type === "line-chart" || scene.type === "bar-chart") {
    switch (scene.props.provenance) {
      case "illustrative":
        add(
          "chart-illustrative",
          "Illustrative data: check that the chart and narration describe an example rather than measured facts.",
        );
        break;
      case "creator-provided":
        add(
          "chart-creator",
          "Creator-provided data: check the source, units and numerical claims. FramePilot does not verify them.",
        );
        break;
      default:
        add(
          "chart-unspecified",
          "Chart provenance is unspecified. Review the values and select a provenance in the editor before publishing.",
        );
    }
  }
  if (scene.type === "stick-figure") {
    const mentioned = actionHints.filter(([, pattern]) =>
      pattern.test(scene.narration),
    );
    if (
      mentioned.length &&
      !mentioned.some(([action]) => action === scene.props.action)
    ) {
      add(
        "action-mismatch",
        "Narration may describe " +
          mentioned
            .map(([action]) => action.replaceAll("-", " "))
            .join(" or ") +
          ". Consider the matching character action if it fits the story.",
      );
    }
    if (
      /\b(?:rid(?:e|ing) (?:a |the )?bicycle|cook(?:ing)? (?:a |the )?meal|swim(?:ming)?|driv(?:e|ing) (?:a |the )?car)\b/i.test(
        scene.narration,
      )
    ) {
      add(
        "action-unsupported",
        "Narration may describe an activity outside the character registry. Consider a diagram or typography rather than a misleading pose.",
      );
    }
  }
  if (scene.type === "diagram" && scene.props.nodes.length > 1) {
    // Weak connectivity: direction does not determine whether a node is isolated.
    const ids = new Set(scene.props.nodes.map((node) => node.id));
    const visited = new Set([scene.props.nodes[0]!.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const { from, to } of scene.props.edges) {
        if (!ids.has(from) || !ids.has(to)) continue;
        if (visited.has(from) !== visited.has(to)) {
          visited.add(from);
          visited.add(to);
          changed = true;
        }
      }
    }
    if (visited.size !== ids.size)
      add(
        "diagram-disconnected",
        "Some diagram nodes are disconnected. Check whether the missing relationships are intentional.",
      );
  }
  return findings;
}

export function reviewStoryboard(board: Storyboard): VisualReviewFinding[] {
  const findings: VisualReviewFinding[] = [];
  if (
    board.scenes.length > 1 &&
    board.scenes.every((scene) => scene.type === "typography")
  )
    findings.push({
      code: "all-typography",
      message:
        "All scenes use typography. Consider diagrams, charts or character actions where they would explain the narration better.",
    });
  // Editorial heuristics, not quality scores or an approval blocker.
  // Time-weighted review catches long text slides that scene counts miss.
  const total = board.scenes.reduce(
    (sum, scene) => sum + scene.estimatedDurationSec,
    0,
  );
  if (total >= 120 && board.scenes.length >= 8) {
    const textSeconds = board.scenes
      .filter((scene) => scene.type === "typography" || scene.type === "quote")
      .reduce((sum, scene) => sum + scene.estimatedDurationSec, 0);
    const percent = Math.round((100 * textSeconds) / total);
    if (
      textSeconds / total > 0.4 &&
      !findings.some((f) => f.code === "all-typography")
    )
      findings.push({
        code: "text-heavy-documentary",
        message:
          percent +
          "% of planned runtime uses text-led scenes. Review explanatory visuals; changing a scene type alone does not establish semantic accuracy or motion.",
      });
    let runStart = 0;
    for (let i = 1; i <= board.scenes.length; i++) {
      if (board.scenes[i]?.type === board.scenes[runStart]?.type) continue;
      const run = board.scenes.slice(runStart, i);
      const seconds = run.reduce(
        (sum, scene) => sum + scene.estimatedDurationSec,
        0,
      );
      if (run.length >= 3 && seconds >= 45)
        findings.push({
          code: "long-repeated-visual-run",
          sceneId: run[0]!.id,
          message:
            run.length +
            " consecutive " +
            run[0]!.type +
            " scenes over " +
            Math.round(seconds) +
            " planned seconds. Review visual pacing and meaningful changes, not decorative cuts.",
        });
      runStart = i;
    }
  }
  return [...findings, ...board.scenes.flatMap(reviewScene)];
}
