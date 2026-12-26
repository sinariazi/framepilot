import { z } from "zod";
import { IdSchema, hasDuplicateIds } from "./primitives.ts";
import { AuthoredCharacterActionsV1Schema } from "./authored-character-actions.ts";

// Versioned, original renderer-owned pack. Never reinterpret v1 asset IDs.
export const ILLUSTRATED_ASSET_KINDS_V1 = [
  "browser",
  "server",
  "brain",
  "clock",
  "person",
] as const;

export const IllustratedAssetKindV1Schema = z.enum(ILLUSTRATED_ASSET_KINDS_V1);
export type IllustratedAssetKindV1 = z.infer<
  typeof IllustratedAssetKindV1Schema
>;

export const ILLUSTRATED_LAYOUTS_V1 = [
  "comparison",
  "cause-effect",
  "character-story",
] as const;

// Explicit scene-level staging. Not inferred from labels or topic.
export const CartoonStageV1Schema = z.enum([
  "portrait",
  "desk-pause",
  "desk-phone",
  "desk-work",
]);
// Explicit new environment selection. Absent preserves the earlier staged
// renderer and all historical composition identities.
export const CartoonWorldV2Schema = z.enum([
  "character-studio",
  "sunset-study-v1",
  "reading-room-v1",
  "rainy-cafe-v1",
]);
// Original illustration-led essay pack. Optional on retained compositions.
export const StorybookSceneV1Schema = z.strictObject({
  version: z.literal(1),
  artworkStyle: z.literal("rough-illustration-v1").optional(),
  direction: z
    .strictObject({
      version: z.literal(1),
      heading: z.enum(["title", "none"]),
      framing: z.enum(["wide", "medium"]),
      editorial: z.literal(true).optional(),
      motionStyle: z
        .enum(["articulated-editorial-v1", "directed-editorial-v1"])
        .optional(),
      finish: z.literal("layered-editorial").optional(),
      narrativeVisual: z
        .enum(["evidence", "loop", "choice", "experiment"])
        .optional(),
      distinctCast: z.literal(true).optional(),
      compositionPlan: z
        .strictObject({
          environment: z.enum([
            "bedroom",
            "kitchen",
            "study",
            "garden",
            "courtroom",
            "paper",
          ]),
          lighting: z.enum(["night", "day"]).optional(),
          coordinated: z.literal(true).optional(),
          activeActorId: IdSchema.optional(),
          performance: z
            .strictObject({
              facing: z.enum([
                "front",
                "left",
                "right",
                "three-quarter-left",
                "three-quarter-right",
              ]),
              posture: z.enum([
                "standing",
                "leaning",
                "sitting",
                "sleeping",
                "reaching",
              ]),
              camera: z.enum(["wide", "medium", "tracking"]),
              interaction: z
                .enum([
                  "reading",
                  "typing",
                  "drinking",
                  "writing",
                  "phone",
                  "pickup",
                ])
                .optional(),
            })
            .optional(),
          activity: z
            .enum([
              "phone",
              "thinking",
              "writing",
              "walking",
              "cooking",
              "resting",
            ])
            .optional(),
          cast: z
            .array(
              z.strictObject({
                id: IdSchema,
                anatomy: z.enum(["slender", "broad", "round"]),
                glasses: z.boolean(),
              }),
            )
            .min(1)
            .max(4),
          objects: z
            .array(
              z.strictObject({
                id: IdSchema,
                kind: z.enum([
                  "clock",
                  "message",
                  "document",
                  "onions",
                  "lamp",
                ]),
                x: z.number().min(0).max(1000),
                y: z.number().min(0).max(500),
                text: z.string().min(1).max(64),
                after: z.string().min(1).max(64).optional(),
                drafts: z.array(z.string().min(1).max(64)).length(3).optional(),
              }),
            )
            .max(8),
          conceptLabels: z
            .array(z.string().min(1).max(40))
            .length(4)
            .optional(),
        })
        .optional(),
      shot: z
        .enum(["phone", "kitchen", "thoughts", "writing", "walk"])
        .optional(),
      cutActionId: IdSchema.optional(),
      prop: z
        .strictObject({
          kind: z.enum(["phone", "notebook", "clock"]),
          revealActionId: IdSchema,
        })
        .optional(),
    })
    .optional(),
  setting: z.enum(["paper", "garden", "room", "night"]),
  composition: z.enum([
    "solo",
    "conversation",
    "group",
    "journey",
    "obstacle",
    "reflection",
  ]),
});
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]+$/)
    .regex(/\S/);

export const IllustratedPersonAppearanceV1Schema = z.strictObject({
  kind: z.literal("person"),
  expression: z.enum(["neutral", "happy", "sad", "confused", "determined"]),
  pose: z.enum(["neutral", "thinking", "pointing", "explaining", "concerned"]),
});

