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
  errorMessage,
} from "../../../lib/studio-client";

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
  disabled,
  onBusy,
  onAccepted,
  onUncertain,
}: {
  revisionId: string;
  version: number;
  scene: Scene | undefined;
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
  const jobs = data?.jobs ?? [];
  const running = jobs.find(active);
  const review =
    jobs.find((item) => item.job.id === reviewId) ??
    jobs.find((item) => item.proposal?.decision === "pending") ??
    jobs[0];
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
    action: "submit" | "cancel" | "accept" | "reject",
    item?: SceneProposalJob,
  ) {
    if (
      locked.current ||
      !data ||
      readError ||
      ((action === "submit" || action === "accept") && disabled)
    )
      return;
    if (action === "submit" && (!scene || running || !instructions.trim()))
      return;
    if (
      action === "accept" &&
      (!item?.proposal ||
        item.proposal.decision !== "pending" ||
        item.request.expectedVersion !== version)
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
      if (action === "submit" && scene) {
        const submitted = await submitSceneProposal(revisionId, {
          expectedVersion: version,
          sceneId: scene.id,
          instructions,
        });
        if (!alive.current) return;
        if (
          submitted.revisionId !== revisionId ||
          submitted.kind !== "regenerate-scene"
        )
          throw Error("Unexpected proposal submission.");
        setReviewId(submitted.jobId);
        setMessage(
          "Regeneration request submitted. The saved storyboard is unchanged.",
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
  const stale = !!review && review.request.expectedVersion !== version;
  return (
    <section className="proposal-panel" aria-labelledby="proposal-title">
      <div className="section-heading">
        <div>
          <h3 id="proposal-title">Regenerate a scene with AI</h3>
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
      <label className="field">
        Instructions for {scene ? scene.id : "selected scene"}
        <textarea
          rows={3}
          maxLength={1000}
          value={instructions}
          disabled={busy || disabled}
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
          {review.job.status === "failed" && (
            <p role="alert" className="notice error">
              Generation failed ({review.job.errorCode ?? "unknown"}). Check the
              worker and Ollama. Submit a new request to retry.
            </p>
          )}
          {proposal && (
            <>
              <div className="proposal-comparison">
                <SceneReview scene={proposal.original} title="Original scene" />
                <SceneReview
                  scene={proposal.proposed}
                  title="Proposed replacement"
                />
              </div>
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
                  <div className="generation-actions">
                    <button
                      className="button primary"
                      type="button"
                      disabled={disabled || busy || !!readError || stale}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Accept and save this replacement? Only the selected scene will change.",
                          )
                        )
                          void act("accept", review);
                      }}
                    >
                      Accept replacement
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
