import {
  LIMITS,
  artworkSelection,
  SceneSchema,
  StoryboardSchema,
  type Scene,
  type SceneType,
  type Storyboard,
  type SceneProposalListResponse,
} from "@framepilot/schemas";

export const sceneTypes: readonly SceneType[] = [
  "typography",
  "stick-figure",
  "diagram",
  "line-chart",
  "bar-chart",
  "comparison",
  "whiteboard",
  "quote",
  "illustrated-composition",
  "artwork-sequence",
];
export function newScene(
  id: string,
  type: SceneType = "typography",
  narration = "",
  estimatedDurationSec = 5,
): Scene {
  const base = { id, narration, estimatedDurationSec };
  switch (type) {
    case "typography":
      return {
        ...base,
        type,
        props: { headline: "New scene", animation: "fade-up" },
      };
    case "stick-figure":
      return {
        ...base,
        type,
        props: {
          character: "person",
          pose: "standing",
          emotion: "neutral",
          animation: "idle",
        },
      };
    case "artwork-sequence":
      return {
        ...base,
        type,
        props: {
          version: 1,
          title: "Artwork sequence",
          introduction: "Introduce the subject",
          phases: [
            {
              phrase: "First spoken phrase",
              summary: "First subject",
              detail: "Explain the first subject",
              assets: [artworkSelection("fluent:desktop-computer", "Client")],
            },
            {
              phrase: "Second spoken phrase",
              summary: "Second subject",
              detail: "Explain the second subject",
              assets: [artworkSelection("tabler:server", "Server")],
            },
          ],
        },
      };
    case "illustrated-composition":
      return {
        ...base,
        type,
        props: {
          version: 1,
          packVersion: 1,
          title: "Illustrated story",
          layout: "character-story",
          objects: [
            { id: "person", kind: "person", label: "Person" },
            { id: "thoughts", kind: "brain", label: "Thoughts" },
          ],
          relationships: [{ from: "person", to: "thoughts" }],
        },
      };
    case "diagram":
      return {
        ...base,
        type,
        props: {
          title: "Process",
          layout: "horizontal",
          nodes: [
            { id: "node1", label: "Start" },
            { id: "node2", label: "Result" },
          ],
          edges: [{ from: "node1", to: "node2" }],
          animation: "reveal",
        },
      };
    case "line-chart":
      return {
        ...base,
        type,
        props: {
          title: "Illustrative example",
          provenance: "illustrative",
          xLabel: "Category",
          yLabel: "Value",
          values: [1, 2],
          animation: "draw-line",
        },
      };
    case "quote":
      return {
        ...base,
        type,
        props: {
          mode: "takeaway",
          text: "A concise takeaway",
          animation: "reveal",
        },
      };
    case "whiteboard":
      return {
        ...base,
        type,
        props: {
          title: "From observation to action",
          steps: [
            { label: "Observe the situation", symbol: "observe" },
            { label: "Find an idea", symbol: "idea" },
            { label: "Take action", symbol: "action" },
          ],
          animation: "draw",
        },
      };
    case "comparison":
      return {
        ...base,
        type,
        props: {
          title: "Two approaches",
          left: {
            label: "Centralized",
            detail: "One coordinating hub",
            symbol: "hub",
          },
          right: {
            label: "Distributed",
            detail: "Connected peers",
            symbol: "network",
          },
          animation: "reveal",
        },
      };
    case "bar-chart":
      return {
        ...base,
        type,
        props: {
          title: "Illustrative example",
          provenance: "illustrative",
          xLabel: "Category",
          yLabel: "Value",
          values: [1, 2],
          animation: "grow-bars",
        },
      };
  }
}
export function changeSceneType(scene: Scene, type: SceneType): Scene {
  return scene.type === type
    ? scene
    : newScene(scene.id, type, scene.narration, scene.estimatedDurationSec);
}
export function replaceScene(board: Storyboard, scene: Scene): Storyboard {
  if (!board.scenes.some((item) => item.id === scene.id))
    throw Error("Unknown scene");
  return {
    ...board,
    scenes: board.scenes.map((item) => (item.id === scene.id ? scene : item)),
  };
}
export function moveScene(
  board: Storyboard,
  id: string,
  offset: -1 | 1,
): Storyboard {
  const index = board.scenes.findIndex((scene) => scene.id === id),
    target = index + offset;
  if (index < 0 || target < 0 || target >= board.scenes.length) return board;
  const scenes = [...board.scenes];
  const [scene] = scenes.splice(index, 1);
  scenes.splice(target, 0, scene!);
  return { ...board, scenes };
}
export function insertScene(
  board: Storyboard,
  scene: Scene,
  after?: string,
): Storyboard {
  if (
    board.scenes.length >= LIMITS.maxScenes ||
    board.scenes.some((item) => item.id === scene.id)
  )
    return board;
  const index =
    after === undefined
      ? board.scenes.length
      : board.scenes.findIndex((item) => item.id === after) + 1;
  if (after !== undefined && index === 0) return board;
  const scenes = [...board.scenes];
  scenes.splice(index, 0, scene);
  return { ...board, scenes };
}
export function duplicateScene(
  board: Storyboard,
  id: string,
  newId: string,
): Storyboard {
  const scene = board.scenes.find((item) => item.id === id);
  return scene
    ? insertScene(board, { ...structuredClone(scene), id: newId }, id)
    : board;
}
export function removeScene(board: Storyboard, id: string): Storyboard {
  if (board.scenes.length <= 1) return board;
  return { ...board, scenes: board.scenes.filter((scene) => scene.id !== id) };
}
export function validateStoryboard(board: Storyboard): string[] {
  const result = StoryboardSchema.safeParse(board);
  return result.success
    ? []
    : result.error.issues.map(
        (issue) =>
          issue.path.map((part) => String(part)).join(".") +
          ": " +
          issue.message,
      );
}
export function validScene(scene: Scene) {
  return SceneSchema.safeParse(scene).success;
}

export function approvalIssues(board: Storyboard): string[] {
  return [
    ...validateStoryboard(board),
    ...board.scenes.flatMap((scene, i) =>
      scene.narration.trim()
        ? []
        : ["Scene " + (i + 1) + " requires narration before approval."],
    ),
  ];
}
export function proposalApprovalBlock(
  list: SceneProposalListResponse,
  version: number,
): string | undefined {
  if (
    list.jobs.some(
      (item) => item.job.status === "queued" || item.job.status === "running",
    )
  )
    return "Cancel or finish active scene regeneration before approval.";
  if (
    list.jobs.some(
      (item) =>
        item.proposal?.decision === "pending" &&
        item.request.expectedVersion === version,
    )
  )
    return "Accept or reject current-version proposals before approval.";
  // The server independently checks all records, including beyond the list limit.
  return undefined;
}
