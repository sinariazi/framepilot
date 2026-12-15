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
  ["queue", ["Message Queue", "Amazon SQS", "Amazon SNS"]],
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

export const standardRoutePairs = [
  ["oneToTwo", 0, 1],
  ["oneToThree", 0, 2],
  ["oneToFour", 0, 3],
  ["twoToOne", 1, 0],
  ["twoToThree", 1, 2],
  ["twoToFour", 1, 3],
  ["threeToOne", 2, 0],
  ["threeToTwo", 2, 1],
  ["threeToFour", 2, 3],
  ["fourToOne", 3, 0],
  ["fourToTwo", 3, 1],
  ["fourToThree", 3, 2],
] as const;
export const StandardRouteSlotSchema = z.strictObject({
  oneToTwo: z.boolean(),
  oneToThree: z.boolean(),
  oneToFour: z.boolean(),
  twoToOne: z.boolean(),
  twoToThree: z.boolean(),
  twoToFour: z.boolean(),
  threeToOne: z.boolean(),
  threeToTwo: z.boolean(),
  threeToFour: z.boolean(),
  fourToOne: z.boolean(),
  fourToTwo: z.boolean(),
  fourToThree: z.boolean(),
});

type StandardRouteSlots = z.infer<typeof StandardRouteSlotSchema>;

// The model selects each directed relationship, never endpoint strings.
// Each key occurs exactly once; there is no self-edge key. Absent-slot
// relationships are rejected, not silently dropped or filled.
export function compileStandardRouteSlots(
  nodes: readonly { id: string }[],
  routes: StandardRouteSlots,
) {
  if (new Set(nodes.map((node) => node.id)).size !== nodes.length)
    throw Error("Duplicate architecture node identity.");
  if (
    standardRoutePairs.some(
      ([key, from, to]) =>
        routes[key] && (from >= nodes.length || to >= nodes.length),
    )
  )
    throw Error("A selected route references an unused actor slot.");
  return standardRoutePairs
    .filter(([key]) => routes[key])
    .map(([, from, to]) => ({
      from: nodes[from]!.id,
      to: nodes[to]!.id,
    }));
}

// Separate wire contract; persisted SceneSchema and the ordinary provider
// grammar remain unchanged. Literal false makes nonexistent actor slots
// unavailable to the structured-output model.
const baseSlots = ModelStandardArtworkDiagramPropsSchema.omit({ edges: true });
export const ModelStandardArtworkSlotPropsSchema = z.union([
  baseSlots.extend({
    nodes: baseSlots.shape.nodes.length(2),
    routes: StandardRouteSlotSchema.extend({
      oneToThree: z.literal(false),
      oneToFour: z.literal(false),
      twoToThree: z.literal(false),
      twoToFour: z.literal(false),
      threeToOne: z.literal(false),
      threeToTwo: z.literal(false),
      threeToFour: z.literal(false),
      fourToOne: z.literal(false),
      fourToTwo: z.literal(false),
      fourToThree: z.literal(false),
    }),
  }),
  baseSlots.extend({
    nodes: baseSlots.shape.nodes.length(3),
    routes: StandardRouteSlotSchema.extend({
      oneToFour: z.literal(false),
      twoToFour: z.literal(false),
      threeToFour: z.literal(false),
      fourToOne: z.literal(false),
      fourToTwo: z.literal(false),
      fourToThree: z.literal(false),
    }),
  }),
  baseSlots.extend({
    nodes: baseSlots.shape.nodes.length(4),
    routes: StandardRouteSlotSchema,
  }),
]);
