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
