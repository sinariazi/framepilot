"use client";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  LIMITS,
  suggestNarrationReformulation,
  QWEN_AUTHORED_PACING_PROFILE_ID,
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
import { ObjectAnimationEditor } from "./object-animation-editor";
import { resolveSceneId } from "../../../lib/workspace-scene";
import { reviewStoryboard } from "../../../lib/visual-review";
import { reviewNarration } from "../../../lib/editorial-review";
import { SceneProposalPanel } from "./scene-proposal-panel";

function focusSceneButton(list: HTMLOListElement | null, id: string) {
  const button = Array.from(
    list?.querySelectorAll<HTMLButtonElement>("button[data-scene-id]") ?? [],
  ).find((item) => item.dataset.sceneId === id);
  if (!button || button.matches(":disabled")) return;
  button.focus({ preventScroll: true });
  if (document.activeElement === button) {
    button.scrollIntoView({ block: "center", inline: "nearest" });
  }
}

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
  const sceneList = useRef<HTMLOListElement>(null);
  const pendingSceneFocus = useRef<string | undefined>(undefined);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const actionFocus = useRef<HTMLButtonElement | null>(null);
  const dirty = JSON.stringify(board) !== JSON.stringify(baseline);
  const externalChange =
    state.editVersion !== version || state.revision.status !== "draft";
  const blocked = pending || proposalBusy || uncertain || externalChange;
  const issues = validateStoryboard(board);
  const approvalErrors = approvalIssues(board);
  const visualFindings = reviewStoryboard(board);
  const editorialFindings = board.scenes.flatMap((scene, index) =>
    reviewNarration(scene.narration).map((finding) => ({
      ...finding,
      sceneId: scene.id,
      sceneNumber: index + 1,
    })),
  );
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const index = board.scenes.findIndex((scene) => scene.id === selectedId);
  const selected = board.scenes[index];
  const speechSuggestions =
    state.authoredPacingProfileId === QWEN_AUTHORED_PACING_PROFILE_ID
      ? board.scenes.flatMap((scene, i) => {
          const proposal = suggestNarrationReformulation(scene);
          return proposal &&
            proposal.proposed.length <= LIMITS.maxNarrationChars
            ? [{ sceneId: scene.id, sceneNumber: i + 1, proposal }]
            : [];
        })
      : [];
  const selectedSpeech = speechSuggestions.find(
    (item) => item.sceneId === selected?.id,
  );

  useLayoutEffect(() => {
    const id = pendingSceneFocus.current;
    if (id === undefined) return;
    pendingSceneFocus.current = undefined;
    if (id === selectedId) focusSceneButton(sceneList.current, id);
  }, [board, selectedId]);
  useLayoutEffect(() => {
    if (pending || !actionFocus.current) return;
    const trigger = actionFocus.current;
    actionFocus.current = null;
    // Do not steal focus if the creator moved elsewhere during the request.
    if (
      document.activeElement !== document.body &&
      document.activeElement !== trigger
    )
      return;
    if (!trigger.isConnected) return;
    if (
      trigger.matches(":disabled") ||
      document.activeElement === document.body
    ) {
      const target = error
        ? errorRef.current
        : message
          ? statusRef.current
          : trigger;
      target?.focus();
    }
  }, [pending, error, message]);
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
      pendingSceneFocus.current = id;
      setSelectedId(id);
      setMessage(
        (duplicate ? "Duplicated" : "Added") +
          " scene " +
          (next.scenes.findIndex((scene) => scene.id === id) + 1) +
          " of " +
          next.scenes.length +
          ".",
      );
    }
  }
  function reorder(offset: -1 | 1) {
    if (!selected) return;
    const next = moveScene(board, selected.id, offset);
    if (next === board) return;
    update(next);
    pendingSceneFocus.current = selected.id;
    setMessage(
      "Moved scene to position " +
        (index + offset + 1) +
        " of " +
        next.scenes.length +
        ".",
    );
  }
  function deleteSelected() {
    if (!selected || board.scenes.length <= 1) return;
    if (!window.confirm("Delete this scene from the draft?")) return;
    const next = removeScene(board, selected.id);
    if (next === board) return;
    const nextIndex = Math.min(index, next.scenes.length - 1);
    const id = next.scenes[nextIndex]?.id;
    update(next);
    pendingSceneFocus.current = id;
    setSelectedId(id);
    setMessage(
      "Deleted scene " +
        (index + 1) +
        ". Selected scene " +
        (nextIndex + 1) +
        " of " +
        next.scenes.length +
        ".",
    );
  }
  async function save(trigger: HTMLButtonElement) {
    if (locked.current || blocked || !dirty || issues.length) return;
    actionFocus.current = document.activeElement === trigger ? trigger : null;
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
  async function reload(trigger: HTMLButtonElement) {
    if (locked.current || proposalBusy) return;
    if (
      dirty &&
      !window.confirm("Discard unsaved edits and load the saved storyboard?")
    )
      return;
    actionFocus.current = document.activeElement === trigger ? trigger : null;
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
        <div ref={errorRef} tabIndex={-1} className="notice error" role="alert">
          {error}
        </div>
      )}
      <p
        ref={statusRef}
        tabIndex={-1}
        className="muted editor-status"
        role="status"
      >
        {message}
      </p>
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
            <ol
              ref={sceneList}
              className="revision-list"
              aria-label="Storyboard scenes"
            >
              {board.scenes.map((scene, i) => (
                <li key={scene.id}>
                  <button
                    type="button"
                    className={
                      scene.id === selectedId
                        ? "revision-button selected"
                        : "revision-button"
                    }
                    data-scene-id={scene.id}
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
                    onClick={() => reorder(-1)}
                  >
                    Move up
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={index === board.scenes.length - 1}
                    onClick={() => reorder(1)}
                  >
                    Move down
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={board.scenes.length <= 1}
                    onClick={deleteSelected}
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
                    disabled={
                      selected.type === "diagram" && !!(selected.objectAnimation || selected.authoredMotion)
                    }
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
              {selectedSpeech && (
                <div className="notice small">
                  <strong>Suggested spoken wording</strong>
                  <p>{selectedSpeech.proposal.proposed}</p>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={blocked}
                    onClick={() =>
                      update(
                        replaceScene(board, {
                          ...selected,
                          narration: selectedSpeech.proposal.proposed,
                        }),
                      )
                    }
                  >
                    Use suggested wording
                  </button>
                  <p>
                    Review meaning, word count and phrase bindings before
                    saving. This is not synthesized audio evidence.
                  </p>
                </div>
              )}
              <SceneProperties
                scene={selected}
                onChange={(scene) => update(replaceScene(board, scene))}
              />
              {selected.type === "diagram" && selected.authoredMotion && (
                <div className="notice small">
                  <strong>Authored narration-synchronized motion</strong>
                  <p>These explicit directions are compiled against measured captions without generative AI. Keep their spoken phrases and diagram targets intact when editing.</p>
                  <ol>
                    {selected.authoredMotion.anchors.map((anchor, index) => (
                      <li key={index}>{anchor.type + " " + ("edge" in anchor ? anchor.edge : anchor.nodeId) + (anchor.type === "state" ? " → " + anchor.status : anchor.type === "move" ? " → " + anchor.direction : "")}: &quot;{anchor.phrase}&quot;</li>
                    ))}
                  </ol>
                </div>
              )}
              {selected.type === "diagram" &&
                !selected.authoredMotion &&
                "objectVersion" in selected.props && (
                  <ObjectAnimationEditor
                    key={selected.id}
                    scene={selected}
                    diagram={selected.props}
                    fps={board.format.fps}
                    onChange={(scene) => update(replaceScene(board, scene))}
                  />
                )}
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
          onClick={(event) => void reload(event.currentTarget)}
        >
          Reload saved storyboard
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!dirty || blocked || issues.length > 0}
          onClick={(event) => void save(event.currentTarget)}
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
                        if (!finding.sceneId) return;
                        setSelectedId(finding.sceneId);
                        focusSceneButton(sceneList.current, finding.sceneId);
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
        <div className="notice" aria-labelledby="editorial-review-heading">
          <strong id="editorial-review-heading">
            Factual and editorial review
          </strong>
          <p className="small">
            Review all claims against reliable sources, including numbers,
            qualifiers and assumptions. The limited English arithmetic and
            numerical hints below are advisory; they do not certify facts, and
            technical approval is not publication approval.
            {dirty
              ? " Findings reflect the unsaved draft."
              : " Findings reflect the saved storyboard."}
          </p>
          {editorialFindings.length === 0 ? (
            <p className="small">
              No matching numerical patterns. Claims remain unverified.
            </p>
          ) : (
            <ul>
              {editorialFindings.map((finding) => (
                <li key={finding.sceneId + ":" + finding.code}>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={blocked}
                    onClick={() => {
                      setSelectedId(finding.sceneId);
                      focusSceneButton(sceneList.current, finding.sceneId);
                    }}
                  >
                    Scene {finding.sceneNumber}
                  </button>{" "}
                  {finding.message}
                </li>
              ))}
            </ul>
          )}
          <p className="small">
            Resolve material factual errors before publication. Correct the
            script in a new draft if the revision is already approved.
          </p>
        </div>
        {speechSuggestions.length > 0 && (
          <div className="notice">
            <strong>Spoken wording review</strong>
            <p>
              These known technical phrases may be ambiguous when spoken. Review
              the suggested wording before approving.
            </p>
            <ul>
              {speechSuggestions.map((item) => (
                <li key={item.sceneId}>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={blocked}
                    onClick={() => {
                      setSelectedId(item.sceneId);
                      focusSceneButton(sceneList.current, item.sceneId);
                    }}
                  >
                    Scene {item.sceneNumber}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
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
