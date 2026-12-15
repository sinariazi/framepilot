import {
  architectureArtworkForDiagram,
  standardTechnicalArtworkRequired,
  recommendedPlainConceptualDiagrams,
  productionVisualIssue,
  visualSourceForScene,
  type CreativeBrief,
  type Scene,
  type Storyboard,
  type VisualSource,
} from "@framepilot/schemas";
import { standardArtworkPlannerVocabulary } from "./model-diagram-schema.ts";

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

const plainConceptualDiagramInstructions =
  "Diagram: use a plain conceptual diagram for abstract concepts, causes, choices and feedback loops. Supply only title, layout (horizontal, vertical or radial), nodes (each with id and label only), edges (from and to), and animation (reveal or flow). Use two to six short meaningful labels; every edge must reference distinct existing node IDs and directed pairs must be unique. For a feedback loop a radial layout is allowed. Do not output objectVersion, kind, groups, groupId, coordinates, SVG, styles, or URLs. A concept label is text, not an illustrated asset. Use the existing illustrated-composition or stick-figure contract for actual supported people and objects. ";

const cartoonPolicy =
  "Psychology cartoon v1: use only illustrated-composition, version 1, packVersion 1, layout character-story. Each scene is a meaningful vignette featuring the same person (id protagonist, label Person) with explicit matching person appearance. Use expression neutral, happy, sad, confused or determined and pose neutral, thinking, pointing, explaining or concerned. Choose one explicit cartoonStage: portrait for general explanation, desk-pause for a narrated moment of sitting at a work desk, desk-phone for a narrated phone distraction, desk-work for narrated laptop work. Desk stages visibly include a desk, laptop and phone; do not select them for unrelated situations. Use only one or two supporting brain (symbolic thoughts), clock (time) or browser (screen) objects, with truthful short labels and stable IDs. For every new scene set cartoonWorld explicitly: character-studio for portrait, otherwise sunset-study-v1, reading-room-v1 or rainy-cafe-v1 for desk scenes. Keep the environment stable across a continuing situation. The full-frame room and the recurring study character are already implemented; never invent another setting. Supporting symbols appear as small thought/context inserts, not separate diagram panels. Do not invent other props or use server artwork. Each relationship goes from protagonist to its supporting object, in object order. Titles are concise and grounded in narration. Do not invent speech, diagnoses, data or unsupported actions. Vary stage and emotion when narration warrants it; never force a desk action. Measured appearance and emphasis are planned later; do not add timing, coordinates or SVG.";

export function storyboardVisualPolicy(
  brief: CreativeBrief,
  shortDraft: boolean,
): string {
  if (brief.visualStyle === "psychology-cartoon-v1") return cartoonPolicy;
  const policy = shortDraft ? SHORT_DRAFT_VISUAL_POLICY : VISUAL_POLICY;
  if (!recommendedPlainConceptualDiagrams(brief)) return policy;
  return policy.replace(
    /Diagram: use connected nodes[\s\S]*?(?=Comparison:)/,
    plainConceptualDiagramInstructions,
  );
}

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

export const VISUAL_SOURCE_POLICY_VERSION = "visual-sources-v1";

const sourceInstructions: Record<VisualSource, string> = {
  "technical-artwork":
    "Use diagram with objectVersion: 1, flat groups: [], and two to four nodes whose roles are supported by the standard artwork resolver. Examples when accurate: Load Balancer (api), Server 1 (server), Browser (browser), API Gateway (api), Database (database). Use consistent node IDs, labels, order, directed edges and layout across related scenes. Keep a failed component in the same graph rather than renaming or removing it merely to depict failure; measured state cues show failure, recovery and traffic changes. If narration explicitly describes scaling, replacement or removal, change only those nodes or edges at a scene boundary; preserve shared IDs, labels, kinds, artwork roles, relative order and layout. Never reuse a removed ID for a different object. New unrelated mechanisms use distinct IDs. For a self-contained request example, include the existing exact directed paths for each actually narrated request and response, queue publish and worker pickup, or cache lookup and result. Keep a complete example in one scene when its spoken explanation naturally fits; never split or merge scenes merely to force a renderer, invent reverse edges, or reset identities across related scenes. Do not invent vendor identities or use arbitrary labels as if artwork exists.",
  characters:
    "Use stick-figure with the supported character, pose, emotion and action contract. Reuse the same character for related scenes. Supported props appear through existing actions such as reading and computer-work, not arbitrary new artwork.",
  "illustrated-storytelling":
    "Use illustrated-composition with version: 1 and packVersion: 1. Available objects are person, brain, clock, browser, server. Use two to four objects with stable short IDs and concise labels. Layout character-story requires a single person first and a relationship from that person to each other object; cause-effect requires consecutive links; comparison requires exactly two objects and no links. Reuse object identities and order across related scenes. Person appearance supports expression neutral, happy, sad, confused, determined and pose neutral, thinking, pointing, explaining, concerned. Browser states idle, loading, loaded, error; server idle, processing, completed, error; brain neutral, active, overloaded; clock idle, running. Appearance kind must match the object kind. Depict only the narrated situation; never imply that a symbolic brain state is measured. Measured caption-driven appearance and motion will be planned separately. Specify initial appearances only when necessary to establish or reset a state. For consecutive scenes continuing the same situation with identical object IDs, kinds, labels, layout and order, omit appearance to inherit the last measured state. Explicit appearances reset state. Use distinct object IDs for a different situation. Do not prescribe future actions in the initial appearance.",
  diagrams:
    "Use diagram for abstract concepts and mechanisms without standard architecture artwork. Prefer legacy diagrams for conceptual relations; semantic diagrams are allowed when they do not require or resolve to standard artwork.",
  charts:
    "Use line-chart or bar-chart only for meaningful illustrative data. Do not invent factual statistics. Chart values require human review before automatic export.",
  whiteboard:
    "Use whiteboard or comparison for genuinely explanatory processes or qualitative comparisons.",
  typography:
    "Use typography or an original quote in takeaway mode for readable text, without fabricated attribution.",
};

