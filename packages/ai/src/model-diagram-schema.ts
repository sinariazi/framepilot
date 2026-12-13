import { z } from "zod";
import {
  DIAGRAM_OBJECT_LIMITS,
  architectureArtworkForDiagram,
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

// A compact planner vocabulary of canonical, existing resolver roles. It is
// not an independent asset registry. The resolver remains authoritative and
// every offered pair is checked against the exact version-2 binding.
const plannerRoles = [
  [
    "api",
    [
      "API",
      "Gateway",
      "API Gateway",
      "Request Gateway",
      "Circuit Breaker",
      "Load Balancer",
      "Amazon API Gateway",
    ],
  ],
  [
    "server",
    [
      "Server",
      "Server 1",
      "Server 2",
      "Server 3",
      "Server 4",
      "Backend Service",
      "Upstream Service",
      "Downstream Service",
      "External Service",
      "Remote Service",
      "Target Service",
      "Protected Service",
      "Inventory Service",
      "Order Service",
      "Payment Service",
      "Authentication Service",
      "Notification Service",
      "Search Service",
      "Product Service",
      "Profile Service",
      "Catalog Service",
      "Cache",
      "Worker",
      "Notification Worker",
      "Inventory Worker",
      "Order Worker",
      "AWS Lambda",
      "Amazon EC2",
      "Kubernetes Service",
      "Kubernetes Pod",
    ],
  ],
  ["browser", ["Browser"]],
  ["computer", ["Desktop Client", "Client"]],
  ["database", ["Database", "Data Store", "Amazon DynamoDB", "Amazon S3"]],
  ["queue", ["Amazon SQS", "Amazon SNS"]],
  ["cloud", ["Amazon EKS", "Amazon ECS"]],
  ["tool", ["Amazon CloudWatch"]],
] as const;

export const standardArtworkPlannerVocabulary = plannerRoles
  .map(([kind, labels]) => kind + ": " + labels.join(", "))
  .join("; ");

// The same catalog vocabulary, without model-authored technical IDs.
// The execution authoring adapter assigns new scene-local identities only
// to the separate example explicitly chosen by the model.
export const ModelStandardArtworkRoleSchema = z.union(
  plannerRoles.map(([kind, labels]) =>
    z.strictObject({ kind: z.literal(kind), label: z.enum(labels) }),
  ),
);

const artworkNodes = plannerRoles.map(([kind, labels]) => {
  for (const label of labels) {
    const node = { id: "role", kind, label };
    if (
      !architectureArtworkForDiagram(
        {
          nodes: [node, { ...node, id: "other" }],
          groups: [],
        },
        2,
      )
    )
      throw new Error("Unsupported standard artwork planner role: " + label);
  }
  return DiagramObjectNodeSchema.omit({ groupId: true }).extend({
    kind: z.literal(kind),
    label: z.enum(labels),
  });
});

export const ModelStandardArtworkDiagramPropsSchema =
  ModelObjectDiagramPropsSchema.extend({
    nodes: z.array(z.union(artworkNodes)).min(2).max(4),
    groups: ModelObjectDiagramPropsSchema.shape.groups.max(0),
  });
