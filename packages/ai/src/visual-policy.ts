import type { Scene, Storyboard } from "@framepilot/schemas";

const groupingPolicy =
  "Supply groups: [] when none are needed. A group has id and label, optionally parentId; a node optionally has groupId. Use unique IDs for all nodes and groups, valid group references, no empty groups, no containment cycles, at most four groups and two nesting levels.";
const shortDraftGroupingPolicy =
  "Prefer flat diagrams: groups: [] and omit groupId and parentId unless grouping explains the narration. Every declared group must contain a node: set a member node groupId to that group id, or to a descendant group. A group parentId may reference only another group id, never a node id. Use unique node and group IDs, at most four groups and two nesting levels, with no dangling references or containment cycles.";

// Guidance for the currently implemented registry, not a factual verifier.
export const VISUAL_POLICY =
  "Choose the visual that explains the narration, not merely its topic. " +
  "Typography: use for a hook, short takeaway or abstract claim. " +
  "Diagram: use connected nodes for steps, causes, relationships or feedback loops; use short meaningful labels. Prefer semantic objects for technical architectures, agents and conceptual systems when the object kind conveys meaning. Use objectVersion: 1, title, layout (horizontal or vertical), nodes, groups, edges and animation (reveal or flow). Each node has id, label and kind: generic, server, database, cloud, api, user, browser, computer, queue, document, tool, memory or ai-agent. Use generic only when no specific kind fits. Prefer two to six nodes, at most eight for a generated diagram, and few connections. Titles and labels must be nonblank single-line JSON strings, never objects. Use short labels (40 characters maximum), titles up to 80 characters, and vertical layout for portrait. " +
  groupingPolicy +
  " Edges connect distinct existing node IDs with from and to; do not duplicate directed edges. Data flow cycles are allowed. Never supply coordinates, SVG, code, styles or URLs. The renderer determines geometry. Use ordinary legacy diagrams for simple abstract processes if typed objects add no meaning. " +
  "Comparison: use a title and two qualitative sides, left and right, each with a short label, detail and one symbol (hub for a central coordinating node, network for connected peers, sequence for ordered steps, cycle for repeated steps). Use reveal animation. These are schematic structures, not measured graphs. Use only a symbol that honestly represents the narration; otherwise prefer a diagram or typography. " +
  "Whiteboard: use for an ordered explanatory process with a title up to 80 characters and two to four steps. Each step has a label up to 48 characters and symbol observe (magnifier), idea (light bulb), action (arrow), or check (check mark). Use draw animation. Choose only honest matching symbols; do not imply arbitrary objects can be drawn. " +
  "Quote: for a concise original takeaway grounded in narration, use mode takeaway, text up to 220 characters, animation reveal. Never invent attributed quotations, authors or sources. Only creators can enter sourced quotations; do not generate quotation mode or attribution metadata. " +
  "Line chart: use ordered quantitative change over time. Bar chart: use quantitative comparisons. " +
  "All AI-produced charts are illustrative, not verified measurements. Never claim their data are measured facts. Prefer diagrams if numbers are not needed. " +
  "Stick figure supports standing, sitting, thinking, pointing and walking; optional action reading or computer-work requires sitting, watering, waving, presenting or celebrating requires standing; walking-cycle requires walking pose. For actions use idle or appear animation. Reading depicts a book, computer-work a laptop, watering a can and plant, waving a raised moving hand, presenting two open gesturing arms, celebrating raised moving arms, walking-cycle alternating articulated arms and legs in place (not travelling across a setting). Use waving for greeting or farewell and presenting for an explanatory gesture; neither depicts a specific object. Only presenting supports an optional presentation object with title (up to 80 characters) and points (one to three concise strings of up to 64 characters each). Use it to explain actual narration with short, relevant takeaways. Do not copy entire narration or invent facts. A label alone cannot depict other actions. " +
  "Use a diagram or honest typography fallback for unsupported actions. Avoid decorative variety that contradicts the narration.";

// Keep the legacy policy unchanged for documentary and scene-proposal paths.
export const SHORT_DRAFT_VISUAL_POLICY = VISUAL_POLICY.replace(
  groupingPolicy,
  shortDraftGroupingPolicy,
);

// Deliberately narrow heuristic: flag all-text explanations of recognizable
// processes/examples, never require arbitrary charts or a minimum type count.
export function visualQuality(board: Storyboard) {
  const allText = board.scenes.every((scene) => scene.type === "typography");
  const hasOpportunity = board.scenes.some((scene) =>
    /\b(?:steps?|process|feedback|cycle|compound(?:ing)?|interest|compare|comparison|for example|first|then|next)\b/i.test(
      scene.narration,
    ),
  );
  return {
    distance: allText && hasOpportunity ? 1 : 0,
    feedback:
      "The plan uses only typography despite a possible process or example. Where meaningful, use a connected diagram or a clearly illustrative quantitative visual. Do not change narration, invent data, or force a visual that misrepresents the content.",
  };
}

// The model cannot attest that numbers originate from a trusted creator.
export function labelGeneratedChart(scene: Scene): Scene {
  if (scene.type !== "line-chart" && scene.type !== "bar-chart") return scene;
  return { ...scene, props: { ...scene.props, provenance: "illustrative" } };
}
