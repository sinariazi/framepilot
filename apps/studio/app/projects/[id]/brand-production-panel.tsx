"use client";

import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_NARRATION_SETTINGS,
  NarrationSettingsSchema,
  type BrandExportDetailResponse,
  type NarrationSettings,
  type RevisionDetailResponse,
} from "@framepilot/schemas";
import {
  brandExportFileUrl,
  getBrandExport,
  getBrandProduction,
  prepareBrandMedia,
  submitBrandRender,
  type BrandProduction,
  type BrandRenderRequest,
  type StoredBrand,
} from "../../../lib/brand-client";
import {
  cancelGeneration,
  errorMessage,
  getRevision,
} from "../../../lib/studio-client";
import type { WorkspaceStage } from "../../../lib/workspace-stage";
import { BrandLivePreview } from "./brand-live-preview";

type View = {
  revision: RevisionDetailResponse;
  production: BrandProduction;
  published: BrandExportDetailResponse | null;
};
type Job = NonNullable<RevisionDetailResponse["media"]>;
const active = (job: Job | null | undefined) =>
  job?.status === "queued" || job?.status === "running";

function JobProgress({ job }: { job: Job }) {
  return (
    <div className="notice brand-job-progress" role="status">
      <strong>
        {job.cancelRequestedAt && active(job)
          ? "Cancellation requested"
          : job.status}
      </strong>
      <p>
        Attempt {job.attempt}/{job.maxAttempts} · {job.progress}%
      </p>
      <progress max={100} value={job.progress} aria-label="Job progress" />
      {job.errorCode && <p className="muted">{job.errorCode}</p>}
    </div>
  );
}

