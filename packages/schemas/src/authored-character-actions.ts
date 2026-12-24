import { z } from "zod";
import { IdSchema, hasDuplicateIds } from "./primitives.ts";

export const AuthoredCharacterActionV1Schema = z.strictObject({
  id: IdSchema,
  objectId: IdSchema,
  phrase: z.string().trim().min(1).max(500),
  expression: z.enum(["neutral", "happy", "sad", "confused", "determined"]),
  pose: z.enum(["neutral", "thinking", "pointing", "explaining", "concerned"]),
});

export const AuthoredCharacterActionsV1Schema = z
  .strictObject({
    version: z.literal(1),
    actions: z.array(AuthoredCharacterActionV1Schema).min(1).max(12),
  })
  .superRefine((value, ctx) => {
    if (hasDuplicateIds(value.actions))
      ctx.addIssue({
        code: "custom",
        path: ["actions"],
        message: "Authored character action IDs must be unique.",
      });
  });

export type AuthoredCharacterActionsV1 = z.infer<
  typeof AuthoredCharacterActionsV1Schema
>;
