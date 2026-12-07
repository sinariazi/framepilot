import { DOCUMENTARY_PACING_MARKER } from "@framepilot/ai";
import {
  MODULAR_DOCUMENTARY_ENGINE,
  type VideoManifest,
} from "@framepilot/schemas";
import { WorkflowError } from "@framepilot/storage";
import { partitionModularManifest } from "../../cli/src/modular-render.ts";
import {
  requiresCalibratedSpeech,
  type PacingSource,
} from "./documentary-pacing.ts";

export const modularRenderProvenance =
  MODULAR_DOCUMENTARY_ENGINE + "/" + DOCUMENTARY_PACING_MARKER;

// Only durable generation provenance selects the renderer. Scene IDs alone
// cannot activate it. A marked revision never silently falls back.
export function workflowRenderMode(
  source: PacingSource,
  manifest: VideoManifest,
  enabled = process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY === "1",
): "standard" | "modular" {
  const result = source.generationResult as
    { policy?: unknown } | null | undefined;
  const marked =
    source.promptVersion?.split("/")[0] === MODULAR_DOCUMENTARY_ENGINE;
  if (!marked && result?.policy !== MODULAR_DOCUMENTARY_ENGINE)
    return "standard";
  if (
    source.promptVersion !== modularRenderProvenance ||
    !requiresCalibratedSpeech(source) ||
    (result != null && result.policy !== MODULAR_DOCUMENTARY_ENGINE)
  )
    throw new WorkflowError("Modular render provenance mismatch.");
  if (!enabled)
    throw new WorkflowError("Modular documentary rendering is disabled.");
  try {
    partitionModularManifest(manifest);
  } catch {
    throw new WorkflowError(
      "Modular frozen snapshot episode layout is invalid.",
    );
  }
  return "modular";
}
