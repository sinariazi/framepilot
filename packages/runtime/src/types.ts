export type CheckStatus = "ok" | "unavailable" | "warning";

export interface HealthCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface HealthReport {
  checkedAt: string;
  status: "ready" | "degraded" | "invalid";
  checks: HealthCheck[];
  limits?: {
    inferenceConcurrency: number;
    renderConcurrency: number;
    diagnosticTimeoutMs: number;
  };
}
