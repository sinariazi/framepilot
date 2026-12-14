// Narrow guard for prospective example introductions, not a general
// editorial classifier. Retrospective explanations remain allowed.
export function introducesWorkedExample(narration: string): boolean {
  return /(?:\b(?:let['’]s|let us|we will now|we'll now|now (?:we|let us))\s+|(?:^|[.!?]\s+)(?:now\s+)?)(?:look|observe|examine|see|walk through|illustrate|demonstrate)\b[^.!?]*\b(?:example|specific (?:record|product)(?: request)?|request flow|(?:mechanism|flow) handles)\b/i.test(
    narration,
  );
}
