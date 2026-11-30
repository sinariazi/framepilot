"use client";
import { useState, useEffect, useRef } from "react";
import {
  LIMITS,
  type RevisionDetailResponse,
  type Storyboard,
  type SceneType,
} from "@framepilot/schemas";
import {
  changeSceneType,
  duplicateScene,
  insertScene,
  moveScene,
  newScene,
  removeScene,
  replaceScene,
  sceneTypes,
  validateStoryboard,
  approvalIssues,
  proposalApprovalBlock,
} from "../../../lib/storyboard-editor";
import {
  saveStoryboard,
  approveRevision,
  listSceneProposals,
  getRevision,
  errorMessage,
  StudioApiError,
} from "../../../lib/studio-client";
import { SceneProperties } from "./scene-properties";
import { resolveSceneId } from "../../../lib/workspace-scene";
import { reviewStoryboard } from "../../../lib/visual-review";
import { SceneProposalPanel } from "./scene-proposal-panel";

export function StoryboardEditor({
  state,
  initial,
  selectedSceneId,
  onSelectScene: setSelectedId,
  onUpdate,
  onDirty,
  onApproved,
}: {
  state: RevisionDetailResponse;
  initial: Storyboard;
  selectedSceneId: string | undefined;
  onSelectScene: (id: string | undefined) => void;
  onUpdate: (value: RevisionDetailResponse) => void;
  onDirty: (dirty: boolean) => void;
  onApproved: (value: RevisionDetailResponse) => void;
}) {
  const [board, setBoard] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [version, setVersion] = useState(state.editVersion);
  const selectedId = resolveSceneId(board.scenes, selectedSceneId);
  const [pending, setPending] = useState(false);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const locked = useRef(false);
  const alive = useRef(true);
  const dirty = JSON.stringify(board) !== JSON.stringify(baseline);
  const externalChange =
    state.editVersion !== version || state.revision.status !== "draft";
  const blocked = pending || proposalBusy || uncertain || externalChange;
  const issues = validateStoryboard(board);
  const approvalErrors = approvalIssues(board);
  const visualFindings = reviewStoryboard(board);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const index = board.scenes.findIndex((scene) => scene.id === selectedId);
  const selected = board.scenes[index];
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      onDirty(false);
    };
  }, [onDirty]);
  useEffect(() => {
    onDirty(dirty || pending || proposalBusy);
  }, [dirty, pending, proposalBusy, onDirty]);
  useEffect(() => {
    if (!dirty && !pending && !proposalBusy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const navigate = (e: MouseEvent) => {
      const element =
        e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (
        element &&
        !window.confirm("Leave the editor? Unsaved changes may be lost.")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty, pending, proposalBusy]);
  function update(next: Storyboard) {
    setBoard(next);
    setReviewConfirmed(false);
    setMessage("");
    setError("");
  }
  function add(duplicate = false) {
    const id = crypto.randomUUID();
    const next =
      duplicate && selected
        ? duplicateScene(board, selected.id, id)
        : insertScene(board, newScene(id), selected?.id);
    if (next !== board) {
      update(next);
      setSelectedId(id);
    }
  }
  async function save() {
    if (locked.current || blocked || !dirty || issues.length) return;
    locked.current = true;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const result = await saveStoryboard(state.revision.id, {
        expectedVersion: version,
        storyboard: board,
      });
      if (!alive.current) return;
      if (
        result.revision.id !== state.revision.id ||
        !result.revision.storyboard ||
        result.editVersion !== version + 1
      )
        throw Error("Unexpected save result");
      setBoard(result.revision.storyboard);
      setBaseline(result.revision.storyboard);
      setVersion(result.editVersion);
      setUncertain(false);
      onUpdate({ ...state, ...result });
      setMessage("Saved version " + result.editVersion + ".");
    } catch (e) {
      if (alive.current) {
        setError(
          e instanceof StudioApiError && e.status === 409
            ? "The saved revision changed. Your local edits are retained; reload the saved version before editing again."
            : errorMessage(e),
        );
        setUncertain(
          !(e instanceof StudioApiError) || e.status >= 500 || e.status === 409,
        );
      }
    } finally {
      locked.current = false;
      if (alive.current) setPending(false);
    }
  }
  async function approve() {
    if (
      locked.current ||
      blocked ||
      dirty ||
      approvalErrors.length ||
      !reviewConfirmed
    )
      return;
    locked.current = true;
    setPending(true);
    setError("");
    setMessage("");
    let attempted = false;
    try {
      const proposals = await listSceneProposals(state.revision.id);
      if (!alive.current) return;
      const reason = proposalApprovalBlock(proposals, version);
      if (reason) {
        setError(reason);
        return;
      }
      if (
        !window.confirm(
          "Approve saved version " +
            version +
            "? This revision becomes immutable. Further changes require a new draft.",
        )
      )
        return;
      attempted = true;
      const result = await approveRevision(state.revision.id, version);
      if (!alive.current) return;
      if (
        result.revision.id !== state.revision.id ||
        result.revision.status !== "approved" ||
        result.editVersion !== version + 1 ||
        !result.revision.storyboard
      )
        throw Error("Unexpected approval response.");
      onApproved({ ...state, ...result });
    } catch (e) {
      if (alive.current) {
        setError(
          attempted
            ? "Approval could not be confirmed. Reload the saved storyboard before retrying. " +
                errorMessage(e)
            : errorMessage(e),
        );
        if (attempted) setUncertain(true);
      }
    } finally {
      locked.current = false;
      if (alive.current) setPending(false);
    }
  }
  async function reload() {
    if (locked.current || proposalBusy) return;
    if (
      dirty &&
      !window.confirm("Discard unsaved edits and load the saved storyboard?")
    )
      return;
    locked.current = true;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const saved = await getRevision(state.revision.id);
      if (!alive.current) return;
      if (!saved.revision.storyboard) throw Error("Missing storyboard");
      setBoard(saved.revision.storyboard);
      setReviewConfirmed(false);
      setBaseline(saved.revision.storyboard);
      setVersion(saved.editVersion);
      setSelectedId(
        resolveSceneId(saved.revision.storyboard.scenes, selectedId),
      );
      setUncertain(false);
      onUpdate(saved);
      setMessage("Saved storyboard reloaded.");
    } catch (e) {
      if (alive.current) setError(errorMessage(e));
    } finally {
      locked.current = false;
      if (alive.current) setPending(false);
    }
  }
  return (
    <section className="panel editor-panel" aria-labelledby="editor-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Step 2 · Review and edit</p>
          <h2 id="editor-heading">Storyboard editor</h2>
          <p className="muted">
            {board.scenes.length} scenes ·{" "}
            {board.scenes
              .reduce((sum, scene) => sum + scene.estimatedDurationSec, 0)
              .toFixed(1)}{" "}
            s estimated · Saved version {version}
          </p>
        </div>
        <span className="chip">
          {dirty ? "Unsaved changes" : "Saved draft"}
        </span>
      </div>
      {externalChange && (
        <div className="notice error" role="alert">
          The persisted revision changed. Reload before saving. Local edits are
          retained.
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <p className="muted" role="status">
          {message}
        </p>
      )}
      <fieldset disabled={blocked} className="editor-fieldset">
        <label className="field">
          Storyboard title
          <input
            value={board.title}
            maxLength={160}
            onChange={(e) => update({ ...board, title: e.target.value })}
          />
        </label>
        <div className="editor-layout">
          <div className="editor-scenes">
            <h3>Scenes</h3>
            <ol className="revision-list">
              {board.scenes.map((scene, i) => (
                <li key={scene.id}>
                  <button
                    type="button"
                    className={
                      scene.id === selectedId
                        ? "revision-button selected"
                        : "revision-button"
                    }
                    aria-pressed={scene.id === selectedId}
                    onClick={() => setSelectedId(scene.id)}
                  >
                    <strong>
                      {i + 1}. {scene.type.replaceAll("-", " ")}
                    </strong>
                    <span>{scene.estimatedDurationSec}s</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="generation-actions">
              <button
                type="button"
                className="button secondary"
                disabled={board.scenes.length >= LIMITS.maxScenes}
                onClick={() => add()}
              >
                Add scene
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={!selected || board.scenes.length >= LIMITS.maxScenes}
                onClick={() => add(true)}
              >
                Duplicate
              </button>
            </div>
          </div>
          {selected && (
            <div className="editor-fields">
              <div className="section-heading">
                <h3>Scene {index + 1}</h3>
                <div className="generation-actions">
                  <button
                    type="button"
                    className="button secondary"
                    disabled={index === 0}
                    onClick={() => update(moveScene(board, selected.id, -1))}
                  >
                    Move up
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={index === board.scenes.length - 1}
                    onClick={() => update(moveScene(board, selected.id, 1))}
                  >
                    Move down
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={board.scenes.length <= 1}
                    onClick={() => {
                      if (window.confirm("Delete this scene from the draft?")) {
                        const next = removeScene(board, selected.id);
                        update(next);
                        setSelectedId(
                          next.scenes[Math.min(index, next.scenes.length - 1)]
                            ?.id,
                        );
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
              <div className="form-grid">
                <label className="field">
                  Visual type
                  <select
                    value={selected.type}
                    onChange={(e) => {
                      if (
                        window.confirm(
                          "Replace the visual properties? Narration and duration will be kept.",
                        )
                      )
                        update(
                          replaceScene(
                            board,
                            changeSceneType(
                              selected,
                              e.target.value as SceneType,
                            ),
                          ),
                        );
                    }}
                  >
                    {sceneTypes.map((type) => (
                      <option key={type} value={type}>
                        {type.replaceAll("-", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Estimated seconds
                  <input
                    type="number"
                    min={0.1}
                    max={120}
                    step={0.1}
                    value={
                      Number.isFinite(selected.estimatedDurationSec)
                        ? selected.estimatedDurationSec
                        : ""
                    }
                    onChange={(e) =>
                      update(
                        replaceScene(board, {
                          ...selected,
                          estimatedDurationSec: e.target.valueAsNumber,
                        }),
                      )
                    }
                  />
                </label>
              </div>
              <label className="field">
                Narration
                <textarea
                  rows={5}
                  maxLength={LIMITS.maxNarrationChars}
                  value={selected.narration}
                  onChange={(e) =>
                    update(
                      replaceScene(board, {
                        ...selected,
                        narration: e.target.value,
                      }),
                    )
                  }
                />
              </label>
              <SceneProperties
                scene={selected}
                onChange={(scene) => update(replaceScene(board, scene))}
              />
            </div>
          )}
        </div>
      </fieldset>
      {issues.length > 0 && (
        <div className="notice error" role="alert">
          <strong>Fix validation errors before saving.</strong>
          <ul>
            {issues.slice(0, 10).map((issue, i) => (
              <li key={i}>{issue}</li>
            ))}
          </ul>
          {issues.length > 10 && <p>{issues.length - 10} more errors.</p>}
        </div>
      )}
      <div className="form-actions">
        <button
          type="button"
          className="button secondary"
          disabled={pending || proposalBusy}
          onClick={() => void reload()}
        >
          Reload saved storyboard
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!dirty || blocked || issues.length > 0}
          onClick={() => void save()}
        >
          {pending ? "Working…" : "Save changes"}
        </button>
      </div>
      <p className="muted small">
        Save before leaving. Only the saved version can be approved.
      </p>
      <SceneProposalPanel
        revisionId={state.revision.id}
        version={version}
        scene={selected}
        scenes={board.scenes}
        projectId={state.revision.projectId}
        sourceRevisionId={state.sourceRevisionId}
        onSelectScene={setSelectedId}
        disabled={dirty || blocked || issues.length > 0}
        onBusy={setProposalBusy}
        onAccepted={(saved) => {
          if (!saved.revision.storyboard) {
            setUncertain(true);
            return;
          }
          setBoard(saved.revision.storyboard);
          setReviewConfirmed(false);
          setBaseline(saved.revision.storyboard);
          setVersion(saved.editVersion);
          setUncertain(false);
          setError("");
          setMessage("Saved version " + saved.editVersion + ".");
          onUpdate(saved);
        }}
        onUncertain={() => {
          setUncertain(true);
          setError(
            "The acceptance result may have changed the saved storyboard. Reload before making further edits.",
          );
        }}
      />
      <section className="proposal-panel" aria-labelledby="approval-title">
        <div>
          <p className="eyebrow">Step 3 · Final review</p>
          <h3 id="approval-title">Approve storyboard</h3>
          <p className="muted">
            Approval locks the saved storyboard for production. Review all
            narration, visuals and numerical claims. Estimated durations may
            change during audio preparation.
          </p>
        </div>
        <div className="notice" aria-labelledby="visual-review-heading">
          <strong id="visual-review-heading">
            Visual review · {visualFindings.length} advisory{" "}
            {visualFindings.length === 1 ? "item" : "items"}
          </strong>
          <p className="small">
            These limited checks do not verify facts or visual meaning. Review
            all scenes yourself. Advisories do not block approval.
          </p>
          {visualFindings.length === 0 ? (
            <p className="small">No issues identified by these checks.</p>
          ) : (
            <ul>
              {visualFindings.map((finding) => (
                <li key={(finding.sceneId ?? "board") + ":" + finding.code}>
                  {finding.sceneId && (
                    <button
                      type="button"
                      className="button secondary"
                      disabled={blocked}
                      onClick={() => {
                        setSelectedId(finding.sceneId);
                        document
                          .getElementById("editor-heading")
                          ?.scrollIntoView({ block: "start" });
                      }}
                    >
                      Scene{" "}
                      {board.scenes.findIndex(
                        (scene) => scene.id === finding.sceneId,
                      ) + 1}
                    </button>
                  )}{" "}
                  {finding.message}
                </li>
              ))}
            </ul>
          )}
        </div>
        {dirty && <p className="notice">Save your changes before approval.</p>}
        {approvalErrors.length > 0 && (
          <div className="notice error" role="alert">
            <strong>Resolve before approval</strong>
            <ul>
              {approvalErrors.slice(0, 10).map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={reviewConfirmed}
            disabled={blocked || dirty || !!approvalErrors.length}
            onChange={(e) => setReviewConfirmed(e.target.checked)}
          />{" "}
          I have reviewed this saved storyboard, including all narration and
          visual properties.
        </label>
        <div className="generation-actions">
          <button
            type="button"
            className="button primary"
            disabled={
              blocked || dirty || !!approvalErrors.length || !reviewConfirmed
            }
            onClick={() => void approve()}
          >
            Approve saved version {version}
          </button>
        </div>
        <p className="muted small">
          Active regeneration and pending proposals for this version must be
          resolved first. Approved revisions cannot be edited; fork a new draft
          for changes.
        </p>
      </section>
    </section>
  );
}
