import { DOCUMENTARY_PACING_PROFILE_ID } from "@framepilot/schemas";

// Planning heuristics, not measured speech rates. Final audio remains authoritative.
const wordsPerMinute: Readonly<Record<string, number>> = {
  en: 120,
  de: 110,
  es: 130,
  it: 130,
  fr: 125,
  nl: 115,
};
// Opt-in documentary calibration, not a general speech rate.
export const DOCUMENTARY_PACING_PROFILE = Object.freeze({
  id: DOCUMENTARY_PACING_PROFILE_ID,
  provider: "kokoro-onnx-v1.0",
  voiceId: "af_sarah",
  language: "en-us",
  speed: 1,
  wordsPerMinute: 162.22523884841604,
  modelSha256:
    "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
  voicesSha256:
    "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
  adapterSha256:
    "26ded66aebb66915ca8857f81bfbadd3dc1822eb1eaed37389f654423cd58b04",
  evidenceManifestSha256:
    "9288e882d6de6191a33ecfa46e4bf605a9232c6b999d4270988f0fa3f72371c5",
} as const);

// Compact persisted revision provenance; the full identity stays in the result.
export const DOCUMENTARY_PACING_MARKER = "fp059-pacing-v1";

export interface NarrationPlanning {
  profileId: typeof DOCUMENTARY_PACING_PROFILE.id;
  // A non-final documentary section is followed by one additional scene pause.
  trailingPause?: boolean;
}

export function narrationRate(
  language: string,
  planning?: NarrationPlanning,
): number {
  if (planning) {
    if (
      planning.profileId !== DOCUMENTARY_PACING_PROFILE.id ||
      !["en", "en-us"].includes(language.toLowerCase())
    )
      throw new Error("Unsupported narration pacing profile or language.");
    return DOCUMENTARY_PACING_PROFILE.wordsPerMinute / 60;
  }
  return (wordsPerMinute[language.toLowerCase().split("-")[0]!] ?? 120) / 60;
}
export function narrationBudget(
  seconds: number,
  language: string,
  planning?: NarrationPlanning,
) {
  const targetWords = Math.max(
    1,
    Math.round(seconds * narrationRate(language, planning)),
  );
  return {
    targetWords,
    minWords: Math.max(1, Math.ceil(targetWords * (planning ? 0.9 : 0.8))),
    maxWords: Math.max(
      targetWords,
      Math.floor(targetWords * (planning ? 1.1 : 1.15)),
    ),
  };
}
export function estimateNarrationSeconds(
  words: number,
  language: string,
  planning?: NarrationPlanning,
) {
  return words / narrationRate(language, planning);
}

// Mirrors the production worker's 250ms pause after each non-final scene.
// Planning only: the frozen timeline uses measured audio and actual pauses.
export const PLANNED_INTER_SCENE_PAUSE_SEC = 0.25;

export function productionNarrationBudget(
  seconds: number,
  language: string,
  sceneCount: number,
  planning?: NarrationPlanning,
) {
  return narrationBudget(
    Math.max(
      0,
      seconds -
        Math.max(0, sceneCount - 1 + (planning?.trailingPause ? 1 : 0)) *
          PLANNED_INTER_SCENE_PAUSE_SEC,
    ),
    language,
    planning,
  );
}

// Allocate tenths of a second; preserve the requested total and minimum 1s.
// Distribute remaining time according to estimated speech, reserving pause
// weight for non-final scenes. This is a visual plan, not an audio constraint.
export function plannedSceneDurations(
  seconds: number,
  language: string,
  words: readonly number[],
  planning?: NarrationPlanning,
): number[] {
  const weights = words.map(
    (count, i) =>
      estimateNarrationSeconds(Math.max(1, count), language, planning) +
      (i < words.length - 1 || planning?.trailingPause
        ? PLANNED_INTER_SCENE_PAUSE_SEC
        : 0),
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