export const IllustratedAssetAppearanceV1Schema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("browser"),
    state: z.enum(["idle", "loading", "loaded", "error"]),
  }),
  z.strictObject({
    kind: z.literal("server"),
    state: z.enum(["idle", "processing", "completed", "error"]),
  }),
  z.strictObject({
    kind: z.literal("brain"),
    state: z.enum(["neutral", "active", "overloaded"]),
  }),
  z.strictObject({
    kind: z.literal("clock"),
    state: z.enum(["idle", "running"]),
  }),
  IllustratedPersonAppearanceV1Schema,
]);

export type IllustratedAssetAppearanceV1 = z.infer<
  typeof IllustratedAssetAppearanceV1Schema
>;

export const IllustratedObjectV1Schema = z.strictObject({
  id: IdSchema,
  kind: IllustratedAssetKindV1Schema,
  label: text(24),
  appearance: IllustratedAssetAppearanceV1Schema.optional(),
});

const RelationshipV1Schema = z.strictObject({
  from: IdSchema,
  to: IdSchema,
});

// Versioned reusable composition contract. The normal scene registry now
// consumes it directly; provider exposure is explicit visual-source opt-in.
// Caption-driven choreography remains a separate contract.
export const IllustratedCompositionV1Schema = z
  .strictObject({
    version: z.literal(1),
    packVersion: z.literal(1),
    title: text(80),
    layout: z.enum(ILLUSTRATED_LAYOUTS_V1),
    cartoonStage: CartoonStageV1Schema.optional(),
    cartoonWorld: CartoonWorldV2Schema.optional(),
    storybook: StorybookSceneV1Schema.optional(),
    authoredCharacterActions: AuthoredCharacterActionsV1Schema.optional(),
    objects: z.array(IllustratedObjectV1Schema).min(1).max(4),
    relationships: z.array(RelationshipV1Schema).max(3),
  })
  .superRefine((value, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });

    if (
      value.cartoonStage !== undefined &&
      (value.layout !== "character-story" ||
        value.objects.length > 3 ||
        value.objects[0]?.id !== "protagonist" ||
        value.objects[0]?.kind !== "person" ||
        value.objects[0]?.appearance?.kind !== "person" ||
        value.objects.slice(1).some((object) => object.kind === "server"))
    )
      issue(
        ["cartoonStage"],
        "Cartoon stage requires a named protagonist with explicit appearance, one or two supported non-server context objects and character-story layout.",
      );
    if (
      value.cartoonWorld !== undefined &&
      (!value.cartoonStage ||
        (value.cartoonStage === "portrait") !==
          (value.cartoonWorld === "character-studio"))
    )
      issue(
        ["cartoonWorld"],
        "Portrait requires character studio; desk stages require an approved room.",
      );
    if (!value.storybook && value.objects.length < 2)
      issue(
        ["objects"],
        "Legacy illustrated layouts require at least two objects.",
      );
    if (value.storybook) {
      const { composition, setting, direction } = value.storybook;
      const plan = direction?.compositionPlan;
      if (plan) {
        if (
          direction.motionStyle !== "directed-editorial-v1" ||
          direction.finish !== "layered-editorial" ||
          !direction.distinctCast ||
          !direction.cutActionId
        )
          issue(
            ["storybook", "direction", "compositionPlan"],
            "Composition plans require measured layered direction and explicit cast.",
          );
        if (
          plan.performance?.interaction &&
          (plan.performance.posture !== "reaching" ||
            plan.cast.length !== 1 ||
            (plan.activity && plan.activity !== "resting"))
        )
          issue(
            ["storybook", "direction", "compositionPlan", "performance"],
            "Interactions require a single resting actor with reaching posture.",
          );
        if (plan.performance && !plan.coordinated)
          issue(
            ["storybook", "direction", "compositionPlan", "performance"],
            "Performance requires coordinated staging.",
          );
        if (
          plan.performance &&
          ["sitting", "sleeping", "reaching"].includes(
            plan.performance.posture,
          ) &&
          ((plan.activity && plan.activity !== "resting") ||
            plan.cast.length !== 1 ||
            direction.narrativeVisual ||
            (plan.performance.posture === "sleeping" &&
              plan.environment !== "bedroom"))
        )
          issue(
            ["storybook", "direction", "compositionPlan", "performance"],
            "New postures require a single resting actor; sleeping requires a bedroom.",
          );
        const people = value.objects.filter((o) => o.kind === "person");
        if (
          plan.cast.length !== people.length ||
          new Set(plan.cast.map((c) => c.id)).size !== plan.cast.length ||
          people.some((o) => !plan.cast.some((c) => c.id === o.id))
        )
          issue(
            ["storybook", "direction", "compositionPlan", "cast"],
            "Cast must match every scene person exactly.",
          );
        if (new Set(plan.objects.map((o) => o.id)).size !== plan.objects.length)
          issue(
            ["storybook", "direction", "compositionPlan", "objects"],
            "Object identities must be unique.",
          );
        if (!!direction.narrativeVisual !== !!plan.conceptLabels)
          issue(
            ["storybook", "direction", "compositionPlan", "conceptLabels"],
            "Concept labels must be supplied for conceptual scenes only.",
          );
      }
      if (
        (direction?.narrativeVisual || direction?.distinctCast) &&
        (direction.motionStyle !== "directed-editorial-v1" ||
          direction.finish !== "layered-editorial")
      )
        issue(
          ["storybook", "direction"],
          "Narrative visuals require the layered directed renderer.",
        );
      if (
        direction?.narrativeVisual &&
        (!direction.cutActionId || direction.shot !== "thoughts")
      )
        issue(
          ["storybook", "direction", "narrativeVisual"],
          "Conceptual scenes require a measured reveal and thoughts staging.",
        );
      if (direction?.motionStyle && (!direction.editorial || !direction.shot))
        issue(
          ["storybook", "direction", "motionStyle"],
          "Articulated motion requires an editorial shot.",
        );
      if (
        direction?.shot &&
        (!direction.editorial ||
          direction.prop ||
          (direction.shot === "kitchen" && composition !== "conversation") ||
          (direction.shot !== "kitchen" &&
            composition !== "solo" &&
            composition !== "journey") ||
          (direction.shot === "kitchen" && !direction.cutActionId))
      )
        issue(
          ["storybook", "direction", "shot"],
          "Editorial shot requires compatible explicit staging.",
        );
      if (
        direction?.cutActionId &&
        (!direction.shot ||
          !value.authoredCharacterActions?.actions.some(
            (a) =>
              a.id === direction.cutActionId &&
              a.objectId === value.objects[0]?.id,
          ))
      )
        issue(
          ["storybook", "direction", "cutActionId"],
          "Shot cut requires a measured action on the first actor.",
        );
      if (
        direction?.prop &&
        (composition !== "solo" ||
          !value.authoredCharacterActions?.actions.some(
            (action) =>
              action.id === direction.prop?.revealActionId &&
              action.objectId === value.objects[0]?.id,
          ))
      )
        issue(
          ["storybook", "direction", "prop"],
          "Narrative prop requires a solo scene and an authored action on its actor.",
        );
      const people = value.objects.filter((o) => o.kind === "person");
      const symbols = value.objects.filter((o) => o.kind !== "person");
      const count = people.length;
      const validCount =
        composition === "solo" || composition === "reflection"
          ? count === 1
          : composition === "conversation"
            ? count === 2
            : composition === "group"
              ? count >= 3
              : count >= 1 && count <= 3;
      if (
        value.cartoonStage ||
        value.cartoonWorld ||
        value.layout !== "character-story" ||
        value.objects[0]?.kind !== "person" ||
        !validCount ||
        people.some((o) => o.appearance?.kind !== "person") ||
        (composition === "reflection"
          ? symbols.length !== 1 ||
            symbols[0]?.kind === "server" ||
            value.objects[1]?.kind === "person"
          : symbols.length !== 0) ||
        (["journey", "obstacle"].includes(composition) &&
          !["paper", "garden"].includes(setting))
      )
        issue(
          ["storybook"],
          "Storybook scene requires compatible setting, explicit person appearances and the supported composition roster.",
        );
    }
    if (value.authoredCharacterActions) {
      if (!value.storybook)
        issue(
          ["authoredCharacterActions"],
          "Authored character actions require a storybook composition.",
        );

      value.authoredCharacterActions.actions.forEach((action, i) => {
        const character = value.objects.find(
          (object) => object.id === action.objectId,
        );

        if (
          character?.kind !== "person" ||
          character.appearance?.kind !== "person"
        )
          issue(
            ["authoredCharacterActions", "actions", i, "objectId"],
            "Authored action must target a character with explicit appearance.",
          );
      });
    }

    if (hasDuplicateIds(value.objects))
      issue(["objects"], "Illustrated object IDs must be unique.");

    value.objects.forEach((object, i) => {
      if (object.appearance && object.appearance.kind !== object.kind)
        issue(
          ["objects", i, "appearance"],
          "Appearance must match asset kind.",
        );
    });

    // Ordered objects define semantic slots; the renderer owns geometry.
    const ids = value.objects.map((object) => object.id);
    const expected: { from: string; to: string }[] = [];
    switch (value.layout) {
      case "comparison":
        if (ids.length !== 2)
          issue(["objects"], "Comparison requires exactly two objects.");
        break;
      case "cause-effect":
        for (let i = 1; i < ids.length; i++)
          expected.push({ from: ids[i - 1]!, to: ids[i]! });
        break;
      case "character-story":
        if (
          value.objects[0]?.kind !== "person" ||
          (!value.storybook &&
            value.objects.slice(1).some((object) => object.kind === "person"))
        )
          issue(["objects"], "Story requires one person in the first slot.");
        for (const id of ids.slice(1)) expected.push({ from: ids[0]!, to: id });
        break;
    }

    if (
      value.relationships.length !== expected.length ||
      expected.some(
        (edge, i) =>
          value.relationships[i]?.from !== edge.from ||
          value.relationships[i]?.to !== edge.to,
      )
    )
      issue(
        ["relationships"],
        "Relationships must match the layout and ordered object identities.",
      );
  });

export type IllustratedCompositionV1 = z.infer<
  typeof IllustratedCompositionV1Schema
>;
