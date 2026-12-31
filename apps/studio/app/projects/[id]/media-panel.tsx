"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { EditorialProductionReview } from "./editorial-production-review";
import { MediaReadiness } from "./media-readiness";
import { durationReview } from "../../../lib/duration-review";
import { durationCorrectionPlan } from "../../../lib/duration-correction";
import { DurationComparison } from "./duration-comparison";
import { VoicePreview } from "./voice-preview";
import { CaptionEditor } from "./caption-editor";
import { CaptionRecoveryEditor } from "./caption-recovery-editor";
import { IllustrationEditor } from "./illustration-editor";
import { MediaRegeneration } from "./media-regeneration";
import { ExportPanel } from "./export-panel";
import type { WorkspaceStage } from "../../../lib/workspace-stage";
import { resolveSceneId } from "../../../lib/workspace-scene";
import {
  DEFAULT_NARRATION_SETTINGS,
  suggestNarrationReformulation,
  QWEN_AUTHORED_PACING_PROFILE_ID,
  type NarrationReformulationRequest,
  NarrationSettingsSchema,
  type NarrationSettings,
  type RevisionDetailResponse,
  type VideoManifest,
} from "@framepilot/schemas";
import {
  getRevision,
  submitMediaPreparation,
  cancelGeneration,
  getFrozenManifest,
  getIllustrationCapability,
  assetContentUrl,
  errorMessage,
} from "../../../lib/studio-client";
import {
  canPrepareMedia,
  canCancelMedia,
  mediaActive,
  mediaStatus,
  qwenMediaIssue,
  matchesMediaManifest,
} from "../../../lib/media-state";

const VideoPreview = dynamic(
  () => import("./video-preview").then((module) => module.VideoPreview),
  { ssr: false, loading: () => <p role="status">Loading video preview…</p> },
);

