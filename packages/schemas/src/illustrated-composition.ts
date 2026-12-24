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
