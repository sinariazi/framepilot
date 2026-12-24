import type { AuthoredCharacterActionsV1 } from "./authored-character-actions.ts";

type MeasuredCaption = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
};

function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function resolveAuthoredCharacterAnchors(
  authored: AuthoredCharacterActionsV1,
  captions: readonly MeasuredCaption[],
) {
  const tokens: { word: string; captionId: string }[] = [];

  const ids = new Set<string>();

  for (const [index, caption] of captions.entries()) {
    if (
      ids.has(caption.id) ||
      !Number.isFinite(caption.startMs) ||
      !Number.isFinite(caption.endMs) ||
      caption.startMs < 0 ||
      caption.endMs <= caption.startMs ||
      (index > 0 && caption.startMs < captions[index - 1]!.endMs)
    )
      throw new Error("Invalid measured caption roster.");

    ids.add(caption.id);

    for (const word of normalize(caption.text).split(" ")) {
      if (word) tokens.push({ word, captionId: caption.id });
    }
  }

  return authored.actions.map((action) => {
    const phrase = normalize(action.phrase);
    if (!phrase) throw new Error(`Empty authored anchor: ${action.id}`);

    const words = phrase.split(" ");
    const matches: number[] = [];

    for (let i = 0; i <= tokens.length - words.length; i++) {
      if (words.every((word, offset) => tokens[i + offset]?.word === word))
        matches.push(i);
    }

    if (matches.length !== 1)
      throw new Error(
        `Authored anchor ${action.id} requires exactly one match; found ${matches.length}.`,
      );

    const start = matches[0]!;

    return {
      ...action,
      startCaptionId: tokens[start]!.captionId,
      endCaptionId: tokens[start + words.length - 1]!.captionId,
    };
  });
}
