import { z } from "zod";
import { CaptionSchema } from "./media.ts";
import { IdSchema, LIMITS } from "./primitives.ts";
import { VideoManifestSchema, type VideoManifest } from "./manifest.ts";

export const CaptionEditRequestSchema = z.strictObject({
  expectedManifestId: IdSchema,
  sceneId: IdSchema,
  captions: z.array(CaptionSchema).min(1).max(LIMITS.maxCaptionsPerScene),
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
  return VideoManifestSchema.parse({
    ...manifest,
    id: newId,
    scenes: manifest.scenes.map((item) =>
      item.scene.id === edit.sceneId
        ? { ...item, captions: edit.captions }
        : item,
    ),
  });
}
