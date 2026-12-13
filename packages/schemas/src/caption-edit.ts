import { z } from "zod";
import { CaptionSchema } from "./media.ts";
import { IdSchema, LIMITS } from "./primitives.ts";
import { VideoManifestSchema, type VideoManifest } from "./manifest.ts";
import { ChoreographyCuesSchema } from "./choreography.ts";
import {
  bindChoreography,
  withoutChoreography,
} from "./manifest-choreography.ts";

export const CaptionEditRequestSchema = z.strictObject({
  expectedManifestId: IdSchema,
  sceneId: IdSchema,
  captions: z.array(CaptionSchema).min(1).max(LIMITS.maxCaptionsPerScene),
  choreographyCues: ChoreographyCuesSchema.optional(),
});
export type CaptionEditRequest = z.infer<typeof CaptionEditRequestSchema>;

export function replaceSceneCaptions(
  source: VideoManifest,
  request: CaptionEditRequest,
  newId: string,
): VideoManifest {
  const manifest = VideoManifestSchema.parse(source);
  const edit = CaptionEditRequestSchema.parse(request);
  if (manifest.id !== edit.expectedManifestId || newId === manifest.id)
    throw Error("Caption snapshot conflict.");
  const entry = manifest.scenes.find((item) => item.scene.id === edit.sceneId);
  if (!entry || !entry.audioAssetId || !entry.audioDurationMs)
    throw Error("Scene narration required.");
  if (
    edit.captions.some(
      (cue) =>
        !cue.text.trim() ||
        cue.text.length > 120 ||
        [...cue.text].some(
          (character) =>
            character.charCodeAt(0) < 32 ||
            character.charCodeAt(0) === 127 ||
            character === "<" ||
            character === ">",
        ) ||
        Math.ceil((cue.endMs * manifest.format.fps) / 1000) <=
          Math.ceil((cue.startMs * manifest.format.fps) / 1000),
    )
  )
    throw Error("Invalid caption text or frame duration.");
  const next = VideoManifestSchema.parse({
    ...manifest,
    id: newId,
    scenes: manifest.scenes.map((item) =>
      item.scene.id === edit.sceneId
        ? { ...withoutChoreography(item), captions: edit.captions }
        : item,
    ),
  });
  if (entry.executionBinding) {
    if (
      edit.choreographyCues ||
      JSON.stringify(entry.captions.map(({ id, text }) => ({ id, text }))) !==
        JSON.stringify(edit.captions.map(({ id, text }) => ({ id, text })))
    )
      throw Error(
        "Execution motion requires unchanged caption text and IDs; regenerate media to replan.",
      );
    return VideoManifestSchema.parse({
      ...next,
      scenes: next.scenes.map((item) =>
        item.scene.id === edit.sceneId
          ? {
              ...item,
              executionBinding: {
                ...entry.executionBinding!,
                source: {
                  ...entry.executionBinding!.source,
                  captions: edit.captions,
                },
              },
            }
          : item,
      ),
    });
  }
  if (entry.illustratedMotion) {
    if (
      edit.choreographyCues ||
      JSON.stringify(entry.captions.map(({ id, text }) => ({ id, text }))) !==
        JSON.stringify(edit.captions.map(({ id, text }) => ({ id, text })))
    )
      throw new Error(
        "Illustrated motion requires unchanged caption text and IDs; regenerate media to replan.",
      );
    return VideoManifestSchema.parse({
      ...next,
      scenes: next.scenes.map((item) =>
        item.scene.id === edit.sceneId
          ? {
              ...item,
              illustratedMotion: {
                ...entry.illustratedMotion!,
                source: {
                  ...entry.illustratedMotion!.source,
                  captions: edit.captions,
                },
              },
            }
          : item,
      ),
    });
  }
  if (edit.choreographyCues)
    return bindChoreography(next, edit.sceneId, edit.choreographyCues, {
      origin: "creator",
      ...(entry.choreography?.continuity
        ? { continuity: entry.choreography.continuity }
        : {}),
    });
  if (entry.choreography) {
    if (
      JSON.stringify(entry.captions.map(({ id, text }) => ({ id, text }))) !==
      JSON.stringify(edit.captions.map(({ id, text }) => ({ id, text })))
    )
      throw new Error(
        "Caption text or identities changed; explicit choreography cues required.",
      );
    const { origin, model, promptVersion, cues, continuity } =
      entry.choreography;
    return bindChoreography(
      next,
      edit.sceneId,
      { cues },
      {
        origin,
        model,
        promptVersion,
        ...(continuity ? { continuity } : {}),
      },
    );
  }
  return next;
}
