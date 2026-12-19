import { z } from "zod";
import {
  authoredMotionIssue,
  resolveCaptionAnchors,
  type CaptionAnchor,
} from "./authored-motion.ts";
import { allocateCaptionWindows } from "./caption-boundary-frame.ts";
import type { Caption } from "./media.ts";
import catalog from "./bundled-artwork-v1.json" with { type: "json" };

// Pinned production candidates from the existing MIT source packs. This is
// not an editorial or publication approval for any individual video.
export const BUNDLED_ARTWORK_V1 = catalog;
const assets = new Map(catalog.assets.map((asset) => [asset.id, asset]));
export const BUNDLED_ARTWORK_IDS = catalog.assets.map((asset) => asset.id);
const label = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]+$/);
const ArtworkSelectionSchema = z.strictObject({
  id: z.enum(BUNDLED_ARTWORK_IDS),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  label: label(40),
});
const PhaseSchema = z.strictObject({
  phrase: label(160),
  summary: label(80),
  detail: label(120),
  assets: z.array(ArtworkSelectionSchema).min(1).max(3),
  relationship: label(60).optional(),
});
export const ArtworkSequencePropsSchema = z.strictObject({
  version: z.literal(1),
  title: label(80),
  introduction: label(100),
  phases: z.array(PhaseSchema).min(2).max(4),
});
export type ArtworkSequence = z.infer<typeof ArtworkSequencePropsSchema>;

export function artworkSelection(id: string, label: string) {
  const asset = assets.get(id);
  if (!asset) throw Error("Unsupported pinned artwork: " + id);
  return { id, sha256: asset.sha256, label };
}

function anchors(sequence: ArtworkSequence): CaptionAnchor[] {
  return sequence.phases.map((phase) => ({
    type: "highlight",
    nodeId: "artwork",
    phrase: phase.phrase,
  }));
}

export function artworkSequenceIssue(
  sequence: ArtworkSequence,
  narration: string,
): string | undefined {
  const roster = new Set<string>();
  const allIds = new Set<string>();
  for (const phase of sequence.phases) {
    if ((phase.phrase.match(/[\p{L}\p{N}]+/gu) ?? []).length < 2)
      return "Artwork phase requires at least two spoken words.";
    if (phase.assets.length > 1 !== !!phase.relationship)
      return "Multiple artwork subjects need an explicit relationship; single subjects must not imply one.";
    const ids = phase.assets.map((asset) => asset.id);
    if (new Set(ids).size !== ids.length)
      return "Do not reuse one artwork as distinct subjects in a phase.";
    for (const asset of phase.assets) {
      if (assets.get(asset.id)?.sha256 !== asset.sha256)
        return "Artwork identity or source digest mismatch.";
      allIds.add(asset.id);
    }
    const key = [...ids].sort().join("|");
    if (roster.has(key))
      return "Artwork phase must introduce a distinct visual relationship or subject.";
    roster.add(key);
  }
  if (allIds.size < 2)
    return "At least two distinct pinned artwork assets are required.";
  if (!narration.trim()) return undefined; // draft editor; approval requires spoken narration
  return authoredMotionIssue(
    {
      version: 1,
      anchors: anchors(sequence).map((anchor) => ({
        type: "highlight",
        nodeId: "artwork",
        phrase: anchor.phrase,
      })),
    },
    narration,
    { nodes: [{ id: "artwork" }], edges: [] },
    true,
  );
}

export function artworkSequenceWindows(
  sequence: ArtworkSequence,
  captions: readonly Caption[],
  fps: number,
  durationInFrames: number,
) {
  return allocateCaptionWindows(
    captions,
    resolveCaptionAnchors(captions, anchors(sequence)),
    fps,
    durationInFrames,
  );
}
