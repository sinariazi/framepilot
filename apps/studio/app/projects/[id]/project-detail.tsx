"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  resolveSceneId,
  sceneIdForRevision,
  type WorkspaceSceneSelection,
} from "../../../lib/workspace-scene";
import type {
  ProjectDetailResponse,
  NarrationReformulationRequest,
  RevisionDetailResponse,
} from "@framepilot/schemas";
import {
  getProject,
  getRevision,
  forkRevision,
  errorMessage,
} from "../../../lib/studio-client";
import { visualSourceOptions } from "../../../lib/project-form";
import { GenerationPanel } from "./generation-panel";
import { AutomaticProductionPanel } from "./automatic-production-panel";
import { BrandBinding } from "./brand-binding";
import { BrandProductionPanel } from "./brand-production-panel";
import { getBinding, type StoredBrand } from "../../../lib/brand-client";
import { StoryboardEditor } from "./storyboard-editor";
import { MediaPanel } from "./media-panel";
import { RenderHistory } from "./render-history";
import {
  initialWorkspaceStage,
  stageSummary,
  workspaceStages,
  type WorkspaceStage,
} from "../../../lib/workspace-stage";
type Summary = ProjectDetailResponse["revisions"][number];
export function ProjectDetail({
  projectId,
  modularEnabled = false,
  localModel = null,
  hostedEnabled = false,
}: {
  projectId: string;
  modularEnabled?: boolean;
  localModel?: string | null;
  hostedEnabled?: boolean;
}) {
  const [data, setData] = useState<ProjectDetailResponse | null>(null);
  const [manualRevision, setManualRevision] = useState<string | null>(null);
  const [revision, setRevision] = useState<RevisionDetailResponse | null>(null);
  const [revisionId, setRevisionId] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [error, setError] = useState("");
  const [revisionError, setRevisionError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [editorDirty, setEditorDirty] = useState(false);
  const [brandBusy, setBrandBusy] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [brandState, setBrandState] = useState<{
    id: string;
    refresh: number;
    binding?: StoredBrand | null;
    error?: string;
  } | null>(null);
  useEffect(() => {
    if (!revisionId) return;
    const controller = new AbortController();
    void getBinding(revisionId, controller.signal)
      .then((binding) => {
        if (!controller.signal.aborted)
          setBrandState({ id: revisionId, refresh, binding });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setBrandState({
            id: revisionId,
            refresh,
            error: errorMessage(error),
          });
      });
    return () => controller.abort();
  }, [revisionId, refresh]);
  const [captionEditing, setCaptionEditing] = useState(false);
  const [illustrationEditing, setIllustrationEditing] = useState(false);
  const mediaEditing = captionEditing || illustrationEditing;
  const [sceneChoice, setSceneChoice] =
    useState<WorkspaceSceneSelection | null>(null);
  const [stageChoice, setStageChoice] = useState<{
    revisionId: string | undefined;
    stage: WorkspaceStage;
  } | null>(null);
  const [forkBusy, setForkBusy] = useState(false);
  const [forkUncertain, setForkUncertain] = useState(false);
  const [forkMessage, setForkMessage] = useState("");
  const forkLock = useRef(false);
  const stageNavigation = useRef<HTMLElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const pageRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    pageRequest.current = controller;
    void getProject(projectId, undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setForkUncertain(false);
        setRevisionId(
          result.project.currentDraftRevisionId ??
            [...result.revisions].sort(
              (a, b) => b.revisionNumber - a.revisionNumber,
            )[0]?.id,
        );
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      pageRequest.current?.abort();
      controller.abort();
    };
  }, [projectId, refresh]);
  useEffect(() => {
    if (!revisionId) return;
    const controller = new AbortController();
    void getRevision(revisionId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setRevision(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setRevisionError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setRevisionLoading(false);
      });
    return () => controller.abort();
  }, [revisionId, refresh]);
  const selected = revision?.revision.id === revisionId ? revision : null;
  const brand =
    brandState && brandState.id === revisionId && brandState.refresh === refresh
      ? brandState
      : null;
  const scopedSceneId = sceneIdForRevision(sceneChoice, revisionId);
  const approvedScenes =
    selected?.revision.status === "approved"
      ? (selected.revision.storyboard?.scenes ?? [])
      : [];
  const approvedSceneId = resolveSceneId(approvedScenes, scopedSceneId);
  const approvedScene = approvedScenes.find(
    (scene) => scene.id === approvedSceneId,
  );
  const selectScene = useCallback(
    (sceneId: string | undefined) => {
      if (!revisionId || mediaEditing) return;
      setSceneChoice((previous) =>
        previous?.revisionId === revisionId && previous.sceneId === sceneId
          ? previous
          : { revisionId, sceneId },
      );
    },
    [revisionId, mediaEditing],
  );
  function canLeaveCaptionEditor() {
    if (illustrationEditing) {
      window.alert("Illustration update is pending in Media.");
      return false;
    }
    if (!captionEditing) return true;
    window.alert("Save or discard subtitle edits in Media before continuing.");
    return false;
  }
  const stage =
    stageChoice && stageChoice.revisionId === revisionId
      ? stageChoice.stage
      : selected
        ? initialWorkspaceStage(selected)
        : "script";
  function revealStage(next: WorkspaceStage) {
    window.scrollTo({ top: 0, behavior: "auto" });
    stageNavigation.current
      ?.querySelector<HTMLButtonElement>('[data-stage="' + next + '"]')
      ?.focus({ preventScroll: true });
  }
  function navigate(next: WorkspaceStage) {
    if (brandBusy || (next !== stage && !canLeaveCaptionEditor())) return;
    setStageChoice({ revisionId, stage: next });
    if (next !== stage) revealStage(next);
  }
  function reload() {
    if (brandBusy || forkLock.current || !canLeaveCaptionEditor()) return;
    setForkMessage("");
    if (editorDirty && !window.confirm("Discard unsaved storyboard edits?"))
      return;
    pageRequest.current?.abort();
    setLoading(true);
    setError("");
    setRevisionError("");
    setRevision(null);
    setRefresh((n) => n + 1);
  }
  function choose(id: string, nextStage?: WorkspaceStage) {
    if (brandBusy || forkLock.current || !canLeaveCaptionEditor()) return;
    if (id === revisionId) {
      if (nextStage) navigate(nextStage);
      return;
    }
    setForkMessage("");
    if (editorDirty && !window.confirm("Discard unsaved storyboard edits?"))
      return;
    setRevisionLoading(true);
    setRevisionError("");
    setStageChoice(nextStage ? { revisionId: id, stage: nextStage } : null);
    setSceneChoice(null);
    setRevisionId(id);
    if (nextStage) revealStage(nextStage);
  }
  async function more() {
    if (!data?.nextCursor || loading || forkLock.current) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoading(true);
    setError("");
    try {
      const result = await getProject(
        projectId,
        data.nextCursor,
        controller.signal,
      );
      if (!controller.signal.aborted)
        setData((previous) =>
          previous
            ? {
                ...result,
                revisions: [
                  ...new Map(
                    [...previous.revisions, ...result.revisions].map((r) => [
                      r.id,
                      r,
                    ]),
                  ).values(),
                ],
              }
            : result,
        );
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  function approved(saved: RevisionDetailResponse) {
    setRevision(saved);
    setData((previous) =>
      previous
        ? {
            ...previous,
            project: { ...previous.project, currentDraftRevisionId: undefined },
            revisions: previous.revisions.map((r) =>
              r.id === saved.revision.id ? { ...r, status: "approved" } : r,
            ),
          }
        : previous,
    );
    setEditorDirty(false);
    navigate("media");
    setForkMessage(
      "Storyboard approved. Saved version " +
        saved.editVersion +
        " is immutable.",
    );
  }
  async function fork(reformulation?: NarrationReformulationRequest) {
    if (
      brandBusy ||
      !canLeaveCaptionEditor() ||
      !selected ||
      selected.revision.status !== "approved" ||
      !data ||
      data.project.currentDraftRevisionId ||
      forkUncertain ||
      forkLock.current ||
      loading ||
      revisionLoading
    )
      return;
    if (
      !window.confirm(
        reformulation
          ? "Create an editable draft with the proposed spoken wording? Review and approve it in Script. The approved revision and its recordings remain unchanged."
          : "Create a new editable draft from this approved revision? The approved revision will remain unchanged.",
      )
    )
      return;
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) return;
    forkLock.current = true;
    setForkBusy(true);
    setForkMessage("");
    setError("");
    try {
      const result = await forkRevision(selected.revision.id, reformulation);
      if (signal.aborted) return;
      if (
        result.projectId !== projectId ||
        result.sourceRevisionId !== selected.revision.id ||
        result.revisionId === selected.revision.id
      )
        throw Error("Unexpected fork response.");
      setForkMessage(
        "New draft created from revision " +
          selected.revision.revisionNumber +
          ".",
      );
      setLoading(true);
      setRevision(null);
      setRefresh((n) => n + 1);
    } catch (e) {
      if (!signal.aborted) {
        setForkUncertain(true);
        setForkMessage(
          "Fork could not be confirmed. Refresh the project before retrying. " +
            errorMessage(e),
        );
      }
    } finally {
      forkLock.current = false;
      if (!signal.aborted) setForkBusy(false);
    }
  }
  const summaries: Summary[] = data
    ? [...data.revisions].sort((a, b) => b.revisionNumber - a.revisionNumber)
    : [];
  const brief = selected?.revision.brief;
  if (
    selected?.automaticPrivateExport &&
    manualRevision !== selected.revision.id
  )
    return (
      <AutomaticProductionPanel
        key={selected.revision.id}
        initial={selected}
        onOpenWorkspace={() => {
          setManualRevision(selected.revision.id);
          reload();
        }}
      />
    );
  return (
    <div className="project-workspace" data-workspace-stage={stage}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Project workspace</p>
          <h1>{data?.project.title ?? "Project details"}</h1>
          <p className="muted">
            {brief?.topic ?? "Stored project and revision state."}
          </p>
          {selected && (
            <p className="small muted">
              Revision {selected.revision.revisionNumber} ·{" "}
              {selected.revision.status} · {brief?.targetDurationSec}s target
              {editorDirty ? " · Unsaved edits or operation pending" : ""}
              {captionEditing ? " · Finish subtitle editing in Media" : ""}
              {illustrationEditing ? " · Illustration update pending" : ""}
            </p>
          )}
        </div>
        <button
          className="button secondary"
          disabled={loading || forkBusy || brandBusy}
          onClick={reload}
        >
          Refresh
        </button>
      </div>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {loading && !data && (
        <p role="status" className="loading-state">
          Loading project…
        </p>
      )}
      {revisionError && (
        <div className="notice error" role="alert">
          {revisionError} Older records may not have a workflow revision.
        </div>
      )}
      {(revisionLoading || (!selected && !revisionError && revisionId)) && (
        <p role="status" className="muted">
          Loading revision…
        </p>
      )}
      {data && (
        <details className="workspace-context" open={!selected || undefined}>
          <summary>Creative brief and revisions</summary>
          <div className="detail-layout">
            <section className="panel">
              <h2>Creative brief</h2>
              {!revisionId && <p className="muted">No revision available.</p>}
              {brief && selected && (
                <>
                  <span className="chip">
                    {selected.revision.status === "approved"
                      ? "Approved"
                      : "Draft"}{" "}
                    · Revision {selected.revision.revisionNumber}
                  </span>
                  <h3 className="brief-topic">{brief.topic}</h3>
                  <dl className="detail-list">
                    <div>
                      <dt>Audience</dt>
                      <dd>{brief.audience}</dd>
                    </div>
                    <div>
                      <dt>Tone</dt>
                      <dd>{brief.tone}</dd>
                    </div>
                    <div>
                      <dt>Visual sources</dt>
                      <dd>
                        {brief.visualSources
                          ? brief.visualSources
                              .map(
                                (id) =>
                                  visualSourceOptions.find(
                                    (source) => source.id === id,
                                  )?.label ?? id,
                              )
                              .join(", ")
                          : "AI selection"}
                      </dd>
                    </div>
                    <div>
                      <dt>Target duration</dt>
                      <dd>{brief.targetDurationSec} seconds</dd>
                    </div>
                    <div>
                      <dt>Format</dt>
                      <dd>
                        {brief.format.width} × {brief.format.height} ·{" "}
                        {brief.format.fps} fps
                      </dd>
                    </div>
                    <div>
                      <dt>Theme</dt>
                      <dd>{selected.theme.name}</dd>
                    </div>
                    <div>
                      <dt>Language</dt>
                      <dd>{brief.language}</dd>
                    </div>
                    <div>
                      <dt>Storyboard</dt>
                      <dd>
                        {selected.revision.storyboard
                          ? selected.revision.storyboard.scenes.length +
                            " scenes"
                          : "Not generated"}
                      </dd>
                    </div>
                  </dl>
                  {brief.instructions && (
                    <>
                      <h3>Instructions</h3>
                      <p className="wrap-text">{brief.instructions}</p>
                    </>
                  )}
                </>
              )}
            </section>
            <section className="panel">
              <h2>Revisions</h2>
              <p className="muted">
                Select a revision to inspect its saved brief.
              </p>
              {!summaries.length && <p>No revisions loaded.</p>}
              <ul className="revision-list">
                {summaries.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      className={
                        r.id === revisionId
                          ? "revision-button selected"
                          : "revision-button"
                      }
                      disabled={forkBusy || brandBusy}
                      onClick={() => choose(r.id)}
                      aria-pressed={r.id === revisionId}
                    >
                      <strong>Revision {r.revisionNumber}</strong>
                      <span>{r.status}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {data.nextCursor && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={loading || forkBusy || brandBusy}
                  onClick={() => void more()}
                >
                  {loading ? "Loading…" : "Load more revisions"}
                </button>
              )}
              <dl className="detail-list small">
                <div>
                  <dt>Created</dt>
                  <dd>{new Date(data.project.createdAt).toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Updated</dt>
                  <dd>{new Date(data.project.updatedAt).toLocaleString()}</dd>
                </div>
              </dl>
            </section>
          </div>
        </details>
      )}
      {forkMessage && (
        <div className="notice" role="status">
          {forkMessage}
        </div>
      )}
      {data && (
        <div className="workspace-stage-bar">
          <div className="workspace-stage-context">
            <strong>
              {selected
                ? "Revision " +
                  selected.revision.revisionNumber +
                  " · " +
                  selected.revision.status
                : "Project workspace"}
            </strong>
            <span>
              {brief
                ? brief.format.width +
                  " × " +
                  brief.format.height +
                  " · " +
                  brief.targetDurationSec +
                  "s target"
                : "Select revision"}
            </span>
            {editorDirty && (
              <span className="workspace-edit-warning">
                Unsaved edits or operation pending
              </span>
            )}
            {captionEditing && (
              <span className="workspace-edit-warning" role="status">
                Save or discard subtitles in Media to change stages.
              </span>
            )}
          </div>
          <nav
            ref={stageNavigation}
            className="workspace-stages"
            aria-label="Production stages"
          >
            {workspaceStages.map((item) => (
              <button
                key={item}
                type="button"
                data-stage={item}
                aria-current={stage === item ? "step" : undefined}
                disabled={brandBusy || (mediaEditing && stage !== item)}
                onClick={() => navigate(item)}
              >
                <strong>{item}</strong>
                <span>
                  {brand?.binding &&
                  selected?.revision.status === "approved" &&
                  item !== "script"
                    ? item === "media"
                      ? "Branded narration"
                      : item === "preview"
                        ? "Measured brand plan"
                        : "Branded output"
                    : stageSummary(item, selected)}
                </span>
              </button>
            ))}
          </nav>
        </div>
      )}
      <div className="workspace-stage-content" hidden={stage !== "script"}>
        {selected?.revision.status === "approved" && (
          <section
            id="approved-script"
            className="panel"
            aria-labelledby="approved-title"
          >
            <div className="section-heading">
              <div>
                <p className="eyebrow">Approved storyboard</p>
                <h2 id="approved-title">Ready for media production</h2>
                <p className="muted">
                  Revision {selected.revision.revisionNumber} · Version{" "}
                  {selected.editVersion} · Read-only
                </p>
              </div>
              <span className="chip">Approved</span>
            </div>
            <p className="muted small">
              Approved{" "}
              {selected.revision.approvedAt
                ? new Date(selected.revision.approvedAt).toLocaleString()
                : ""}
              . The script is locked. To change spoken words, create an editable
              revision, edit its narration, approve it and prepare media again.
            </p>
            {approvedScene && (
              <div className="scene-narration">
                <label className="field">
                  Approved scene
                  <select
                    value={approvedSceneId}
                    onChange={(event) => selectScene(event.target.value)}
                  >
                    {approvedScenes.map((scene, index) => (
                      <option key={scene.id} value={scene.id}>
                        Scene {index + 1} · {scene.type.replaceAll("-", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="eyebrow">Approved narration · read-only</p>
                <p className="wrap-text">{approvedScene.narration}</p>
              </div>
            )}
            <div className="generation-actions">
              <button
                type="button"
                className="button primary"
                disabled={
                  forkBusy ||
                  forkUncertain ||
                  loading ||
                  revisionLoading ||
                  !data ||
                  !!data.project.currentDraftRevisionId
                }
                onClick={() => void fork()}
              >
                {forkBusy ? "Creating draft…" : "Edit script in new revision"}
              </button>
              {data?.project.currentDraftRevisionId && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={forkBusy || brandBusy}
                  onClick={() => choose(data.project.currentDraftRevisionId!)}
                >
                  Open existing draft
                </button>
              )}
            </div>
            {data?.project.currentDraftRevisionId && (
              <p className="muted small">
                Only one editable draft is allowed per project.
              </p>
            )}
          </section>
        )}
        {selected && brand?.binding !== undefined && (
          <BrandBinding
            key={selected.revision.id}
            state={selected}
            binding={brand.binding}
            disabled={editorDirty || forkBusy || loading || revisionLoading}
            onBusy={setBrandBusy}
            onApplied={(binding, saved) => {
              setBrandState({ id: saved.revision.id, refresh, binding });
              setRevision(saved);
              setEditorEpoch((value) => value + 1);
            }}
          />
        )}
        {selected && brand?.error && (
          <p className="notice error" role="alert">
            {brand.error}
          </p>
        )}
        <fieldset className="brand-editor-lock" disabled={brandBusy}>
          {selected && (
            <GenerationPanel
              key={"generation-" + selected.revision.id}
              state={selected}
              onUpdate={setRevision}
              modularEnabled={modularEnabled}
              localModel={localModel}
              hostedEnabled={hostedEnabled}
            />
          )}
          {selected?.revision.status === "draft" &&
            selected.revision.storyboard &&
            (selected.generation?.status === "completed" ||
              selected.sourceRevisionId ||
              selected.authoredStoryboard) && (
              <StoryboardEditor
                key={"editor-" + selected.revision.id + "-" + editorEpoch}
                state={selected}
                initial={selected.revision.storyboard}
                selectedSceneId={scopedSceneId}
                onSelectScene={selectScene}
                onUpdate={setRevision}
                onDirty={setEditorDirty}
                onApproved={approved}
              />
            )}
        </fieldset>
      </div>
      {stage !== "script" &&
        (!selected || selected.revision.status !== "approved") && (
          <div className="notice">
            {stage === "export"
              ? "Select an approved revision to render a new export. Existing project history remains available below."
              : "Generate and approve a storyboard before preparing or previewing media."}{" "}
            <button
              type="button"
              className="button secondary"
              onClick={() => navigate("script")}
            >
              Open script
            </button>
          </div>
        )}
      {selected?.revision.status === "approved" && brand?.binding && (
        <BrandProductionPanel
          key={selected.revision.id + "-" + brand.binding.sha256}
          state={selected}
          binding={brand.binding}
          stage={stage}
          onBusy={setBrandBusy}
          onNavigate={navigate}
        />
      )}
      {selected?.revision.status === "approved" &&
        stage !== "script" &&
        !brand && (
          <p role="status" className="notice">
            Checking the saved brand binding…
          </p>
        )}
      {selected?.revision.status === "approved" &&
        stage !== "script" &&
        brand?.error && (
          <p role="alert" className="notice error">
            {brand.error}
          </p>
        )}
      {selected?.revision.status === "approved" &&
        selected.revision.storyboard &&
        brand?.binding === null && (
          <MediaPanel
            key={"media-" + selected.revision.id}
            state={selected}
            stage={stage}
            selectedSceneId={approvedSceneId}
            onSelectScene={selectScene}
            captionEditing={captionEditing}
            onCaptionEditingChange={setCaptionEditing}
            illustrationEditing={illustrationEditing}
            onIllustrationEditingChange={setIllustrationEditing}
            onOpenScript={() => navigate("script")}
            correctionActionLabel={
              data?.project.currentDraftRevisionId
                ? "Open existing draft for correction"
                : "Correct duration with AI"
            }
            correctionActionDisabled={
              forkBusy || forkUncertain || loading || revisionLoading || !data
            }
            onCorrectDuration={() => {
              if (data?.project.currentDraftRevisionId)
                choose(data.project.currentDraftRevisionId, "script");
              else void fork();
            }}
            onReformulate={(proposal) => void fork(proposal)}
            reformulationDisabled={
              !!data?.project.currentDraftRevisionId ||
              forkBusy ||
              forkUncertain ||
              loading ||
              revisionLoading ||
              !data
            }
            onOpenMedia={() => navigate("media")}
            onOpenPreview={() => navigate("preview")}
            onUpdate={setRevision}
          />
        )}
      <div className="workspace-stage-content" hidden={stage !== "export"}>
        {data && (
          <RenderHistory
            key={projectId}
            projectId={projectId}
            selectedRevisionId={selected?.revision.id}
            currentJobId={selected?.render?.id}
            currentStatus={selected?.render?.status}
            currentExportId={selected?.exportId ?? undefined}
            currentPanelAvailable={
              selected?.revision.status === "approved" &&
              !!selected.revision.storyboard &&
              brand?.binding === null
            }
            onChoose={(id) => choose(id, "export")}
          />
        )}
      </div>
    </div>
  );
}