export function BrandProductionPanel({
  state,
  binding,
  stage,
  onBusy,
  onNavigate,
}: {
  state: RevisionDetailResponse;
  binding: StoredBrand;
  stage: WorkspaceStage;
  onBusy: (busy: boolean) => void;
  onNavigate: (stage: WorkspaceStage) => void;
}) {
  const id = state.revision.id;
  const projectId = state.revision.projectId;
  const presetIdentity = JSON.stringify(binding.preset);
  const [view, setView] = useState<View | null>(null);
  const [voice, setVoice] = useState<NarrationSettings | null>(null);
  const [captionMode, setCaptionMode] =
    useState<BrandRenderRequest["captionMode"]>("burned-in");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const lock = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  const readController = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    readController.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const revision = await getRevision(id, controller.signal);
        const production = await getBrandProduction(id, controller.signal);
        if (
          revision.revision.id !== id ||
          revision.revision.projectId !== projectId ||
          revision.revision.status !== "approved" ||
          production.revisionId !== id ||
          production.projectId !== projectId
        )
          throw Error("Unexpected branded revision identity.");
        const prepared = production.prepared;
        if (
          prepared &&
          (JSON.stringify(prepared.plan.preset) !== presetIdentity ||
            prepared.plan.content.revisionId !== id ||
            prepared.plan.content.projectId !== projectId)
        )
          throw Error("Unexpected prepared brand plan identity.");
        const render = production.render;
        const published = render?.exportId
          ? await getBrandExport(render.exportId, controller.signal)
          : null;
        if (
          published &&
          (!prepared ||
            !render ||
            published.id !== render.exportId ||
            published.jobId !== render.job.id ||
            published.projectId !== projectId ||
            published.revisionId !== id ||
            published.brandPlanId !== prepared.plan.content.id ||
            published.artifacts.brandPlanSha256 !== prepared.sha256 ||
            published.artifacts.captionMode !== render.request.captionMode ||
            published.artifacts.video.frames !==
              prepared.plan.durationInFrames ||
            published.artifacts.video.width !==
              prepared.plan.content.format.width ||
            published.artifacts.video.height !==
              prepared.plan.content.format.height ||
            published.artifacts.video.fps !== prepared.plan.content.format.fps)
        )
          throw Error("Unexpected branded export identity.");
        if (!controller.signal.aborted && !lock.current) {
          setView({ revision, production, published });
          setError("");
          setUncertain(false);
        }
      } catch (e) {
        if (!controller.signal.aborted && !lock.current) {
          setError(errorMessage(e));
          setUncertain(true);
        }
      } finally {
        if (!controller.signal.aborted)
          timer = setTimeout(() => void read(), 2000);
      }
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, projectId, presetIdentity, busy, epoch]);

  const media = view?.revision.media;
  const prepared = view?.production.prepared;
  const render = view?.production.render;
  const published = view?.published;
  const savedSettings =
    view?.revision.narrationSettings ?? DEFAULT_NARRATION_SETTINGS;
  const settings =
    active(media) || prepared ? savedSettings : (voice ?? savedSettings);
  const disabled = busy || uncertain || !view;
  const captionModeLocked = !!(render && (active(render.job) || published));
  const effectiveCaptionMode =
    captionModeLocked && render ? render.request.captionMode : captionMode;
  const mediaAvailable =
    !!view && !prepared && !active(media) && media?.status !== "completed";
  const renderAvailable =
    !!prepared &&
    media?.status === "completed" &&
    !active(render?.job) &&
    !published;

  async function mutate(action: () => Promise<void>) {
    if (disabled || lock.current) return;
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) return;
    lock.current = true;
    readController.current?.abort();
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      if (!signal.aborted)
        setError(
          "Request could not be confirmed. Checking saved state. " +
            errorMessage(e),
        );
    } finally {
      lock.current = false;
      if (!signal.aborted) {
        setUncertain(true);
        setEpoch((value) => value + 1);
        setBusy(false);
        onBusy(false);
      }
    }
  }
  async function prepare() {
    if (!mediaAvailable || !NarrationSettingsSchema.safeParse(settings).success)
      return;
    await mutate(async () => {
      const result = await prepareBrandMedia(id, binding.sha256, settings);
      if (result.revisionId !== id || result.kind !== "prepare-brand-media")
        throw Error("Unexpected media submission.");
    });
  }
  async function startRender() {
    if (!prepared || !renderAvailable) return;
    await mutate(async () => {
      const result = await submitBrandRender(id, {
        brandPlanId: prepared.plan.content.id,
        brandPlanSha256: prepared.sha256,
        captionMode,
      });
      if (result.revisionId !== id || result.kind !== "render-brand")
        throw Error("Unexpected render submission.");
    });
  }
  async function cancel(
    job: Job,
    kind: "prepare-brand-media" | "render-brand",
  ) {
    if (!active(job) || job.cancelRequestedAt) return;
    await mutate(async () => {
      const result = await cancelGeneration(job.id);
      if (
        result.id !== job.id ||
        result.projectId !== projectId ||
        result.revisionId !== id ||
        result.kind !== kind
      )
        throw Error("Unexpected cancellation response.");
    });
  }

  return (
    <section
      className="panel"
      aria-label="Branded production"
      hidden={stage === "script"}
    >
      <div className="section-heading">
        <div>
          <h2>Branded production</h2>
          <p className="muted">
            {binding.preset.theme.name} · locked version{" "}
            {binding.preset.revision}
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => setEpoch((n) => n + 1)}
        >
          Refresh production
        </button>
      </div>
      {!view && !error && <p role="status">Loading branded production…</p>}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {stage === "media" && (
        <>
          <h3>Narration and captions</h3>
          <p className="muted">
            Prepare measured narration and freeze the approved branded plan.
            Changing a prepared plan requires a new revision.
          </p>
          <fieldset
            className="brand-fields"
            disabled={disabled || !mediaAvailable}
          >
            <label className="field">
              Narration voice
              <select
                value={settings.voiceId}
                onChange={(e) =>
                  setVoice({
                    ...settings,
                    voiceId: e.target.value as NarrationSettings["voiceId"],
                  })
                }
              >
                <option value="af_sarah">Sarah</option>
                <option value="af_heart">Heart</option>
              </select>
            </label>
            <label className="field">
              Narration speed
              <input
                type="number"
                min={0.75}
                max={1.25}
                step={0.05}
                value={settings.speed}
                onChange={(e) =>
                  setVoice({ ...settings, speed: Number(e.target.value) })
                }
              />
            </label>
            <button
              type="button"
              className="button primary"
              disabled={!NarrationSettingsSchema.safeParse(settings).success}
              onClick={() => void prepare()}
            >
              Prepare branded narration and captions
            </button>
          </fieldset>
          {media && <JobProgress job={media} />}
          {media && active(media) && (
            <button
              type="button"
              className="button secondary"
              disabled={disabled || !!media.cancelRequestedAt}
              onClick={() => void cancel(media, "prepare-brand-media")}
            >
              Cancel branded preparation
            </button>
          )}
          {prepared && (
            <button
              type="button"
              className="button primary"
              onClick={() => onNavigate("preview")}
            >
              Review prepared brand plan
            </button>
          )}
        </>
      )}
      {prepared && (
        <BrandLivePreview
          key={prepared.sha256 + ":" + prepared.plan.content.id}
          planJson={JSON.stringify(prepared.plan)}
          captionMode={effectiveCaptionMode}
          captionModeLocked={captionModeLocked}
          onCaptionModeChange={setCaptionMode}
          active={
            stage === "preview" && !disabled && media?.status === "completed"
          }
        />
      )}
      {stage === "preview" && (
        <>
          <h3>Prepared brand plan</h3>
          {!prepared ? (
            <p className="muted">Prepare branded media first.</p>
          ) : (
            <>
              <dl className="detail-list">
                <div>
                  <dt>Measured content</dt>
                  <dd>
                    {(
                      prepared.plan.content.durationInFrames /
                      prepared.plan.content.format.fps
                    ).toFixed(2)}{" "}
                    s
                  </dd>
                </div>
                <div>
                  <dt>Total branded duration</dt>
                  <dd>
                    {(
                      prepared.plan.durationInFrames /
                      prepared.plan.content.format.fps
                    ).toFixed(2)}{" "}
                    s
                  </dd>
                </div>
                <div>
                  <dt>Intro / outro frames</dt>
                  <dd>
                    {prepared.plan.introFrames} / {prepared.plan.outroFrames}
                  </dd>
                </div>
              </dl>
              <ol>
                {prepared.plan.content.scenes.map((entry, index) => (
                  <li key={entry.scene.id}>
                    <strong>Scene {index + 1}</strong> · {entry.scene.type} ·{" "}
                    {(
                      entry.durationInFrames / prepared.plan.content.format.fps
                    ).toFixed(2)}{" "}
                    s<p className="wrap-text">{entry.scene.narration}</p>
                  </li>
                ))}
              </ol>
              <p className="muted">
                Read-only measured plan. Use the live branded preview to review
                the approved composition before submitting a render.
              </p>
              <button
                type="button"
                className="button primary"
                onClick={() => onNavigate("export")}
              >
                Open branded export
              </button>
            </>
          )}
        </>
      )}
      {stage === "export" && (
        <>
          <h3>Render branded video</h3>
          {!prepared && <p className="muted">Prepare branded media first.</p>}
          <fieldset
            className="brand-fields"
            disabled={disabled || !renderAvailable}
          >
            <label className="field">
              Caption delivery
              <select
                aria-label="Caption delivery"
                value={effectiveCaptionMode}
                onChange={(e) =>
                  setCaptionMode(
                    e.target.value as BrandRenderRequest["captionMode"],
                  )
                }
              >
                <option value="burned-in">Burned-in captions</option>
                <option value="sidecar">Separate subtitle files</option>
              </select>
            </label>
            <button
              type="button"
              className="button primary"
              onClick={() => void startRender()}
            >
              Render branded video
            </button>
          </fieldset>
          {render && <JobProgress job={render.job} />}
          {render && active(render.job) && (
            <button
              type="button"
              className="button secondary"
              disabled={disabled || !!render.job.cancelRequestedAt}
              onClick={() => void cancel(render.job, "render-brand")}
            >
              Cancel branded render
            </button>
          )}
          {published && !uncertain && !busy && (
            <div className="brand-fields">
              <h3>Published branded video</h3>
              <p className="muted">
                {published.artifacts.video.width} ×{" "}
                {published.artifacts.video.height} ·{" "}
                {published.artifacts.video.durationSec.toFixed(2)} s ·{" "}
                {published.artifacts.captionMode}
              </p>
              <video
                key={published.id}
                controls
                preload="none"
                className="brand-published-video"
                width={published.artifacts.video.width}
                height={published.artifacts.video.height}
                style={{
                  maxWidth: `min(100%, ${
                    (600 * published.artifacts.video.width) /
                    published.artifacts.video.height
                  }px, ${
                    (70 * published.artifacts.video.width) /
                    published.artifacts.video.height
                  }dvh)`,
                }}
                src={brandExportFileUrl(published.id, "video.mp4")}
              >
                {published.artifacts.captionMode === "sidecar" && (
                  <track
                    kind="captions"
                    label="Captions"
                    srcLang={state.revision.brief.language}
                    src={brandExportFileUrl(published.id, "captions.vtt")}
                  />
                )}
              </video>
              <div className="form-actions">
                <a
                  className="button primary"
                  download
                  href={brandExportFileUrl(published.id, "video.mp4")}
                >
                  Download branded MP4
                </a>
                <a
                  className="button secondary"
                  download
                  href={brandExportFileUrl(published.id, "captions.srt")}
                >
                  Download branded SRT
                </a>
                <a
                  className="button secondary"
                  download
                  href={brandExportFileUrl(published.id, "captions.vtt")}
                >
                  Download branded VTT
                </a>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
