"use client";
import { useState, useEffect, useRef } from "react";
import type {
  Scene,
  SceneProposalJob,
  SceneProposalListResponse,
  RevisionDetailResponse,
} from "@framepilot/schemas";
import {
  listSceneProposals,
  submitSceneProposal,
  cancelGeneration,
  decideSceneProposal,
  getRevision,
  getFrozenManifest,
  errorMessage,
} from "../../../lib/studio-client";
import {
  correctionFailureGuidance,
  correctionSceneStatus,
  correctionWordReview,
  recoverCorrectionPlan,
} from "../../../lib/correction-review";
import { matchesMediaManifest } from "../../../lib/media-state";
import { reviewNarrationReplacement } from "../../../lib/editorial-review";
import type { VideoManifest } from "@framepilot/schemas";

const active = (item: SceneProposalJob) =>
  item.job.status === "queued" || item.job.status === "running";
function label(item: SceneProposalJob) {
  if (item.proposal)
    return item.proposal.decision === "pending"
      ? "Ready for review"
      : item.proposal.decision;
  return item.job.cancelRequestedAt && active(item)
    ? "Cancellation requested"
    : item.job.status;
}
function SceneReview({ scene, title }: { scene: Scene; title: string }) {
  return (
    <div className="proposal-scene">
      <h4>{title}</h4>
      <span className="chip">
        {scene.type.replaceAll("-", " ")} · {scene.estimatedDurationSec}s
      </span>
      <p className="eyebrow">Narration</p>
      <p className="wrap-text">{scene.narration}</p>
      <details open>
        <summary>Visual properties</summary>
        <pre>{JSON.stringify(scene.props, null, 2)}</pre>
      </details>
    </div>
  );
}
export function SceneProposalPanel({
  revisionId,
  version,
  scene,
  scenes,
  projectId,
  sourceRevisionId,
  onSelectScene,
  disabled,
  onBusy,
  onAccepted,
  onUncertain,
}: {
  revisionId: string;
  version: number;
  scene: Scene | undefined;
  scenes: readonly Scene[];
  projectId: string;
  sourceRevisionId: string | null;
  onSelectScene: (id: string) => void;
  disabled: boolean;
  onBusy: (value: boolean) => void;
  onAccepted: (value: RevisionDetailResponse) => void;
  onUncertain: () => void;
}) {
  const [instructions, setInstructions] = useState("");
  const [data, setData] = useState<SceneProposalListResponse | null>(null);
  const [reviewId, setReviewId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [message, setMessage] = useState("");
  const [refresh, setRefresh] = useState(0);
  const locked = useRef(false);
  const alive = useRef(false);
  const [source, setSource] = useState<{
    key: string;
    parent?: RevisionDetailResponse;
    manifest?: VideoManifest;
    error?: string;
  } | null>(null);
  const sourceKey = JSON.stringify([projectId, sourceRevisionId, refresh]);
  const recovered = source?.key === sourceKey ? source : null;
  const parentManifest = recovered?.manifest;
  const plan =
    recovered?.parent && parentManifest && sourceRevisionId
      ? recoverCorrectionPlan(
          projectId,
          sourceRevisionId,
          recovered.parent,
          parentManifest,
        )
      : null;
  const jobs = data?.jobs ?? [];
  const running = jobs.find(active);
  const review =
    jobs.find((item) => item.job.id === reviewId) ??
    jobs.find((item) => item.proposal?.decision === "pending") ??
    jobs[0];
  const selectedTarget = plan?.corrections.find(
    (entry) => entry.sceneId === scene?.id,
  );
  const selectedStatus =
    parentManifest && selectedTarget
      ? correctionSceneStatus(
          parentManifest,
          selectedTarget.sceneId,
          selectedTarget.targetWords,
          scene,
          version,
          jobs,
        )
      : null;
  const pendingReview = jobs.some(
    (item) =>
      item.request.expectedVersion === version &&
      item.proposal?.decision === "pending",
  );
  const animated = scene?.type === "diagram" && !!scene.objectAnimation;
  const canCorrect =
    !animated &&
    !!data &&
    !disabled &&
    !busy &&
    !readError &&
    !running &&
    !pendingReview &&
    !!selectedTarget &&
    selectedStatus === "Ready";
  useEffect(() => {
    if (!sourceRevisionId) return;
    const controller = new AbortController();
    async function loadSource(id: string) {
      try {
        const parent = await getRevision(id, controller.signal);
        if (controller.signal.aborted) return;
        if (
          parent.revision.id !== id ||
          parent.revision.projectId !== projectId ||
          parent.revision.status !== "approved"
        )
          throw Error("Measured source identity mismatch.");
        if (!parent.manifestId || parent.media?.status !== "completed") {
          setSource({ key: sourceKey, parent });
          return;
        }
        const result = await getFrozenManifest(id, controller.signal);
        if (controller.signal.aborted) return;
        if (!matchesMediaManifest(parent, result.manifest))
          throw Error("Measured source snapshot changed.");
        setSource({ key: sourceKey, parent, manifest: result.manifest });
      } catch (error) {
        if (!controller.signal.aborted)
          setSource({ key: sourceKey, error: errorMessage(error) });
      }
    }
    void loadSource(sourceRevisionId);
    return () => controller.abort();
  }, [sourceRevisionId, projectId, sourceKey]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      onBusy(false);
    };
  }, [onBusy]);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function read() {
      try {
        const result = await listSceneProposals(revisionId, controller.signal);
        if (controller.signal.aborted || locked.current) return;
        setData(result);
        setReadError("");
        if (result.jobs.some(active))
          timer = setTimeout(() => void read(), 1500);
      } catch (e) {
        if (controller.signal.aborted || locked.current) return;
        setReadError(errorMessage(e));
        timer = setTimeout(() => void read(), 4000);
      }
    }
    void read();
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [revisionId, refresh, busy]);
  async function act(
    action: "submit" | "correct" | "cancel" | "accept" | "reject",
    item?: SceneProposalJob,
  ) {
    if (
      locked.current ||
      !data ||
      readError ||
      ((action === "submit" || action === "correct" || action === "accept") &&
        disabled)
    )
      return;
    if (
      action === "submit" &&
      (animated || !scene || running || !instructions.trim())
    )
      return;
    if (
      action === "correct" &&
      (!canCorrect || !scene || !selectedTarget || !plan)
    )
      return;
    if (
      action === "accept" &&
      (!item?.proposal ||
        item.proposal.decision !== "pending" ||
        item.request.expectedVersion !== version ||
        (!!item.request.correction &&
          item.request.correction.sourceManifestId !== parentManifest?.id))
    )
      return;
    if (action === "reject" && item?.proposal?.decision !== "pending") return;
    if (
      action === "cancel" &&
      (!item || !active(item) || item.job.cancelRequestedAt)
    )
      return;
    locked.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    setMessage("");
    try {
      if ((action === "submit" || action === "correct") && scene) {
        const correction =
          action === "correct" && selectedTarget && plan
            ? {
                sourceManifestId: plan.manifestId,
                targetWords: selectedTarget.targetWords,
              }
            : undefined;
        if (action === "correct" && !correction) return;
        const submitted = await submitSceneProposal(revisionId, {
          expectedVersion: version,
          sceneId: scene.id,
          instructions: correction
            ? "Measured duration correction"
            : instructions,
          correction,
        });
        if (!alive.current) return;
        if (
          submitted.revisionId !== revisionId ||
          submitted.kind !== "regenerate-scene"
        )
          throw Error("Unexpected proposal submission.");
        setReviewId(submitted.jobId);
        setMessage(
          correction
            ? "Narration correction submitted. The saved storyboard is unchanged."
            : "Regeneration request submitted. The saved storyboard is unchanged.",
        );
      } else if (action === "cancel" && item) {
        const cancelled = await cancelGeneration(item.job.id);
        if (!alive.current) return;
        if (cancelled.id !== item.job.id || cancelled.revisionId !== revisionId)
          throw Error("Unexpected cancellation.");
        setMessage(
          cancelled.status === "cancelled"
            ? "Regeneration cancelled."
            : "Cancellation request submitted.",
        );
      } else if (item && (action === "accept" || action === "reject")) {
        const decided = await decideSceneProposal(item.job.id, action);
        if (!alive.current) return;
        if (
          decided.jobId !== item.job.id ||
          decided.revisionId !== revisionId ||
          decided.decision !== (action === "accept" ? "accepted" : "rejected")
        )
          throw Error("Unexpected decision.");
        if (action === "accept") {
          const saved = await getRevision(revisionId);
          if (!alive.current) return;
          if (
            saved.revision.id !== revisionId ||
            !saved.revision.storyboard ||
            saved.editVersion !== decided.acceptedVersion
          )
            throw Error("Saved version changed after acceptance.");
          onAccepted(saved);
          setMessage("Accepted and saved version " + saved.editVersion + ".");
        } else setMessage("Proposal rejected. Storyboard unchanged.");
      }
    } catch (e) {
      if (alive.current) {
        setError(
          errorMessage(e) + " Review refreshed job status before retrying.",
        );
        if (action === "accept") onUncertain();
      }
    } finally {
      locked.current = false;
      if (alive.current) {
        setData(null);
        setBusy(false);
        onBusy(false);
        setRefresh((n) => n + 1);
      }
    }
  }
  const proposal = review?.proposal;
  const editorialFindings = proposal
    ? reviewNarrationReplacement(
        proposal.original.narration,
        proposal.proposed.narration,
      )
    : [];
  const failureGuidance = review ? correctionFailureGuidance(review) : null;
  const stale = !!review && review.request.expectedVersion !== version;
  const sourceUnavailable =
    !!review?.request.correction &&
    review.request.correction.sourceManifestId !== parentManifest?.id;
  const wordReview = proposal?.correction
    ? correctionWordReview(
        proposal.original.narration,
        proposal.proposed.narration,
        proposal.correction.targetWords,
      )
    : null;
  return (
    <section className="proposal-panel" aria-labelledby="proposal-title">
      <div className="section-heading">
        <div>
          <h3 id="proposal-title">AI scene proposals</h3>
          <p className="muted">
            Generate a replacement for the selected saved scene. Review it
            before accepting.
          </p>
        </div>
        <button
          className="button secondary"
          type="button"
          disabled={busy}
          onClick={() => {
            setData(null);
            setRefresh((n) => n + 1);
          }}
        >
          Refresh proposals
        </button>
      </div>
      {disabled && !busy && (
        <p className="notice small">
          Save or reload your storyboard before requesting or accepting a
          proposal.
        </p>
      )}
      {animated && (
        <p className="notice small">
          Remove the explicit animation plan and save before requesting AI
          regeneration or narration correction for this scene.
        </p>
      )}
      {sourceRevisionId && (
        <div
          className="generation-status"
          aria-label="Measured narration correction"
        >
          <h4>Correct duration with AI</h4>
          {!recovered ? (
            <p role="status">Loading measured parent revision…</p>
          ) : recovered.error ? (
            <p role="alert" className="notice error">
              {recovered.error} Refresh proposals to recover the source.
            </p>
          ) : !parentManifest ? (
            <p className="muted small">
              The parent revision has no completed measured media.
            </p>
          ) : !plan ? (
            <p className="muted small">
              No out-of-tolerance measured correction plan is available for this
              parent.
            </p>
          ) : (
            <>
              <p className="muted small">
                Source revision {recovered.parent?.revision.revisionNumber} ·{" "}
                {plan.measuredTimelineSec.toFixed(2)}s measured /{" "}
                {plan.targetSec}s target. Estimated plan:{" "}
                {plan.estimatedTimelineSec.toFixed(2)}s. Keep the original
                voice, speed and scene order.
              </p>
              <p>
                Review one narration-only proposal at a time. Changed scenes
                require new measurement before further correction. The approved
                parent stays unchanged.
              </p>
              {plan.corrections.length === 0 && (
                <p>No useful bounded word adjustments were found.</p>
              )}
              <ul className="revision-list">
                {plan.corrections.map((entry) => {
                  const current = scenes.find(
                    (item) => item.id === entry.sceneId,
                  );
                  const status = correctionSceneStatus(
                    parentManifest,
                    entry.sceneId,
                    entry.targetWords,
                    current,
                    version,
                    jobs,
                  );
                  return (
                    <li key={entry.sceneId}>
                      <button
                        type="button"
                        className={
                          scene?.id === entry.sceneId
                            ? "revision-button selected"
                            : "revision-button"
                        }
                        disabled={!current || busy}
                        aria-pressed={scene?.id === entry.sceneId}
                        onClick={() => onSelectScene(entry.sceneId)}
                      >
                        <strong>
                          Source scene {entry.sceneNumber} ·{" "}
                          {entry.currentWords} → {entry.targetWords} words
                        </strong>
                        <span>
                          {entry.measuredAudioSec.toFixed(2)}s measured ·{" "}
                          {status}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!plan.estimatedWithinTolerance && (
                <p className="notice small">
                  The bounded plan may remain outside tolerance.
                </p>
              )}
              {pendingReview && (
                <p className="muted small">
                  Accept or reject the current saved-version proposal before
                  requesting another correction.
                </p>
              )}
              <div className="generation-actions">
                <button
                  type="button"
                  className="button primary"
                  disabled={!canCorrect}
                  onClick={() => void act("correct")}
                >
                  {selectedTarget
                    ? "Generate narration correction for selected scene"
                    : "Select a planned scene"}
                </button>
              </div>
            </>
          )}
        </div>
      )}
      <label className="field">
        Instructions for {scene ? scene.id : "selected scene"}
        <textarea
          rows={3}
          maxLength={1000}
          value={instructions}
          disabled={busy || disabled || animated}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="For example: illustrate the idea with a simple diagram and concise narration."
        />
      </label>
      <div className="generation-actions">
        <button
          className="button primary"
          type="button"
          disabled={
            disabled ||
            animated ||
            busy ||
            !data ||
            !!readError ||
            !!running ||
            !scene ||
            !instructions.trim()
          }
          onClick={() => void act("submit")}
        >
          {busy ? "Working…" : "Generate replacement"}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {readError && (
        <div className="notice error" role="alert">
          {readError} · Retrying status checks.
        </div>
      )}
      {!data && !readError && (
        <p role="status" className="muted">
          Loading saved proposals…
        </p>
      )}
      {running && (
        <div className="generation-status">
          <strong role="status">
            {running.request.sceneId}: {label(running)}
          </strong>
          <div className="generation-progress">
            <progress
              aria-label="Regeneration progress"
              max={100}
              value={running.job.progress}
            />
            <span>{running.job.progress}%</span>
          </div>
          <p className="muted small">
            Attempt {running.job.attempt}/{running.job.maxAttempts}. Queued jobs
            require the local worker.
          </p>
          <div>
            <button
              type="button"
              className="button secondary"
              disabled={busy || !!readError || !!running.job.cancelRequestedAt}
              onClick={() => void act("cancel", running)}
            >
              Cancel regeneration
            </button>
          </div>
        </div>
      )}
      {data && !jobs.length && (
        <p className="muted">No regeneration requests for this revision.</p>
      )}
      {jobs.length > 0 && (
        <label className="field">
          Review a saved request
          <select
            value={review?.job.id ?? ""}
            disabled={busy}
            onChange={(e) => setReviewId(e.target.value)}
          >
            {jobs.map((item) => (
              <option key={item.job.id} value={item.job.id}>
                {item.request.correction ? "Narration · " : "Scene · "}
                {item.request.sceneId} · {label(item)} · v
                {item.request.expectedVersion} ·{" "}
                {new Date(item.job.createdAt).toLocaleString()}
              </option>
            ))}
          </select>
        </label>
      )}
      {data?.hasMore && (
        <p className="muted small">
          Showing up to 50 requests, active and pending first. Older records
          remain in the database.
        </p>
      )}
      {review && (
        <div className="proposal-review">
          <p>
            <strong>{review.request.sceneId}</strong> · {label(review)} · Source
            version {review.request.expectedVersion}
          </p>
          <p className="muted wrap-text">{review.request.instructions}</p>
          {review.request.correction && (
            <p className="muted small">
              Narration-only correction · target{" "}
              {review.request.correction.targetWords} words · source manifest{" "}
              {review.request.correction.sourceManifestId}
            </p>
          )}
          {failureGuidance ? (
            <div className="notice error" role="alert">
              <p>{failureGuidance.summary}</p>
              <p>{failureGuidance.nextStep}</p>
              <p className="wrap-text">Job ID: {failureGuidance.jobId}</p>
              <details>
                <summary>Diagnose the correction failure</summary>
                <p>
                  For Docker, inspect recent worker logs with{" "}
                  <code>docker compose logs --tail=200 worker</code>; for a
                  native worker, inspect its terminal. Match the job ID.
                </p>
                <ul>
                  <li>
                    Rejected narration.rewrite.attempt events with a
                    proposedWords count outside the allowed range mean the
                    candidate missed the word bounds. Do not relax the bounds.
                  </li>
                  <li>
                    INVALID_JSON or SCHEMA_INVALID without a rejected word count
                    may indicate an invalid structured response. Check the
                    matching events before diagnosing.
                  </li>
                  <li>
                    UNAVAILABLE, MODEL_NOT_FOUND, HTTP_ERROR or TIMEOUT indicate
                    provider problems. Check Diagnostics, the local Ollama
                    service and installed model before retrying.
                  </li>
                  <li>
                    Context, validation or publication failures require checking
                    the current saved draft and measured source.
                  </li>
                </ul>
                <p>
                  If logs are unavailable, the exact cause remains unknown.
                  After repeated word-bound failures, edit narration manually,
                  save and review it, approve the revision and prepare media
                  again before using a new measured correction plan. A word
                  target is not a guarantee of speech duration.
                </p>
              </details>
            </div>
          ) : review.job.status === "failed" ? (
            <p role="alert" className="notice error">
              Generation failed ({review.job.errorCode ?? "unknown"}). Check the
              worker and Ollama. Submit a new request to retry.
            </p>
          ) : null}
          {proposal && (
            <>
              <div className="proposal-comparison">
                <SceneReview scene={proposal.original} title="Original scene" />
                <SceneReview
                  scene={proposal.proposed}
                  title="Proposed replacement"
                />
              </div>
              <div className="notice">
                <strong>Editorial comparison</strong>
                <p className="small">
                  Compare facts, numerical values, qualifiers and assumptions
                  with reliable sources. Even unchanged claims may be incorrect.
                  These limited advisory checks do not establish factual
                  accuracy or semantic equivalence.
                </p>
                {editorialFindings.length ? (
                  <ul>
                    {editorialFindings.map((finding, i) => (
                      <li key={i}>{finding.message}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="small">
                    No matching numerical patterns. Claims remain unverified.
                  </p>
                )}
              </div>
              {wordReview && (
                <div className="notice">
                  <p>
                    Original: {wordReview.currentWords} words · Target:{" "}
                    {wordReview.targetWords} · Proposed:{" "}
                    {wordReview.proposedWords}
                  </p>
                  <p>
                    {wordReview.withinWordTarget
                      ? "Preferred word target met."
                      : "Preferred word target missed; bounded alternative available for review."}{" "}
                    Actual duration is unknown until synthesis. Check meaning,
                    factual claims and continuity before accepting.
                  </p>
                </div>
              )}
              <p className="muted small">
                Model: {proposal.model} · Prompt: {proposal.promptVersion} ·
                Inference attempts: {proposal.attempts}. Review numerical claims
                and visual properties.
              </p>
              {proposal.decision === "pending" && (
                <>
                  {stale && (
                    <div className="notice error" role="alert">
                      This proposal belongs to an older saved version and cannot
                      be accepted. Reject it and generate a new one.
                    </div>
                  )}
                  {sourceUnavailable && (
                    <p className="notice error" role="alert">
                      The measured source is unavailable or has changed. Refresh
                      proposals or reject this correction; acceptance is
                      blocked.
                    </p>
                  )}
                  <div className="generation-actions">
                    <button
                      className="button primary"
                      type="button"
                      disabled={
                        disabled ||
                        busy ||
                        !!readError ||
                        stale ||
                        sourceUnavailable
                      }
                      onClick={() => {
                        if (
                          window.confirm(
                            "Accept and save this replacement? Only the selected scene will change.",
                          )
                        )
                          void act("accept", review);
                      }}
                    >
                      {proposal.correction
                        ? "Accept narration correction"
                        : "Accept replacement"}
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      disabled={busy || !!readError}
                      onClick={() => void act("reject", review)}
                    >
                      Reject proposal
                    </button>
                  </div>
                </>
              )}
              {proposal.decision === "accepted" && (
                <p role="status">
                  Accepted in version {proposal.acceptedVersion}.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
