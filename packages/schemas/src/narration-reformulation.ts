/** Conservative English narration proposals; never used to rewrite audio, captions,
 * or an approved revision. Only complete imperative clauses are eligible. */
export const NARRATION_REFORMULATION_POLICY = "spoken-imperatives-v1";

const alternatives: Readonly<Record<string, string>> = {
  "check cache hit rates": "check how often requests are served from the cache",
  "observe replication lag": "monitor database replication delays",
  "track oldest queue age":
    "measure how long the oldest message has been waiting in the queue",
};

function capitalize(text: string) {
  return text[0]!.toUpperCase() + text.slice(1);
}

// Preserve every authored phrase binding, including nested conceptual phases.
function phrases(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(phrases);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === "phrase" && typeof child === "string" ? [child] : phrases(child),
  );
}

export function suggestNarrationReformulation(scene: { narration: string }) {
  const original = scene.narration;
  const proposed = [
    ...new Intl.Segmenter("en", { granularity: "sentence" }).segment(original),
  ]
    .map(({ segment }) => {
      const match = /^(\s*)(.*)\.(\s*)$/su.exec(segment);
      if (!match) return segment;
      const clauses = match[2]!.split(/,\s*(?:and\s+)?|\s+and\s+/u);
      if (
        !clauses.every((clause) =>
          /^(?:check|observe|track|verify|monitor|measure|inspect|compare)\s+[^,.!?]+$/iu.test(
            clause,
          ),
        )
      )
        return segment;
      if (
        !clauses.some((clause) =>
          Object.hasOwn(alternatives, clause.toLowerCase()),
        )
      )
        return segment;
      return (
        match[1] +
        clauses
          .map(
            (clause) =>
              capitalize(alternatives[clause.toLowerCase()] ?? clause) + ".",
          )
          .join(" ") +
        match[3]
      );
    })
    .join("");
  if (proposed === original) return undefined;
  if (
    phrases(scene).some(
      (phrase) =>
        original.split(phrase).length !== proposed.split(phrase).length,
    )
  )
    return undefined;
  return {
    policy: NARRATION_REFORMULATION_POLICY,
    original,
    proposed,
  } as const;
}

/** The displayed proposal must still match the immutable scene and current policy. */
export function confirmedNarrationReformulation(
  scene: { id: string; narration: string },
  request: {
    sceneId: string;
    policy: string;
    original: string;
    proposed: string;
  },
) {
  const proposal = suggestNarrationReformulation(scene);
  if (
    !proposal ||
    scene.id !== request.sceneId ||
    proposal.policy !== request.policy ||
    proposal.original !== request.original ||
    proposal.proposed !== request.proposed
  )
    return undefined;
  return proposal;
}
