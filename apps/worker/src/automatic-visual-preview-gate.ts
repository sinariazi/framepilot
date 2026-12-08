import type { VisualPlanV1, VisualPlanV2 } from "@framepilot/schemas";

// Fixture-specific acceptance, never used as a model prompt or repair.
// This is minimum relevance coverage, not a general semantic verifier.
export function assessAutomaticPreview(
  name: "technical" | "psychology",
  plan: VisualPlanV1,
) {
  const actions = plan.beats.map((beat) => beat.action);
  const kinds = plan.objects.map((object) => object.kind);
  const failures: string[] = [];
  if (name === "technical") {
    for (const action of ["lose", "send", "wait"] as const) {
      if (!actions.includes(action)) failures.push("Missing " + action);
    }
    if (!kinds.includes("browser") || !kinds.includes("server"))
      failures.push("Missing network endpoints");
    if (kinds.some((kind) => kind === "person" || kind === "brain"))
      failures.push("Unrelated character or brain");
  } else {
    if (!kinds.includes("person") || kinds.includes("server"))
      failures.push("Missing person or unrelated server");
    if (actions.some((action) => ["send", "lose", "process"].includes(action)))
      failures.push("Unnarrated network operation");
    if (actions[2] !== "avoid") failures.push("Missing avoidance at beat 3");
    if (actions[3] !== "relief") failures.push("Missing relief at beat 4");
    if (actions[4] !== "wait" && actions[4] !== "worry")
      failures.push("Missing time or pressure at beat 5");
    if (actions[5] !== "begin") failures.push("Missing start at beat 6");
    if (
      !actions
        .slice(0, 2)
        .some((action) => action === "think" || action === "worry")
    )
      failures.push("Missing initial difficulty");
  }
  return { passed: failures.length === 0, failures, actions, kinds };
}

// The same technical coverage requirements plus the compound caption's
// causal order. This fixture gate is never passed to the AI as an answer.
export function assessTechnicalMultiActionPreview(plan: VisualPlanV2) {
  const prior = assessAutomaticPreview("technical", {
    ...plan,
    version: 1,
    beats: plan.beats.flat(),
  });
  const compound = plan.beats[2]?.map((beat) => beat.action) ?? [];
  const failures = [...prior.failures];
  const waiting = compound.indexOf("wait");
  if (waiting < 0 || !compound.slice(waiting + 1).includes("send"))
    failures.push("Missing ordered timeout and retransmission in caption 3");
  if (
    !plan.beats
      .slice(0, 2)
      .flat()
      .some((beat) => beat.action === "lose")
  )
    failures.push("Missing loss before retransmission caption");
  return { ...prior, passed: failures.length === 0, failures };
}
