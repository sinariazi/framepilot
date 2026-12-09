// Configuration is not connectivity or measured quality. The Studio queue
// sends only local jobs; hosted authoring has its own private authorization.
export function providerReadinessLabels(localModel: string | null) {
  return {
    local:
      (localModel ?? "Local model configuration unavailable") +
      " · Local · no API charge",
    hostedStatus:
      "Studio queues local generation only. Hosted editorial direction requires a separate private grant for an active model.",
    localDocumentary:
      localModel === "qwen3:4b"
        ? "Long-form automatic generation is unreliable in the recorded local benchmarks. Prefer short drafts or manual review."
        : "Long-form quality is not qualified for this configured local model.",
  };
}
