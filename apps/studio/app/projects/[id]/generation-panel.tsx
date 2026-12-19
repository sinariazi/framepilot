"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  ActiveGenerationSelectionSchema,
  APPROVED_HOSTED_MODELS,
  GPT5_DIRECTOR_MODEL,
  HOSTED_MODEL_CATALOG,
  MAX_HOSTED_RUN_BUDGET_NANO_USD,
  DOCUMENTARY_PACING_PROFILE_ID,
  MICRO_DOCUMENTARY_ENGINE,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  MODULAR_DOCUMENTARY_ENGINE,
  supportsCalibratedPacing,
  isApprovedHostedModel,
  isTechnicalDocumentaryHostedModel,
  type ApprovedHostedModel,
  type RevisionDetailResponse,
  type Scene,
} from "@framepilot/schemas";
import {
  getRevision,
  submitGeneration,
  cancelGeneration,
  errorMessage,
} from "../../../lib/studio-client";
import {
  generationActive,
  canGenerate,
  canCancel,
  generationStatus,
  generationFailure,
} from "../../../lib/generation-state";

import {
  providerReadinessLabels,
  verifiedRateDate,
} from "../../../lib/provider-readiness";

function SceneDescription({ scene }: { scene: Scene }) {
  switch (scene.type) {
    case "typography":
      return (
        <>
          <strong>{scene.props.headline}</strong>
          {scene.props.subheadline && <p>{scene.props.subheadline}</p>}
        </>
      );
    case "stick-figure":
      return (
        <>
          <strong>{scene.props.label ?? "Character scene"}</strong>
          <p>
            {scene.props.character} · {scene.props.pose} · {scene.props.emotion}
          </p>
        </>
      );
    case "diagram":
      return (
        <>
          <strong>{scene.props.title}</strong>
          <p>{scene.props.nodes.map((node) => node.label).join(" · ")}</p>
        </>
      );
    case "artwork-sequence":
      return (
        <>
          <strong>{scene.props.title}</strong>
          <p>
            {scene.props.phases
              .map((phase) =>
                phase.assets.map((asset) => asset.label).join(" · "),
              )
              .join(" → ")}
          </p>
        </>
      );
    case "illustrated-composition":
      return (
        <>
          <strong>{scene.props.title}</strong>
          <p>{scene.props.objects.map((object) => object.label).join(" · ")}</p>
          <p>Illustrated storytelling · original reusable asset pack</p>
        </>
      );
    case "quote":
      return (
        <>
          <strong>{scene.props.text}</strong>
          {scene.props.mode === "quotation" ? (
            <p>
              Creator-supplied quotation: {scene.props.attribution} ·{" "}
              {scene.props.source} (not verified)
            </p>
          ) : (
            <p>Takeaway — not an attributed quotation</p>
          )}
        </>
      );
    case "whiteboard":
      return (
        <>
          <strong>{scene.props.title}</strong>
          <p>{scene.props.steps.map((step) => step.label).join(" · ")}</p>
        </>
      );
    case "comparison":
      return (
        <>
          <strong>{scene.props.title}</strong>
          <p>
            {scene.props.left.label}: {scene.props.left.detail}
          </p>
          <p>
            {scene.props.right.label}: {scene.props.right.detail}
          </p>
        </>
      );
    case "line-chart":
    case "bar-chart":
      return (
        <>
          <strong>{scene.props.title}</strong>
          <p>
            {scene.props.xLabel} / {scene.props.yLabel} ·{" "}
            {scene.props.values.length} values
          </p>
          <p className="small">
            Review chart values before approval; generated numbers are not
            verified facts.
          </p>
        </>
      );
  }
}
export function GenerationPanel({
  state,
  onUpdate,
  modularEnabled = false,
  localModel = null,
  hostedEnabled = false,
}: {
  state: RevisionDetailResponse;
  modularEnabled?: boolean;
  localModel?: string | null;
  hostedEnabled?: boolean;
  onUpdate: (value: RevisionDetailResponse) => void;
}) {
  const revisionId = state.revision.id;
  const [pending, setPending] = useState<
    "generate" | "cancel" | "refresh" | null
  >(null);
  const [reconcile, setReconcile] = useState(false);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const recoveryRequired = state.technicalHostedRecoveryRequired === true;

  const [providerPreference, setProvider] = useState<
    "ollama" | "vercel-ai-gateway"
  >("ollama");

  const [hostedPreference, setHostedModel] = useState<ApprovedHostedModel | "">(
    "",
  );

  const provider = recoveryRequired ? "vercel-ai-gateway" : providerPreference;

  const hostedModel = recoveryRequired ? GPT5_DIRECTOR_MODEL : hostedPreference;
  const [budget, setBudget] = useState("");
  const [inputRate, setInputRate] = useState("");
  const [outputRate, setOutputRate] = useState("");
  const [rateDate, setRateDate] = useState("");
  const labels = providerReadinessLabels({
    localModel,
    hostedEnabled,
    modularEnabled,
  });
  const [authorized, setAuthorized] = useState(false);
  const technicalDocumentary =
    state.revision.brief.documentaryVisualPolicy ===
    TECHNICAL_DOCUMENTARY_VISUAL_POLICY;
  const [calibrated, setCalibrated] = useState(
    technicalDocumentary ||
      state.pacingProfileId === DOCUMENTARY_PACING_PROFILE_ID,
  );
  const [micro, setMicro] = useState(
    state.generationSelection?.documentaryEngine === MICRO_DOCUMENTARY_ENGINE,
  );
  const [modular, setModular] = useState(false);
  const [recoverSettled, setRecoverSettled] = useState(false);
  const pacingAvailable = supportsCalibratedPacing(state.revision.brief);
  const pacingProfileId =
    (technicalDocumentary || calibrated) && pacingAvailable
      ? DOCUMENTARY_PACING_PROFILE_ID
      : undefined;
  const documentaryEngine = technicalDocumentary
    ? undefined
    : pacingProfileId &&
        modular &&
        modularEnabled &&
        provider === "vercel-ai-gateway"
      ? MODULAR_DOCUMENTARY_ENGINE
      : micro && pacingProfileId
        ? MICRO_DOCUMENTARY_ENGINE
        : undefined;
  const model = hostedModel ? HOSTED_MODEL_CATALOG[hostedModel] : undefined;
  const rateSnapshot = {
    inputNanoUsd: Math.round(Number(inputRate) * 1000),
    outputNanoUsd: Math.round(Number(outputRate) * 1000),
    verifiedDate: rateDate,
  };
  const selection = ActiveGenerationSelectionSchema.safeParse(
    provider === "ollama"
      ? labels.localEnabled && { provider: "ollama", documentaryEngine }
      : model &&
          (!technicalDocumentary ||
            isTechnicalDocumentaryHostedModel(hostedModel)) &&
          hostedEnabled &&
          authorized &&
          verifiedRateDate(rateDate) && {
            provider,
            documentaryEngine,
            recoverSettledAttempts:
              documentaryEngine === MICRO_DOCUMENTARY_ENGINE && recoverSettled
                ? true
                : undefined,
            model: hostedModel,
            upstream: model.upstream,
            authorized: true,
            budgetNanoUsd: Math.round(Number(budget) * 1_000_000_000),
            rates: rateSnapshot,
          },
  );
  const locked = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  const active = generationActive(state);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (pending || (!active && !reconcile)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const next = await getRevision(revisionId, controller.signal);
        if (controller.signal.aborted || locked.current) return;
        onUpdate(next);
        setPollError("");
        setReconcile(false);
        if (generationActive(next)) timer = setTimeout(() => void poll(), 1500);
      } catch (e) {
        if (controller.signal.aborted || locked.current) return;
        setPollError(errorMessage(e));
        timer = setTimeout(() => void poll(), 4000);
      }
    }
    timer = setTimeout(() => void poll(), reconcile ? 0 : 1500);
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [revisionId, active, reconcile, pending, onUpdate]);
  async function act(action: "generate" | "cancel" | "refresh") {
    if (locked.current) return;
    locked.current = true;
    setPending(action);
    setError("");
    setStatusNote("");
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) {
      locked.current = false;
      setPending(null);
      return;
    }
    try {
      // Re-read the durable stage before mutating. Do not trust a stale UI.
      const current = await getRevision(revisionId, signal);
      if (signal.aborted) return;
      onUpdate(current);
      if (action === "generate" && canGenerate(current)) {
        if (!selection.success)
          throw new Error("Confirm the provider, prices and budget first.");
        // A lost response can still mean the job was submitted. Require new
        // consent before any subsequent hosted submission.
        setAuthorized(false);
        if (
          pacingProfileId &&
          !supportsCalibratedPacing(current.revision.brief)
        )
          throw new Error(
            "The current brief does not support calibrated pacing.",
          );
        const job = await submitGeneration(
          revisionId,
          selection.data,
          pacingProfileId,
        );
        if (signal.aborted) return;
        if (job.revisionId !== revisionId || job.kind !== "generate-storyboard")
          throw new Error("Unexpected submission response.");
        setStatusNote(
          "Generation submitted. The local worker will process the queued job.",
        );
      } else if (
        action === "cancel" &&
        canCancel(current) &&
        current.generation
      ) {
        const job = await cancelGeneration(current.generation.id);
        if (signal.aborted) return;
        if (job.id !== current.generation.id || job.revisionId !== revisionId)
          throw new Error("Unexpected cancellation response.");
        setStatusNote(
          job.status === "cancelled"
            ? "Generation cancelled."
            : "Cancellation requested; the worker must acknowledge it.",
        );
      } else if (action !== "refresh") {
        setStatusNote(
          "The saved state changed. Review the current job before taking another action.",
        );
      }
      const saved = await getRevision(revisionId, signal);
      if (!signal.aborted) {
        onUpdate(saved);
        setReconcile(false);
        setPollError("");
      }
    } catch (e) {
      if (!signal.aborted) {
        setError(errorMessage(e));
        // A POST may have committed even when its response was lost.
        // Block mutations until a fresh persisted state is obtained.
        setReconcile(true);
      }
    } finally {
      locked.current = false;
      if (!signal.aborted) setPending(null);
    }
  }
  const job = state.generation,
    board = state.revision.storyboard;
  const status = generationStatus(state),
    failure = generationFailure(state);
  const duration = board?.scenes.reduce(
    (sum, scene) => sum + scene.estimatedDurationSec,
    0,
  );
  return (
    <section
      className="panel generation-panel"
      aria-labelledby="generation-title"
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">Step 1 · Storyboard</p>
          <h2 id="generation-title">Creative generation</h2>
          <p className="muted">
            Generate a structured draft using local or explicitly authorized
            hosted inference.
          </p>
        </div>
        {!board && (
          <button
            type="button"
            className="button secondary"
            disabled={pending !== null}
            onClick={() => void act("refresh")}
          >
            Refresh status
          </button>
        )}
      </div>
      <div className="generation-status">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <strong role="status">{status}</strong>
          {job && (
            <span className="chip">
              Attempt {job.attempt}/{job.maxAttempts}
            </span>
          )}
        </div>
        {job && (
          <>
            <div className="generation-progress">
              <progress
                aria-label="Generation progress"
                max={100}
                value={job.progress}
              />
              <span>{job.progress}%</span>
            </div>
            <p className="muted small">
              Progress is reported by the worker at processing checkpoints, not
              token by token.
            </p>
          </>
        )}
        {job?.status === "queued" && !job.cancelRequestedAt && (
          <p className="muted">
            Waiting for the local worker or an available execution slot. Start
            the worker if it is not running.
          </p>
        )}
        {job?.cancelRequestedAt && active && (
          <p className="muted">
            Cancellation is pending. The job remains active until acknowledged.
          </p>
        )}
        {failure && (
          <div className="notice error" role="alert">
            {failure}
            {job?.errorCode && <p>Error: {job.errorCode}</p>}
          </div>
        )}
        {job?.status === "completed" && !board && (
          <div className="notice error" role="alert">
            The completed job has no visible storyboard. Refresh and inspect
            local diagnostics.
          </div>
        )}
        {error && (
          <div className="notice error" role="alert">
            {error}
            {reconcile && (
              <p>Reconciling saved state before allowing another action.</p>
            )}
          </div>
        )}
        {pollError && (
          <div className="notice error" role="alert">
            {pollError}
            <p>
              Status checks will retry automatically. The last displayed state
              may be stale.
            </p>
          </div>
        )}
        {statusNote && !board && (
          <p role="status" className="muted small">
            {statusNote}
          </p>
        )}
        {state.generationSelection && (
          <p className="small">
            Submitted provider:{" "}
            {state.generationSelection.provider === "ollama"
              ? "Ollama"
              : state.generationSelection.model +
                " · authorized USD " +
                (state.generationSelection.budgetNanoUsd / 1e9).toFixed(2)}
          </p>
        )}
        {canGenerate(state) &&
          state.generationSelection?.provider === "vercel-ai-gateway" &&
          !isApprovedHostedModel(state.generationSelection.model) && (
            <p className="small">
              The previous job used a retired model. Select an approved model to
              submit a fresh generation.
            </p>
          )}
        {state.generationSelection?.documentaryEngine && (
          <p className="small">
            Submitted engine:{" "}
            {state.generationSelection.documentaryEngine ===
            MODULAR_DOCUMENTARY_ENGINE
              ? "Modular documentary (experimental)"
              : "Recoverable micro documentary (experimental)"}
          </p>
        )}
        {state.generationSelection?.provider === "vercel-ai-gateway" &&
          state.generationSelection.recoverSettledAttempts && (
            <p className="small">
              Submitted recovery: Up to three attempts under the original
              authorized reservation budget.
            </p>
          )}
        {state.pacingProfileId && (
          <p className="small">
            Submitted pacing: Kokoro af_sarah · 162.225 WPM · 1.0×
          </p>
        )}
        {canGenerate(state) && (
          <fieldset disabled={pending !== null || reconcile || !!pollError}>
            <legend>Generation provider</legend>
            {recoveryRequired && (
              <p className="notice">
                Retained GPT-5 technical checkpoint detected. Recovery requires
                GPT-5 with a new explicit budget. Previously accepted stages
                will be reused after journal verification. Local-only retry is
                unavailable.
              </p>
            )}
            <label>
              <select
                aria-label="Generation provider"
                disabled={recoveryRequired}
                value={provider}
                onChange={(event) => {
                  setProvider(
                    event.target.value === "vercel-ai-gateway"
                      ? "vercel-ai-gateway"
                      : "ollama",
                  );
                  setModular(false);
                  setRecoverSettled(false);
                  setAuthorized(false);
                }}
              >
                <option value="ollama">{labels.local}</option>
                <option value="vercel-ai-gateway">{labels.hosted}</option>
              </select>
            </label>
            <div
              className="notice small"
              aria-label="Provider capability and availability"
            >
              <strong>
                {provider === "ollama" ? labels.local : labels.hosted}
              </strong>
              <p>
                {provider === "ollama"
                  ? labels.localStatus
                  : labels.hostedStatus}
              </p>
              <p>
                {provider === "ollama"
                  ? labels.localDocumentary
                  : labels.hostedDocumentary}
              </p>
              <p>
                Scene proposals, narration corrections and AI choreography use
                the existing configured local model. Manual editing and
                rendering do not require hosted inference.
              </p>
              <p>
                Hosted free quota is not verified. No automatic paid fallback.
              </p>
            </div>
            {pacingAvailable && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={calibrated || technicalDocumentary}
                    disabled={technicalDocumentary}
                    onChange={(event) => {
                      setCalibrated(event.target.checked);
                      if (!event.target.checked) {
                        setMicro(false);
                        setModular(false);
                        setRecoverSettled(false);
                      }
                      setAuthorized(false);
                    }}
                  />
                  Use measured documentary pacing (Kokoro af_sarah, 1.0×)
                </label>
                <p className="muted small">
                  Experimental opt-in for English documentaries. Requires a
                  separately enabled, qualified Worker. The selected profile
                  binds the narration voice and speed; measured audio remains
                  authoritative. Local checkpoint retries must keep the same
                  pacing profile.
                </p>
                {technicalDocumentary && (
                  <p className="notice small">
                    This technical documentary uses the existing Detailed
                    section generator with mandatory standard artwork and
                    calibrated pacing. GPT-5 and GPT-5.2 may author a fresh
                    revision under an explicit hosted grant; media remains
                    local. A failed GPT-5 hybrid draft may resume its unchanged
                    checkpoint and accepted stages under a new bounded grant
                    after the Worker reconciles all prior settled journals.
                    Cross-provider and micro/modular recovery are not used.
                  </p>
                )}
                {calibrated && !technicalDocumentary && (
                  <>
                    <label>
                      <input
                        type="checkbox"
                        checked={micro}
                        onChange={(event) => {
                          setMicro(event.target.checked);
                          if (event.target.checked) setModular(false);
                          if (!event.target.checked) setRecoverSettled(false);
                          setAuthorized(false);
                        }}
                      />
                      Use recoverable micro documentary engine (experimental)
                    </label>
                    <p className="muted small">
                      Saves accepted objectives, narrations and visuals
                      individually. Requires explicit Worker enablement. Local
                      automatic retries resume the same job; a new submission
                      starts fresh. Hosted recovery is separately optional.
                      Measured audio and editorial review are still required.
                    </p>
                    {modularEnabled && provider === "vercel-ai-gateway" && (
                      <>
                        <label>
                          <input
                            type="checkbox"
                            checked={modular}
                            onChange={(event) => {
                              setModular(event.target.checked);
                              if (event.target.checked) setMicro(false);
                              setRecoverSettled(false);
                              setAuthorized(false);
                            }}
                          />
                          Use modular documentary engine (experimental · hosted)
                        </label>
                        <p className="muted small">
                          Generates independent episodes under one master
                          outline and one authorized budget. Each episode has up
                          to three bounded attempts; the entire job has one
                          queue attempt. Completed episodes are retained.
                          Interrupted jobs require inspection; a new submission
                          starts fresh.
                        </p>
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {provider === "vercel-ai-gateway" && (
              <>
                <label>
                  Hosted model
                  <select
                    disabled={recoveryRequired}
                    value={hostedModel}
                    onChange={(event) => {
                      const next = event.target.value;
                      setHostedModel(isApprovedHostedModel(next) ? next : "");
                      setInputRate("");
                      setOutputRate("");
                      setRateDate("");
                      setAuthorized(false);
                    }}
                  >
                    <option value="">Select a model</option>
                    {APPROVED_HOSTED_MODELS.filter(
                      (id) =>
                        !technicalDocumentary ||
                        isTechnicalDocumentaryHostedModel(id),
                    ).map((id) => (
                      <option key={id} value={id}>
                        {HOSTED_MODEL_CATALOG[id].label} ·{" "}
                        {HOSTED_MODEL_CATALOG[id].role}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="muted small">
                  Experimental hosted generation requires an enabled worker and
                  a server-side API key. Creative brief and narration data are
                  sent to Vercel AI Gateway and its routed model provider. Media
                  preparation and other AI actions keep their existing local
                  configuration. Each hosted submission requires an explicit
                  budget. Eligible technical recovery preserves accepted stages.
                </p>
                {documentaryEngine === MICRO_DOCUMENTARY_ENGINE && (
                  <>
                    <label>
                      <input
                        type="checkbox"
                        checked={recoverSettled}
                        onChange={(event) => {
                          setRecoverSettled(event.target.checked);
                          setAuthorized(false);
                        }}
                      />
                      Allow up to three total attempts under the original budget
                    </label>
                    <p className="muted small">
                      Requires the separately enabled hosted recovery worker.
                      Only settled generation failures can resume accepted
                      checkpoints. Unknown charges, missing journal records or
                      changed checkpoints block recovery. No budget renewal.
                    </p>
                  </>
                )}
                {model && (
                  <p className="muted small">
                    Verify the current input and output rates in the{" "}
                    <a
                      href={
                        "https://vercel.com/ai-gateway/models/" + hostedModel
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      official model listing
                    </a>
                    . Enter at least ${model.inputNanoUsd / 1000} input and $
                    {model.outputNanoUsd / 1000} output per million tokens to
                    meet the conservative reservation floors.
                  </p>
                )}
                <label>
                  Date prices verified (UTC)
                  <input
                    type="date"
                    value={rateDate}
                    onChange={(event) => {
                      setRateDate(event.target.value);
                      setAuthorized(false);
                    }}
                  />
                </label>
                {rateDate && !verifiedRateDate(rateDate) && (
                  <p className="notice error">
                    Enter a real verification date within the last seven days.
                  </p>
                )}
                <label>
                  Input USD per million tokens
                  <input
                    type="number"
                    min={(model?.inputNanoUsd ?? 1) / 1000}
                    step="0.001"
                    value={inputRate}
                    onChange={(event) => {
                      setInputRate(event.target.value);
                      setAuthorized(false);
                    }}
                  />
                </label>
                <label>
                  Output USD per million tokens
                  <input
                    type="number"
                    min={(model?.outputNanoUsd ?? 1) / 1000}
                    step="0.001"
                    value={outputRate}
                    onChange={(event) => {
                      setOutputRate(event.target.value);
                      setAuthorized(false);
                    }}
                  />
                </label>
                <label>
                  Maximum estimated reservation (USD, up to{" "}
                  {MAX_HOSTED_RUN_BUDGET_NANO_USD / 1e9})
                  <input
                    type="number"
                    min="0.01"
                    max={MAX_HOSTED_RUN_BUDGET_NANO_USD / 1e9}
                    step="0.01"
                    value={budget}
                    onChange={(event) => {
                      setBudget(event.target.value);
                      setAuthorized(false);
                    }}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={authorized}
                    onChange={(event) => setAuthorized(event.target.checked)}
                  />
                  I verified current prices, accept hosted data processing and
                  authorize this run. The local reservation is not a provider
                  billing cap.
                </label>
              </>
            )}
          </fieldset>
        )}
        <div className="generation-actions">
          {canGenerate(state) && (
            <button
              type="button"
              className="button primary"
              disabled={
                pending !== null ||
                reconcile ||
                !!pollError ||
                !selection.success
              }
              onClick={() => void act("generate")}
            >
              {pending === "generate"
                ? "Submitting…"
                : job
                  ? "Retry generation"
                  : "Generate storyboard"}
            </button>
          )}
          {canCancel(state) && (
            <button
              type="button"
              className="button secondary"
              disabled={pending !== null || reconcile || !!pollError}
              onClick={() => void act("cancel")}
            >
              {pending === "cancel" ? "Cancelling…" : "Cancel generation"}
            </button>
          )}
          <Link className="button secondary" href="/diagnostics">
            Diagnostics
          </Link>
        </div>
        {!board && (
          <p className="muted small">
            Start the worker in another terminal:{" "}
            <code>pnpm --filter @framepilot/worker start</code>. Leaving this
            page does not cancel a submitted job.
          </p>
        )}
      </div>
      {board && (
        <div className="storyboard-review">
          {state.authoredStoryboard && (
            <p className="notice small">
              Externally authored storyboard imported directly. No generation
              job or hosted inference grant was created. Review and approve the
              saved content before preparing media.
            </p>
          )}
          <div className="section-heading">
            <div>
              <h2>{board.title}</h2>
              <p className="muted">
                {board.scenes.length} scenes · {duration?.toFixed(1)} s
                estimated ·{" "}
                {state.revision.status === "approved" ? "Approved" : "Draft"}
              </p>
            </div>
            <span className="chip">Version {state.editVersion}</span>
          </div>
          <dl className="detail-list small">
            <div>
              <dt>Model</dt>
              <dd>{state.provenance.model ?? "Not recorded"}</dd>
            </div>
            <div>
              <dt>Prompt version</dt>
              <dd>{state.provenance.promptVersion ?? "Not recorded"}</dd>
            </div>
            <div>
              <dt>Target duration</dt>
              <dd>{state.revision.brief.targetDurationSec} s</dd>
            </div>
          </dl>
          <p className="muted small">
            Estimated duration is not measured narration length.{" "}
            {state.revision.status === "approved"
              ? "This approved revision is read-only. Fork a new draft to make changes."
              : "Review the saved content; use the storyboard editor to make changes."}
          </p>
          <ol className="scene-list">
            {board.scenes.map((scene, index) => (
              <li key={scene.id} className="scene-card">
                <div className="scene-heading">
                  <span className="scene-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <h3>Scene {index + 1}</h3>
                    <p className="muted small">
                      {scene.type.replaceAll("-", " ")} ·{" "}
                      {scene.estimatedDurationSec}s estimated
                    </p>
                  </div>
                </div>
                <div className="scene-visual">
                  <p className="eyebrow">Visual plan</p>
                  <SceneDescription scene={scene} />
                  <details className="saved-visual-properties">
                    <summary>All visual properties</summary>
                    <pre>{JSON.stringify(scene.props, null, 2)}</pre>
                  </details>
                </div>
                <div className="scene-narration">
                  <p className="eyebrow">Narration</p>
                  <p className="wrap-text">
                    {scene.narration || "No narration."}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