function seconds(ms: number) {
  return (ms / 1000).toFixed(2) + " s";
}
function PreparedMedia({
  manifest,
  editable,
  onSaved,
  onOpenScript,
  selectedSceneId,
  onSelectScene,
  captionEditing,
  onCaptionEditingChange,
  illustrationEnabled,
  illustrationEditing,
  onIllustrationEditingChange,
  onIllustrationRefresh,
}: {
  manifest: VideoManifest;
  editable: boolean;
  onSaved: (manifestId: string, restoreFocus: boolean) => Promise<void>;
  onOpenScript: () => void;
  selectedSceneId: string | undefined;
  onSelectScene: (id: string | undefined) => void;
  captionEditing: boolean;
  onCaptionEditingChange: (editing: boolean) => void;
  illustrationEnabled: boolean;
  illustrationEditing: boolean;
  onIllustrationEditingChange: (editing: boolean) => void;
  onIllustrationRefresh: () => Promise<void>;
}) {
  const audioRefs = useRef(new Map<string, HTMLAudioElement>());
  const [audioError, setAudioError] = useState<string[]>([]);
  const focusedId = resolveSceneId(
    manifest.scenes.map((entry) => entry.scene),
    selectedSceneId,
  );
  useEffect(() => {
    const audio = focusedId ? audioRefs.current.get(focusedId) : undefined;
    return () => audio?.pause();
  }, [focusedId]);
  return (
    <div className="storyboard-review">
      <div className="section-heading">
        <div>
          <h3>Prepared scene media</h3>
          <p className="muted">
            {manifest.scenes.length} scenes ·{" "}
            {seconds((manifest.durationInFrames * 1000) / manifest.format.fps)}{" "}
            total measured timeline
          </p>
        </div>
        <span className="chip">Frozen manifest</span>
      </div>
      <p className="muted small">
        Audio and captions are read from the immutable prepared snapshot. Edit
        subtitles to correct on-screen text or timing only. To change spoken
        words, edit the script in a new revision. Saving subtitles preserves the
        audio and creates a new immutable snapshot.
      </p>
      <label className="field">
        Inspect prepared scene
        <select
          value={focusedId ?? ""}
          disabled={captionEditing || illustrationEditing}
          onChange={(event) => onSelectScene(event.target.value)}
        >
          {manifest.scenes.map((entry, index) => (
            <option key={entry.scene.id} value={entry.scene.id}>
              Scene {index + 1} · {entry.scene.type.replaceAll("-", " ")}
            </option>
          ))}
        </select>
      </label>
      {captionEditing && (
        <p className="notice" role="status">
          Save or discard subtitles before changing scenes or stages.
        </p>
      )}
      <ol className="scene-list">
        {manifest.scenes.map((entry, i) =>
          entry.scene.id === focusedId ? (
            <li className="scene-card" key={entry.scene.id}>
              <div className="scene-heading">
                <span className="scene-number">{i + 1}</span>
                <div>
                  <h3>{entry.scene.id}</h3>
                  <p className="muted small">
                    Narration {seconds(entry.audioDurationMs ?? 0)} ·{" "}
                    {entry.captions.length} cues
                  </p>
                </div>
              </div>
              <div className="scene-narration">
                <p className="eyebrow">Approved narration script · locked</p>
                <p className="wrap-text">{entry.scene.narration}</p>
                <p className="muted small">
                  This is what the voice reads.{" "}
                  <button
                    type="button"
                    className="workspace-text-link"
                    onClick={onOpenScript}
                  >
                    Change spoken words in a new revision
                  </button>
                  .
                </p>
                <p className="eyebrow">Generated voice audio</p>
                {entry.audioAssetId && (
                  <audio
                    className="scene-audio"
                    controls
                    preload="none"
                    aria-label={"Narration for scene " + (i + 1)}
                    ref={(element) => {
                      if (element)
                        audioRefs.current.set(entry.scene.id, element);
                      else audioRefs.current.delete(entry.scene.id);
                    }}
                    src={assetContentUrl(entry.audioAssetId)}
                    onPlay={() => {
                      for (const [id, element] of audioRefs.current)
                        if (id !== entry.scene.id) element.pause();
                    }}
                    onError={() =>
                      setAudioError((old) =>
                        old.includes(entry.scene.id)
                          ? old
                          : [...old, entry.scene.id],
                      )
                    }
                  />
                )}
                {audioError.includes(entry.scene.id) && (
                  <p role="alert" className="notice error">
                    Audio unavailable. Check local asset integrity and reload
                    the project.
                  </p>
                )}
                <details className="media-captions">
                  <summary>
                    Review {entry.captions.length} subtitle cues
                  </summary>
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Start</th>
                        <th scope="col">End</th>
                        <th scope="col">Caption</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entry.captions.map((cue) => (
                        <tr key={cue.id}>
                          <td>{seconds(cue.startMs)}</td>
                          <td>{seconds(cue.endMs)}</td>
                          <td>{cue.text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
                {illustrationEnabled && entry.scene.type === "typography" && (
                  <IllustrationEditor
                    manifest={manifest}
                    entry={entry}
                    disabled={!editable || captionEditing}
                    onEditingChange={onIllustrationEditingChange}
                    onRefresh={onIllustrationRefresh}
                  />
                )}
                {editable && !illustrationEditing && (
                  <CaptionEditor
                    manifest={manifest}
                    entry={entry}
                    onSaved={onSaved}
                    onEditingChange={onCaptionEditingChange}
                  />
                )}
              </div>
            </li>
          ) : null,
        )}
      </ol>
    </div>
  );
}

export function MediaPanel({
  state,
  onUpdate,
  stage,
  onOpenScript,
  correctionActionLabel,
  correctionActionDisabled,
  onCorrectDuration,
  onReformulate,
  reformulationDisabled,
  onOpenMedia,
  onOpenPreview,
  selectedSceneId,
  onSelectScene,
  captionEditing,
  onCaptionEditingChange,
  illustrationEditing,
  onIllustrationEditingChange,
}: {
  state: RevisionDetailResponse;
  onUpdate: (value: RevisionDetailResponse) => void;
  stage: WorkspaceStage;
  onOpenScript: () => void;
  correctionActionLabel: string;
  correctionActionDisabled: boolean;
  onCorrectDuration: () => void;
  onReformulate: (proposal: NarrationReformulationRequest) => void;
  reformulationDisabled: boolean;
  onOpenMedia: () => void;
  onOpenPreview: () => void;
  selectedSceneId: string | undefined;
  onSelectScene: (id: string | undefined) => void;
  captionEditing: boolean;
  onCaptionEditingChange: (editing: boolean) => void;
  illustrationEditing: boolean;
  onIllustrationEditingChange: (editing: boolean) => void;
}) {
  const id = state.revision.id;
  const [illustrationEnabled, setIllustrationEnabled] = useState(false);
  const mediaRoot = useRef<HTMLDivElement>(null);
  const captionStatus = useRef<HTMLParagraphElement>(null);
  const captionFocusRequest = useRef<string | null>(null);
  const [captionSavedId, setCaptionSavedId] = useState<string | null>(null);
  const [regenerationLocked, setRegenerationLocked] = useState(true);
  useEffect(() => {
    const root = mediaRoot.current;
    root
      ?.querySelectorAll<HTMLMediaElement>("audio, video")
      .forEach((element) => element.pause());
    return () =>
      root
        ?.querySelectorAll<HTMLMediaElement>("audio, video")
        .forEach((element) => element.pause());
  }, [stage]);
  const active = mediaActive(state);
  const [selection, setSelection] = useState<NarrationSettings | null>(null);
  const settings =
    selection ?? state.narrationSettings ?? DEFAULT_NARRATION_SETTINGS;
  const validSettings = NarrationSettingsSchema.safeParse(settings).success;
  const [busy, setBusy] = useState<"submit" | "cancel" | "refresh" | null>(
    null,
  );
  const [reconcile, setReconcile] = useState(false);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [manifestError, setManifestError] = useState("");
  const [manifest, setManifest] = useState<VideoManifest | null>(null);
  const [refresh, setRefresh] = useState(0);
  const lock = useRef(false);
  const life = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (busy || (!active && !reconcile)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const current = await getRevision(id, controller.signal);
        if (controller.signal.aborted || lock.current) return;
        onUpdate(current);
        setPollError("");
        setReconcile(false);
        if (mediaActive(current)) timer = setTimeout(() => void poll(), 1500);
      } catch (e) {
        if (controller.signal.aborted || lock.current) return;
        setPollError(errorMessage(e));
        timer = setTimeout(() => void poll(), 4000);
      }
    }
    timer = setTimeout(() => void poll(), reconcile ? 0 : 1500);
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [id, active, busy, reconcile, onUpdate]);
  const manifestId = state.manifestId;
  const completed = state.media?.status === "completed";
  useEffect(() => {
    if (!completed) return;
    const controller = new AbortController();
    void getIllustrationCapability(controller.signal)
      .then(({ enabled }) => {
        if (!controller.signal.aborted) setIllustrationEnabled(enabled);
      })
      .catch(() => {
        if (!controller.signal.aborted) setIllustrationEnabled(false);
      });
    return () => controller.abort();
  }, [completed, refresh]);
  useEffect(() => {
    if (!manifestId || !completed) return;
    const controller = new AbortController();
    void getFrozenManifest(id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (
          result.manifest.id !== manifestId ||
          result.manifest.revisionId !== id
        )
          throw Error("Manifest identity mismatch.");
        setManifest(result.manifest);
        setManifestError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setManifestError(errorMessage(e));
      });
    return () => controller.abort();
  }, [id, manifestId, completed, refresh]);
  async function act(action: "submit" | "cancel" | "refresh") {
    if (lock.current || (action !== "refresh" && (reconcile || pollError)))
      return;
    const signal = life.current?.signal;
    if (!signal || signal.aborted) return;
    lock.current = true;
    setBusy(action);
    setError("");
    try {
      const current = await getRevision(id, signal);
      if (signal.aborted) return;
      onUpdate(current);
      if (action === "submit" && canPrepareMedia(current)) {
        const result = await submitMediaPreparation(
          id,
          NarrationSettingsSchema.parse(settings),
        );
        if (signal.aborted) return;
        if (result.revisionId !== id || result.kind !== "prepare-media")
          throw Error("Unexpected media submission.");
      } else if (
        action === "cancel" &&
        canCancelMedia(current) &&
        current.media
      ) {
        const result = await cancelGeneration(current.media.id);
        if (signal.aborted) return;
        if (
          result.id !== current.media.id ||
          result.revisionId !== id ||
          result.kind !== "prepare-media"
        )
          throw Error("Unexpected cancellation.");
      }
      const saved = await getRevision(id, signal);
      if (signal.aborted) return;
      onUpdate(saved);
      setSelection(null);
      setReconcile(false);
      setPollError("");
      setRefresh((n) => n + 1);
    } catch (e) {
      if (!signal.aborted) {
        setError(errorMessage(e));
        setReconcile(true);
      }
    } finally {
      lock.current = false;
      if (!signal.aborted) setBusy(null);
    }
  }
  const job = state.media;
  const shown =
    manifest && matchesMediaManifest(state, manifest) ? manifest : null;
  const usableManifest = manifestError ? null : shown;
  const usableManifestId = usableManifest?.id;
  const captionSaveVerified =
    !!usableManifestId && usableManifestId === captionSavedId;
  useLayoutEffect(() => {
    if (!usableManifestId || captionFocusRequest.current !== usableManifestId)
      return;
    captionFocusRequest.current = null;
    if (stage === "media" && document.activeElement === document.body)
      captionStatus.current?.focus();
  }, [usableManifestId, stage]);
  const exportBlocked =
    captionEditing || illustrationEditing
      ? illustrationEditing
        ? "Illustration update pending. Review Media."
        : "Save or discard subtitle edits first."
      : busy || reconcile || pollError
        ? "Media status is updating. Review or refresh Media."
        : !state.render && !state.exportId && regenerationLocked
          ? "Media regeneration status is recovering, active or awaiting snapshot refresh."
          : null;
  const timing =
    shown && !manifestError
      ? durationReview(state.revision.brief.targetDurationSec, shown)
      : null;
  const correction = usableManifest
    ? durationCorrectionPlan(
        state.revision.brief.targetDurationSec,
        usableManifest,
        state.revision.brief.language,
      )
    : null;
  return (
    <div
      ref={mediaRoot}
      className="workspace-stage-content"
      hidden={stage === "script"}
      onPlayCapture={(event) => {
        const element = event.target;
        if (!(element instanceof HTMLMediaElement)) return;
        if (element.closest("[hidden]")) {
          element.pause();
          return;
        }
        // Remotion owns its own synchronized audio tracks.
        if (stage === "media")
          mediaRoot.current
            ?.querySelectorAll<HTMLMediaElement>("audio, video")
            .forEach((other) => {
              if (other !== element) other.pause();
            });
      }}
    >
      <section
        className="panel"
        aria-labelledby="media-heading"
        hidden={stage !== "media"}
      >
        <div className="section-heading">
          <div>
            <p className="eyebrow">Step 4 · Narration and captions</p>
            <h2 id="media-heading">Media preparation</h2>
            <p className="muted">
              Generate local narration, align captions and freeze the measured
              timeline.
            </p>
          </div>
          <button
            type="button"
            className="button secondary"
            disabled={busy !== null || captionEditing || illustrationEditing}
            onClick={() => void act("refresh")}
          >
            Refresh media status
          </button>
        </div>
        <p
          ref={captionStatus}
          tabIndex={-1}
          role="status"
          className="muted editor-status"
        >
          {captionSaveVerified
            ? "Subtitles saved. Updated prepared snapshot loaded."
            : ""}
        </p>
        <div className="generation-status">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <strong role="status">{mediaStatus(state)}</strong>
            {job && (
              <span className="chip">
                Attempt {job.attempt}/{job.maxAttempts}
              </span>
            )}
          </div>
          <p className="muted small">
            Local narration and Whisper English caption alignment.
          </p>
          <MediaReadiness />
          {job && (
            <p className="muted small">
              Submitted voice:{" "}
              {(state.narrationSettings ?? DEFAULT_NARRATION_SETTINGS).voiceId}{" "}
              ·{" "}
              {(
                state.narrationSettings ?? DEFAULT_NARRATION_SETTINGS
              ).speed.toFixed(2)}
              × speed.
            </p>
          )}
          {canPrepareMedia(state) && (
            <fieldset
              className="editor-fieldset"
              disabled={busy !== null || reconcile || !!pollError}
            >
              <legend>Narration settings</legend>
              {state.authoredStoryboard && (
                <p className="notice small">
                  Imported calibrated documentary uses{" "}
                  {settings.voiceId === "sina_clone_v1"
                    ? "Sina — cloned voice (Qwen)"
                    : settings.voiceId === "am_michael"
                      ? "Kokoro Michael"
                      : "Kokoro Sarah"}{" "}
                  at normal speed. Media preparation uses the saved narration,
                  without another storyboard generation.
                </p>
              )}
              {!job && state.sourceRevisionId && state.narrationSettings && (
                <p className="notice small">
                  Default voice and speed inherited from the measured parent.
                  Keep both unchanged for a comparable duration correction and
                  media cache reuse.
                </p>
              )}
              <div className="form-grid">
                <label className="field">
                  Voice
                  <select
                    value={settings.voiceId}
                    disabled={state.authoredStoryboard === true}
                    onChange={(e) =>
                      setSelection({
                        ...settings,
                        voiceId: e.target.value as NarrationSettings["voiceId"],
                      })
                    }
                  >
                    <option value="af_sarah">Sarah (American English)</option>
                    <option value="af_heart">Heart (American English)</option>
                    {state.narrationSettings?.voiceId === "sina_clone_v1" && (
                      <option value="sina_clone_v1">
                        Sina — Cloned Voice (Qwen)
                      </option>
                    )}
                    {state.narrationSettings?.voiceId === "am_michael" && (
                      <option value="am_michael">
                        Michael (American English)
                      </option>
                    )}
                  </select>
                </label>
                <label className="field">
                  Speech speed · {settings.speed.toFixed(2)}×
                  <input
                    type="range"
                    min={0.75}
                    max={1.25}
                    step={0.05}
                    value={settings.speed}
                    disabled={state.authoredStoryboard === true}
                    onChange={(e) =>
                      setSelection({
                        ...settings,
                        speed: e.target.valueAsNumber,
                      })
                    }
                  />
                </label>
              </div>
              <VoicePreview revisionId={id} settings={settings} />
              <p className="muted small">
                Settings are saved with the submitted job. A completed snapshot
                is immutable; use a new approved revision for another voice.
                Speech speed does not guarantee a precise final video length.
              </p>
            </fieldset>
          )}
          {job && (
            <>
              <div className="generation-progress">
                <progress
                  aria-label="Media preparation progress"
                  max={100}
                  value={job.progress}
                />
                <span>{job.progress}%</span>
              </div>
              <p className="muted small">
                {state.preparedSpeechScenes !== undefined && (
                  <>
                    {state.preparedSpeechScenes}/
                    {state.revision.storyboard?.scenes.length ?? 0} scenes with
                    stored narration.{" "}
                  </>
                )}
                {state.preparedScenes}/
                {state.revision.storyboard?.scenes.length ?? 0} scenes with
                stored caption checkpoints.{" "}
                {!completed && "Playback becomes available after completion."}
              </p>
            </>
          )}
          {job?.status === "queued" && !job.cancelRequestedAt && (
            <p className="muted">
              {qwenMediaIssue(job.errorCode) ? (
                <>
                  {qwenMediaIssue(job.errorCode)} Retained narration is safe.
                  The worker will recheck in approximately one minute; cancel if
                  needed.
                </>
              ) : (
                <>
                  Waiting for the local worker or execution slot. Start the
                  worker if needed.
                </>
              )}
            </p>
          )}
          {active && job?.cancelRequestedAt && (
            <p className="muted">
              Cancellation pending until worker acknowledgement.
            </p>
          )}
          {job?.status === "failed" && (
            <div className="notice error" role="alert">
              {state.captionRecoveredScenes?.length ? (
                <p>
                  {state.captionRecoveredScenes.length} scene(s) have verified
                  captions saved. Retry media preparation after resolving all
                  remaining issues; retained narration and raw captions will be
                  reused.
                </p>
              ) : null}
              {state.captionIssues?.length ? (
                <>
                  <strong>
                    Caption review required ({state.captionIssues.length}{" "}
                    scenes)
                  </strong>
                  <p>
                    Raw audio and captions are saved. Review each reported
                    difference. Animation and export remain held until alignment
                    is verified.
                  </p>
                  {state.captionIssues.map((issue) => {
                    const scene = state.revision.storyboard?.scenes.find(
                      (item) => item.id === issue.sceneId,
                    );
                    const proposal =
                      scene &&
                      state.authoredPacingProfileId ===
                        QWEN_AUTHORED_PACING_PROFILE_ID &&
                      issue.phase === "caption-reconciliation" &&
                      !state.manifestId
                        ? suggestNarrationReformulation(scene)
                        : undefined;
                    return (
                      <details key={issue.sceneId}>
                        <summary>
                          Scene {issue.sceneIndex} · {issue.reason}
                        </summary>
                        <p>
                          <strong>Approved narration</strong> {issue.script}
                        </p>
                        <p>
                          <strong>Recognized captions</strong>{" "}
                          {issue.rawTranscript || "Unavailable"}
                        </p>
                        {issue.audioAssetId && (
                          <audio
                            controls
                            preload="none"
                            src={assetContentUrl(issue.audioAssetId)}
                            aria-label={
                              "Scene " + issue.sceneIndex + " narration"
                            }
                          />
                        )}
                        {proposal && (
                          <div className="notice">
                            <strong>Suggested spoken wording</strong>
                            <p>{proposal.proposed}</p>
                            <p className="muted small">
                              Creates a new editable script draft. No recording
                              or caption is approved by this action.
                            </p>
                            <button
                              type="button"
                              disabled={reformulationDisabled}
                              onClick={() =>
                                onReformulate({
                                  sceneId: issue.sceneId,
                                  ...proposal,
                                })
                              }
                            >
                              Create revised script draft
                            </button>
                          </div>
                        )}
                        {issue.recovery && (
                          <CaptionRecoveryEditor
                            key={issue.recovery.rawSha256}
                            revisionId={id}
                            issue={{ ...issue, recovery: issue.recovery }}
                            onSaved={() => act("refresh")}
                          />
                        )}
                      </details>
                    );
                  })}
                </>
              ) : state.captionRecoveredScenes?.length ? null : (
                <>
                  <strong>
                    {qwenMediaIssue(job.errorCode) ??
                      job.errorCode ??
                      "Media preparation failed"}
                  </strong>
                  <p>
                    {qwenMediaIssue(job.errorCode)
                      ? "Resolve the specific local Qwen issue, then retry the same approved revision. Verified narration checkpoints are retained."
                      : "Check the worker, selected speech runtime and model/voice files, Whisper model and CLI, FFmpeg and local disk. Retry after resolving the issue. Existing valid cached media may be reused."}
                  </p>
                  <p>
                    Setup: <code>docs/local-speech.md</code> and{" "}
                    <code>docs/caption-alignment.md</code>.
                  </p>
                </>
              )}
            </div>
          )}
          {error && (
            <div className="notice error" role="alert">
              {error}
              {reconcile && (
                <p>Reconciling persisted job status before another action.</p>
              )}
            </div>
          )}
          {pollError && (
            <div className="notice error" role="alert">
              {pollError} · Retrying status checks.
            </div>
          )}
          <div className="generation-actions">
            {canPrepareMedia(state) && (
              <button
                type="button"
                className="button primary"
                disabled={
                  busy !== null || reconcile || !!pollError || !validSettings
                }
                onClick={() => void act("submit")}
              >
                {busy === "submit"
                  ? "Submitting…"
                  : job
                    ? "Retry media preparation"
                    : "Prepare narration and captions"}
              </button>
            )}
            {canCancelMedia(state) && (
              <button
                type="button"
                className="button secondary"
                disabled={busy !== null || reconcile || !!pollError}
                onClick={() => void act("cancel")}
              >
                Cancel preparation
              </button>
            )}
          </div>
          {!completed && (
            <p className="muted small">
              Worker: <code>pnpm --filter @framepilot/worker start</code>.
              Leaving the page does not cancel the job.
            </p>
          )}
        </div>
        {completed && !manifestId && (
          <p role="alert" className="notice error">
            Completed job has no frozen manifest. Refresh and inspect workflow
            state.
          </p>
        )}
        {manifestError && (
          <p role="alert" className="notice error">
            {manifestError}
          </p>
        )}
        {completed && manifestId && !shown && !manifestError && (
          <p role="status" className="muted">
            {manifest
              ? "Frozen manifest does not match the approved revision. Refresh and inspect workflow state."
              : "Loading prepared media…"}
          </p>
        )}
        {timing && (
          <div
            className="generation-status"
            aria-label="Measured duration review"
          >
            <h3>Duration review</h3>
            <dl className="detail-list small">
              <div>
                <dt>Requested video</dt>
                <dd>{timing.targetSec.toFixed(2)} s</dd>
              </div>
              <div>
                <dt>Measured narration</dt>
                <dd>{timing.narrationSec.toFixed(2)} s</dd>
              </div>
              <div>
                <dt>Prepared video timeline</dt>
                <dd>{timing.timelineSec.toFixed(2)} s</dd>
              </div>
              <div>
                <dt>Review tolerance</dt>
                <dd>±{timing.toleranceSec.toFixed(2)} s</dd>
              </div>
            </dl>
            {timing.status === "within" ? (
              <p role="status">
                Prepared video is within the duration tolerance.
              </p>
            ) : (
              <div className="notice" role="status">
                <strong>
                  Prepared video is {Math.abs(timing.deltaSec).toFixed(2)} s{" "}
                  {timing.status === "over" ? "longer" : "shorter"} than
                  requested.
                </strong>
                <p>
                  To adjust the duration,{" "}
                  <button
                    type="button"
                    className="workspace-text-link"
                    onClick={onOpenScript}
                  >
                    create an editable revision
                  </button>
                  ,{" "}
                  {timing.status === "over"
                    ? "shorten the narration"
                    : "expand the narration"}
                  , approve it and prepare media again. You may also review
                  speech speed within the supported range. Export remains
                  available without changing this snapshot.
                </p>
              </div>
            )}
            {usableManifest && (
              <EditorialProductionReview
                key={usableManifest.id}
                manifest={usableManifest}
              />
            )}
            {usableManifest && state.sourceRevisionId && (
              <DurationComparison
                key={usableManifest.id + ":" + refresh}
                state={state}
                manifest={usableManifest}
              />
            )}
            {correction && (
              <div className="notice">
                <h3>Measured correction plan</h3>
                <p>
                  Advisory word targets based on the measured speech in each
                  scene. Keep the current voice, speed and scene order.
                  Estimated timeline:{" "}
                  {correction.estimatedTimelineSec.toFixed(2)} s; measured
                  non-speech overhead: {correction.overheadSec.toFixed(2)} s.
                </p>
                {correction.corrections.length > 0 ? (
                  <ul>
                    {correction.corrections.map((entry) => (
                      <li key={entry.sceneId}>
                        Scene {entry.sceneNumber}: {entry.currentWords} →{" "}
                        {entry.targetWords} words (
                        {entry.measuredAudioSec.toFixed(2)} s measured
                        narration)
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No useful bounded word adjustment was found.</p>
                )}
                {!correction.estimatedWithinTolerance && (
                  <p>
                    The bounded plan is estimated to remain outside tolerance.
                    Further editorial changes may be needed.
                  </p>
                )}
                <p>
                  Actual speech timing may differ. Apply changes in an editable
                  revision, approve and prepare media again to measure the
                  result. This plan does not modify the approved snapshot.
                </p>
                {correction.corrections.length > 0 && (
                  <button
                    type="button"
                    className="button primary"
                    disabled={correctionActionDisabled || !!exportBlocked}
                    onClick={onCorrectDuration}
                  >
                    {correctionActionLabel}
                  </button>
                )}
                {exportBlocked && (
                  <p className="muted small">{exportBlocked}</p>
                )}
              </div>
            )}
            <p className="muted small">
              The prepared timeline includes narration, pauses and frame
              rounding. No audio is truncated to meet the target.
            </p>
          </div>
        )}
        {shown && !manifestError && !state.render && !state.exportId && (
          <MediaRegeneration
            manifest={shown}
            selectedSceneId={selectedSceneId}
            onSelectScene={onSelectScene}
            captionEditing={captionEditing || illustrationEditing}
            onLockedChange={setRegenerationLocked}
            onRefresh={async () => {
              await act("refresh");
            }}
          />
        )}
        {shown && !manifestError && (
          <PreparedMedia
            key={"prepared-media-" + shown.id}
            manifest={shown}
            onOpenScript={onOpenScript}
            selectedSceneId={selectedSceneId}
            onSelectScene={onSelectScene}
            captionEditing={captionEditing}
            onCaptionEditingChange={onCaptionEditingChange}
            illustrationEnabled={illustrationEnabled}
            illustrationEditing={illustrationEditing}
            onIllustrationEditingChange={onIllustrationEditingChange}
            onIllustrationRefresh={() => act("refresh")}
            editable={
              !state.render &&
              !state.exportId &&
              !regenerationLocked &&
              busy === null &&
              !reconcile &&
              !pollError
            }
            onSaved={async (savedManifestId, restoreFocus) => {
              setCaptionSavedId(savedManifestId);
              captionFocusRequest.current = restoreFocus
                ? savedManifestId
                : null;
              await act("refresh");
            }}
          />
        )}
      </section>
      {stage === "preview" && (!shown || manifestError) && (
        <div className="notice">
          <p>
            {manifestError ||
              "Prepare narration and captions, then load the frozen timeline in Media."}
          </p>
          <button
            type="button"
            className="button secondary"
            onClick={onOpenMedia}
          >
            Open media
          </button>
        </div>
      )}
      <div className="panel" hidden={stage !== "preview" || !usableManifest}>
        {shown && !manifestError && (
          <VideoPreview
            key={"preview-" + shown.revisionId + "-" + shown.id}
            manifest={shown}
            active={stage === "preview"}
            selectedSceneId={selectedSceneId}
            onSelectScene={onSelectScene}
          />
        )}
      </div>
      <div className="panel" hidden={stage !== "export"}>
        <ExportPanel
          key={"export-" + id}
          state={state}
          manifest={usableManifest}
          blockedReason={exportBlocked}
          visible={stage === "export"}
          onReviewMedia={onOpenMedia}
          onReviewPreview={onOpenPreview}
          onUpdate={onUpdate}
        />
      </div>
    </div>
  );
}
