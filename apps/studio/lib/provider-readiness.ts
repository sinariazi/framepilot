// Configuration is not connectivity or measured quality. Only the currently
// implemented fixed hosted model and configured local model are advertised.
export type ProviderReadiness = {
  localModel: string | null;
  hostedEnabled: boolean;
  modularEnabled: boolean;
};

export function providerReadinessLabels(config: ProviderReadiness) {
  return {
    local:
      (config.localModel ?? "Local model configuration unavailable") +
      " · Local · no API charge",
    hosted: "Qwen4 35B A3B · Hosted · paid / metered",
    hostedStatus: config.hostedEnabled
      ? "Configured capability enabled; credentials, connectivity and account access are checked by the Worker."
      : "Hosted generation is disabled by server configuration.",
    localDocumentary:
      config.localModel === "qwen3:4b"
        ? "Long-form automatic generation is unreliable in the recorded local benchmarks. Prefer short drafts or manual review."
        : "Long-form quality is not qualified for this configured local model.",
    hostedDocumentary:
      config.modularEnabled && config.hostedEnabled
        ? "Modular English documentary generation is technically qualified; editorial and commercial visual approval remain separate."
        : "Modular documentary generation is unavailable in this configuration.",
  };
}

// A blank rate is unknown, not zero. The date is supplied by the creator
// rather than automatically relabeling historical defaults as current.
export function verifiedRateDate(value: string, now: Date = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + "T00:00:00Z");
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== value
  )
    return false;
  const today = Date.parse(now.toISOString().slice(0, 10) + "T00:00:00Z");
  return time <= today && today - time <= 7 * 86400000;
}
