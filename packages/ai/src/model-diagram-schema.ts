import { z } from "zod";
import {
  DIAGRAM_OBJECT_LIMITS,
  DiagramObjectGroupSchema,
  DiagramObjectNodeSchema,
  LegacyDiagramPropsSchema,
  ObjectDiagramPropsWireSchema,
} from "@framepilot/schemas";

// Some local structured-output grammars cannot represent the intersection
// of multiple regex constraints on one string. Keep simple string bounds
// in the provider grammar; the original strict schema validates the result.
const label = z.string().min(1).max(DIAGRAM_OBJECT_LIMITS.maxLabelChars);

export const ModelObjectDiagramPropsSchema = ObjectDiagramPropsWireSchema.omit({
  transportPresentation: true,
  artworkPresentation: true,
}).extend({
  title: z.string().min(1).max(DIAGRAM_OBJECT_LIMITS.maxTitleChars),
  nodes: z
    .array(DiagramObjectNodeSchema.extend({ label }))
    .min(1)
    .max(DIAGRAM_OBJECT_LIMITS.maxNodes),
  groups: z
    .array(DiagramObjectGroupSchema.extend({ label }))
    .max(DIAGRAM_OBJECT_LIMITS.maxGroups),
});

export const ModelDiagramPropsSchema = z.union([
  LegacyDiagramPropsSchema,
  ModelObjectDiagramPropsSchema,
]);
