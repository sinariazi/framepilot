import { z } from "zod";
import { IdSchema } from "./primitives.ts";
import type { Caption } from "./media.ts";

const phrase = z.string().trim().min(1).max(240);
export const CaptionAnchorSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("packet"), edge: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}:[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/), phrase }),
  z.strictObject({ type: z.literal("highlight"), nodeId: IdSchema, phrase }),
]);
export type CaptionAnchor = z.infer<typeof CaptionAnchorSchema>;
export const AuthoredMotionSchema = z.strictObject({
  version: z.literal(1),
  anchors: z.array(CaptionAnchorSchema).min(1).max(12),
});

const tokens = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

// Require one exact token-sequence match across contiguous measured caption
// segments. No inferred timestamps, fuzzy guesses or selection by duration.
function findCaptionMatch(captions: readonly Caption[], phrase: string) {
  const needle = tokens(phrase);
  if (!needle.length) throw Error("Empty caption anchor.");
  const words = captions.flatMap((caption, index) =>
    tokens(caption.text).map((token) => ({ token, index })),
  );
  const matches = [];
  for (let i = 0; i <= words.length - needle.length; i++) {
    if (needle.every((token, offset) => words[i + offset]?.token === token))
      matches.push({
        start: words[i]!.index,
        end: words[i + needle.length - 1]!.index,
        wordStart: i,
        wordEnd: i + needle.length,
      });
  }
  if (matches.length !== 1)
    throw Error(
      matches.length ? "Ambiguous caption anchor." : "Caption anchor absent.",
    );
  return matches[0]!;
}

export function uniqueCaptionWindow(
  captions: readonly Caption[],
  phrase: string,
) {
  const { start, end } = findCaptionMatch(captions, phrase);
  return {
    startCaptionId: captions[start]!.id,
    endCaptionId: captions[end]!.id,
  };
}

// Adjacent actions can share a caption or cross its boundary. Only combine
// overlapping caption windows after proving the spoken phrase order itself.
// The existing compiler then assigns sequential events within that measured
// union; the timing remains explicitly caption-segment precision.
export function resolveCaptionAnchors(
  captions: readonly Caption[],
  anchors: readonly CaptionAnchor[],
) {
  const matches = anchors.map((anchor) =>
    findCaptionMatch(captions, anchor.phrase),
  );
  for (let i = 1; i < matches.length; i++)
    if (matches[i]!.wordStart < matches[i - 1]!.wordEnd)
      throw Error("Caption anchor phrases overlap or are out of spoken order.");
  const cues = [];
  for (let cursor = 0; cursor < matches.length;) {
    const start = matches[cursor]!.start;
    let end = matches[cursor]!.end;
    let next = cursor + 1;
    while (next < matches.length && matches[next]!.start <= end) {
      end = Math.max(end, matches[next]!.end);
      next++;
    }
    const window = {
      startCaptionId: captions[start]!.id,
      endCaptionId: captions[end]!.id,
    };
    for (let i = cursor; i < next; i++) {
      const anchor = anchors[i]!;
      cues.push(
        anchor.type === "packet"
          ? { type: anchor.type, edge: anchor.edge, ...window }
          : { type: anchor.type, nodeId: anchor.nodeId, ...window },
      );
    }
    cursor = next;
  }
  return cues;
}


