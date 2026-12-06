import type { Scene, Script, Storyboard } from "@framepilot/schemas";
import { AiError } from "./types.ts";

export const DOCUMENTARY_VISUAL_PLANNING_VERSION = "fp059-visual-v1";

type TechnicalType = "typography" | "diagram" | "comparison" | "whiteboard";

// These are conservative English lexical cues, not parsed factual relations.
// Look at spoken content, not the heading or the documentary's global topic.
export function hasDirectedTransferCue(narration: string): boolean {
  const cue =
    /\b(?:send(?:s|ing)?|sent|transmit(?:s|ted|ting)?|transfer(?:s|red|ring)?|forward(?:s|ed|ing)?|route(?:s|d|ing)?|pass(?:es|ed|ing)?|deliver(?:s|ed|ing)?|return(?:s|ed|ing)?|flow(?:s|ed|ing)?|travel(?:s|ed|ing)?|move(?:s|d|ing)?|propagat(?:e|es|ed|ing))\b[^.!?;\n]{0,100}\b(?:to|into|through|from|towards?)\b|\b(?:receiv(?:e|es|ed|ing)|retriev(?:e|es|ed|ing)|read(?:s|ing)?|fetch(?:es|ed|ing)?)\b[^.!?;\n]{0,100}\bfrom\b/gi;
  // Conservative clause-level filter for explicit negation. This deliberately
  // misses some valid negated/contrasted descriptions rather than certifying
  // an animated transfer solely on a verb inside "does not send ... to".
  return narration
    .normalize("NFC")
    .replaceAll("’", "'")
    .split(/[.!?;\n]+/)
    .some(
      (clause) =>
        !/\b(?:not|never|cannot|no|without|neither|nor|[a-z]+n't)\b/i.test(
          clause,
        ) && Array.from(clause.matchAll(cue)).length > 0,
    );
}

export function documentaryTechnicalType(narration: string): TechnicalType {
  if (
    /\b(?:versus|whereas|compared (?:to|with)|in contrast|unlike|rather than|difference between|alternatives? to)\b/i.test(
      narration,
    )
  )
    return "comparison";
  if (
    hasDirectedTransferCue(narration) ||
    /\b(?:consists of|composed of|contains|connect(?:s|ed|ing)? to|depends on|linked to|part of|communicat(?:e|es|ed|ing) with|between\b[^.!?;\n]{1,70}\band)\b/i.test(
      narration,
    )
  )
    return "diagram";
  if (
    /\b(?:first\b[^.!?;\n]{0,140}\bthen|first\b[^!?]{0,200}\bnext|then|next step|finally|followed by|in this order|step by step)\b/i.test(
      narration,
    )
  )
    return "whiteboard";
  // A topic mention, vague abstraction, or single takeaway alone must not
  // force a fabricated sequence, diagram or comparison for decorative variety.
  return "typography";
}

export function selectDocumentaryTechnicalTypes(
  script: Script,
): TechnicalType[] {
  return script.segments.map((segment) =>
    documentaryTechnicalType(segment.narration),
  );
}

function normalizedLabel(value: string) {
  return value.normalize("NFC").toLowerCase().trim().replace(/\s+/g, " ");
}

function hasRepeatedLabels(labels: string[]) {
  return new Set(labels.map(normalizedLabel)).size !== labels.length;
}

export function documentaryVisualIssues(
  scene: Scene,
  format: Storyboard["format"],
): string[] {
  const issues: string[] = [];
  if (scene.type === "diagram") {
    if (!("objectVersion" in scene.props))
      return ["Use a typed semantic diagram."];
    const { props } = scene;
    const preferred =
      format.width > format.height
        ? "horizontal"
        : format.width < format.height
          ? "vertical"
          : undefined;
    if (preferred && props.layout !== preferred)
      issues.push("Use " + preferred + " layout for this video orientation.");
    if (hasRepeatedLabels(props.nodes.map((node) => node.label)))
      issues.push("Use distinct audience-facing diagram node labels.");
    if (props.animation === "flow") {
      if (!props.edges.length)
        issues.push("Flow animation requires at least one directed edge.");
      if (!hasDirectedTransferCue(scene.narration))
        issues.push(
          "Flow animation needs an explicit narrated directed transfer; use reveal for static relationships.",
        );
    }
  } else if (scene.type === "comparison") {
    if (hasRepeatedLabels([scene.props.left.label, scene.props.right.label]))
      issues.push("Comparison sides must identify distinct alternatives.");
  } else if (scene.type === "whiteboard") {
    if (hasRepeatedLabels(scene.props.steps.map((step) => step.label)))
      issues.push("Whiteboard steps must have distinct labels.");
  }
  return issues;
}

export function validateDocumentaryVisuals(board: Storyboard): void {
  for (const [index, scene] of board.scenes.entries()) {
    const issues = documentaryVisualIssues(scene, board.format);
    if (issues.length)
      throw new AiError(
        "SCHEMA_INVALID",
        "Scene " + (index + 1) + ": " + issues.join(" "),
      );
  }
}

export function summarizeDocumentaryVisuals(board: Storyboard) {
  const types: Record<string, number> = {};
  let longestSameTypeRun = 0,
    currentRun = 0;
  let previous: string | undefined;
  let flowDiagrams = 0;
  for (const scene of board.scenes) {
    types[scene.type] = (types[scene.type] ?? 0) + 1;
    currentRun = scene.type === previous ? currentRun + 1 : 1;
    longestSameTypeRun = Math.max(longestSameTypeRun, currentRun);
    previous = scene.type;
    if (scene.type === "diagram" && scene.props.animation === "flow")
      flowDiagrams++;
  }
  return {
    version: DOCUMENTARY_VISUAL_PLANNING_VERSION,
    types,
    flowDiagrams,
    longestSameTypeRun,
    semanticEquivalenceVerified: false,
    editorialApproval: false,
  };
}
