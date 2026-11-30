// Planning heuristics, not measured speech rates. Final audio remains authoritative.
const wordsPerMinute: Readonly<Record<string, number>> = {
  en: 120,
  de: 110,
  es: 130,
  it: 130,
  fr: 125,
  nl: 115,
};
export function narrationRate(language: string): number {
  return (wordsPerMinute[language.toLowerCase().split("-")[0]!] ?? 120) / 60;
}
export function narrationBudget(seconds: number, language: string) {
  const targetWords = Math.max(
    1,
    Math.round(seconds * narrationRate(language)),
  );
  return {
    targetWords,
    minWords: Math.max(1, Math.ceil(targetWords * 0.8)),
    maxWords: Math.max(targetWords, Math.floor(targetWords * 1.15)),
  };
}
export function estimateNarrationSeconds(words: number, language: string) {
  return words / narrationRate(language);
}

// Mirrors the production worker's 250ms pause after each non-final scene.
// Planning only: the frozen timeline uses measured audio and actual pauses.
export const PLANNED_INTER_SCENE_PAUSE_SEC = 0.25;

export function productionNarrationBudget(
  seconds: number,
  language: string,
  sceneCount: number,
) {
  return narrationBudget(
    Math.max(
      0,
      seconds - Math.max(0, sceneCount - 1) * PLANNED_INTER_SCENE_PAUSE_SEC,
    ),
    language,
  );
}

// Allocate tenths of a second; preserve the requested total and minimum 1s.
// Distribute remaining time according to estimated speech, reserving pause
// weight for non-final scenes. This is a visual plan, not an audio constraint.
export function plannedSceneDurations(
  seconds: number,
  language: string,
  words: readonly number[],
): number[] {
  const weights = words.map(
    (count, i) =>
      estimateNarrationSeconds(Math.max(1, count), language) +
      (i < words.length - 1 ? PLANNED_INTER_SCENE_PAUSE_SEC : 0),
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const remaining = Math.round(seconds * 10) - weights.length * 10;
  let cumulative = 0;
  let assigned = 0;
  return weights.map((weight, index) => {
    cumulative += weight;
    const next =
      index === weights.length - 1
        ? remaining
        : Math.round((remaining * cumulative) / total);
    const duration = (10 + next - assigned) / 10;
    assigned = next;
    return duration;
  });
}