export function visualSourceInstructions(brief: CreativeBrief): string {
  if (brief.visualStyle === "psychology-cartoon-v1")
    return "The selected immutable cartoon style is mandatory for every scene; use only the staged illustrated contract above.";
  if (standardTechnicalArtworkRequired(brief))
    return (
      "MANDATORY standard technical artwork. Every scene, including the opening and closing, must use a flat typed diagram with two to four real architecture roles resolved from the existing catalog. No typography-only, whiteboard, comparison, stick figure, generic cube, magnifier, wrench or substitute glyph. Choose only exact label/kind pairs from the following existing catalog vocabulary: " +
      standardArtworkPlannerVocabulary +
      ". Use vendor names only when the narration actually specifies that product; otherwise use the correct vendor-neutral role. If the narration describes a concept without its own icon, explain the concept in the diagram title using only the actual participating architecture roles; do not invent a concept node or mislabel a product. Reuse object identities across scenes, vary narrated states and traffic, not decorative icons. Never invent or mislabel an asset to force a match. " +
      sourceInstructions["technical-artwork"]
    );
  if (!brief.visualSources) return "";
  return [
    "Explicit visual source selection overrides the default variety and fallback guidance above.",
    "Allowed visual sources: " + brief.visualSources.join(", ") + ".",
    ...brief.visualSources.map(
      (source) =>
        source +
        ": " +
        (source === "diagrams" && recommendedPlainConceptualDiagrams(brief)
          ? plainConceptualDiagramInstructions
          : sourceInstructions[source]),
    ),
    "For consecutive scenes continuing the same mechanism, keep object IDs, kinds, ordering and layout stable. If the roster changes, retain the identity of shared objects. Use new IDs for different entities; do not rename a shared actor merely to change its state. Let later measured choreography express state changes.",
    "Every scene must use one of the selected families. Not all selected families must appear. Typography-only scenes are allowed only if typography was selected; captions remain independent. Do not invent unsupported visuals or use unselected families as fallback.",
  ].join(" ");
}

// Preserve the existing exported classifier name for callers.
export const initialVisualSource = visualSourceForScene;

export function initialVisualSourceIssue(
  board: Storyboard,
  brief: CreativeBrief,
): string | undefined {
  if (
    brief.visualStyle === "psychology-cartoon-v1" &&
    board.scenes.some(
      (scene) =>
        scene.type !== "illustrated-composition" || !scene.props.cartoonWorld,
    )
  )
    return "New cartoon plans require explicit cartoonWorld for every staged scene.";

  if (!brief.visualSources && !standardTechnicalArtworkRequired(brief))
    return board.scenes.some(
      (scene) => scene.type === "illustrated-composition",
    )
      ? "Illustrated storytelling requires explicit visual source selection. Use the existing supported default visual families."
      : undefined;
  return (
    productionVisualIssue(
      brief,
      board.scenes.map((scene) => ({ scene })),
    ) ?? initialContinuityIssue(board)
  );
}

// A narrow structural guarantee, not a judgment of semantic continuity.
// Only consecutive supported compositions with shared IDs are compared.
// A deliberately different scene or changing roster remains legal.
export function initialContinuityIssue(board: Storyboard): string | undefined {
  function roster(scene: Scene) {
    if (scene.type === "illustrated-composition")
      return {
        family: "illustrated-composition",
        layout: scene.props.layout,
        objects: scene.props.objects.map(({ id, kind }) => ({ id, kind })),
      };
    if (
      scene.type === "diagram" &&
      "objectVersion" in scene.props &&
      architectureArtworkForDiagram(scene.props, 2)
    )
      return {
        family: "technical-artwork",
        layout: scene.props.layout,
        objects: scene.props.nodes.map(({ id, kind }) => ({ id, kind })),
      };
    return undefined;
  }
  for (let i = 1; i < board.scenes.length; i++) {
    const before = roster(board.scenes[i - 1]!);
    const after = roster(board.scenes[i]!);
    if (!before || !after || before.family !== after.family) continue;
    const previous = new Map(
      before.objects.map((object) => [object.id, object.kind]),
    );
    const shared = after.objects.filter((object) => previous.has(object.id));
    if (shared.some((object) => previous.get(object.id) !== object.kind))
      return (
        "Visual continuity at scene " +
        (i + 1) +
        ": a shared object ID changed kind. Preserve the existing kind or use a new ID for a different object."
      );
    if (
      shared.length === before.objects.length &&
      shared.length === after.objects.length &&
      (before.layout !== after.layout ||
        before.objects.some(
          (object, index) => object.id !== after.objects[index]!.id,
        ))
    )
      return (
        "Visual continuity at scene " +
        (i + 1) +
        ": the same object roster changed order or layout. Keep the existing composition and use meaningful state changes instead."
      );
  }
  return undefined;
}
