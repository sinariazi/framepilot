"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import {
  MasterComposition,
  NarratedIllustratedComposition,
  previewCompositionKind,
  type PreviewCompositionKind,
  type MasterProps,
} from "@framepilot/video";
import type { VideoManifest } from "@framepilot/schemas";
import {
  clampPreviewFrame,
  previewSceneIndex,
  previewTime,
  resumePreviewFrame,
  type PreviewBookmark,
} from "../../../lib/preview-state";
import { PreviewTimeline } from "./preview-timeline";

type PreviewProps = {
  manifest: VideoManifest;
  selectedSceneId: string | undefined;
  onSelectScene: (id: string | undefined) => void;
};

type PlaybackProps = Omit<PreviewProps, "selectedSceneId"> & {
  kind: PreviewCompositionKind;
  startFrame: number;
  onPositionChange: (frame: number) => void;
};

function Playback({
  manifest,
  kind,
  startFrame,
  onPositionChange,
  onSelectScene,
}: PlaybackProps) {
  const player = useRef<PlayerRef>(null);
  // initialFrame is fixed for the lifetime of each Player instance.
  const [initialFrame, setInitialFrame] = useState(startFrame);
  const lastSceneId = useRef(
    manifest.scenes[previewSceneIndex(manifest, startFrame)]?.scene.id,
  );
  const [frame, setFrame] = useState(initialFrame);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const [reset, setReset] = useState(0);
  const props = useMemo<MasterProps>(
    () => ({ manifest, captionMode: "burned-in" }),
    [manifest],
  );
  useEffect(() => {
    const instance = player.current;
    if (!instance) return;
    const update = () => {
      const current = clampPreviewFrame(
        instance.getCurrentFrame(),
        manifest.durationInFrames,
      );
      setFrame(current);
      onPositionChange(current);
      const sceneId =
        manifest.scenes[previewSceneIndex(manifest, current)]?.scene.id;
      if (sceneId && sceneId !== lastSceneId.current) {
        lastSceneId.current = sceneId;
        onSelectScene(sceneId);
      }
    };
    const play = () => setPlaying(true);
    const pause = () => setPlaying(false);
    const fail = () => {
      instance.pause();
      setPlaying(false);
      setError(
        "Preview playback failed. Check local media availability, then reload the player.",
      );
    };
    instance.addEventListener("frameupdate", update);
    instance.addEventListener("seeked", update);
    instance.addEventListener("play", play);
    instance.addEventListener("pause", pause);
    instance.addEventListener("ended", pause);
    instance.addEventListener("error", fail);
    return () => {
      instance.removeEventListener("frameupdate", update);
      instance.removeEventListener("seeked", update);
      instance.removeEventListener("play", play);
      instance.removeEventListener("pause", pause);
      instance.removeEventListener("ended", pause);
      instance.removeEventListener("error", fail);
      // Save the last position before disposing the audible player.
      const current = clampPreviewFrame(
        instance.getCurrentFrame(),
        manifest.durationInFrames,
      );
      onPositionChange(current);
      instance.pause();
    };
  }, [reset, manifest, onPositionChange, onSelectScene]);
  const { width, height, fps } = manifest.format;
  const sceneIndex = previewSceneIndex(manifest, frame);
  const currentScene = manifest.scenes[sceneIndex];
  const seek = useCallback(
    (value: number) => {
      player.current?.seekTo(
        clampPreviewFrame(value, manifest.durationInFrames),
      );
    },
    [manifest.durationInFrames],
  );
  const step = (delta: number) => {
    const instance = player.current;
    if (!instance) return;
    instance.pause();
    seek(instance.getCurrentFrame() + delta);
  };
  const reload = () => {
    const current = clampPreviewFrame(
      player.current?.getCurrentFrame() ?? frame,
      manifest.durationInFrames,
    );
    player.current?.pause();
    setError("");
    setPlaying(false);
    setInitialFrame(current);
    setFrame(current);
    setReset((n) => n + 1);
  };
  return (
    <div className="video-preview">
      <div className="preview-review-layout">
        <div className="preview-viewer">
          <div
            className="video-preview-stage"
            data-orientation={height > width ? "portrait" : "landscape"}
          >
            <Player
              key={reset}
              ref={player}
              component={
                kind === "illustrated"
                  ? NarratedIllustratedComposition
                  : MasterComposition
              }
              inputProps={props}
              compositionWidth={width}
              compositionHeight={height}
              fps={fps}
              durationInFrames={manifest.durationInFrames}
              initialFrame={initialFrame}
              controls
              // Remotion 4.0.547 focuses its internal play button on mount
              // and play/pause changes when this option is enabled. Keep
              // focus on the user's chosen control; native buttons still
              // support Enter/Space, including our explicit Play/Pause.
              spaceKeyToPlayOrPause={false}
              style={{ width: "100%", aspectRatio: width + " / " + height }}
              errorFallback={() => (
                <div role="alert" className="notice error">
                  Unable to display this preview. Check the media files and
                  reload the player.
                </div>
              )}
            />
          </div>
          {error && (
            <p role="alert" className="notice error">
              {error}
            </p>
          )}
          <div className="generation-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => {
                const instance = player.current;
                if (!instance) return;
                if (instance.isPlaying()) instance.pause();
                else {
                  if (
                    instance.getCurrentFrame() >=
                    manifest.durationInFrames - 1
                  )
                    seek(0);
                  instance.play();
                }
              }}
            >
              {playing ? "Pause" : "Play"}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={frame === 0}
              onClick={() => {
                player.current?.pause();
                seek(0);
              }}
            >
              Start
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={frame === 0}
              onClick={() => step(-1)}
            >
              −1 frame
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={frame >= manifest.durationInFrames - 1}
              onClick={() => step(1)}
            >
              +1 frame
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={sceneIndex <= 0}
              onClick={() =>
                seek(manifest.scenes[sceneIndex - 1]?.startFrame ?? 0)
              }
            >
              Previous scene
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={
                sceneIndex < 0 || sceneIndex >= manifest.scenes.length - 1
              }
              onClick={() =>
                seek(manifest.scenes[sceneIndex + 1]?.startFrame ?? 0)
              }
            >
              Next scene
            </button>
            <button type="button" className="button secondary" onClick={reload}>
              Reload player
            </button>
          </div>
          <label className="field">
            Timeline position
            <input
              type="range"
              min={0}
              max={manifest.durationInFrames - 1}
              step={1}
              value={clampPreviewFrame(frame, manifest.durationInFrames)}
              aria-valuetext={
                previewTime(frame, fps) +
                " of " +
                previewTime(manifest.durationInFrames, fps) +
                ", frame " +
                frame +
                ", scene " +
                (sceneIndex + 1) +
                " of " +
                manifest.scenes.length
              }
              onChange={(e) => seek(e.target.valueAsNumber)}
            />
          </label>
          <p className="muted small video-preview-time">
            {previewTime(frame, fps)} /{" "}
            {previewTime(manifest.durationInFrames, fps)} · Frame {frame} of{" "}
            {manifest.durationInFrames - 1} · Scene {sceneIndex + 1} of{" "}
            {manifest.scenes.length}
          </p>
        </div>
        <aside
          className="preview-scene-inspector"
          aria-label="Current scene inspector"
        >
          <div className="section-heading">
            <h3>Scene inspector</h3>
            <span className="chip">Read-only</span>
          </div>
          <label className="field">
            Current scene
            <select
              value={currentScene?.scene.id ?? ""}
              onChange={(event) => {
                const entry = manifest.scenes.find(
                  (item) => item.scene.id === event.target.value,
                );
                if (entry) seek(entry.startFrame);
              }}
            >
              {manifest.scenes.map((entry, index) => (
                <option key={entry.scene.id} value={entry.scene.id}>
                  Scene {index + 1} · {entry.scene.type.replaceAll("-", " ")}
                </option>
              ))}
            </select>
          </label>
          {currentScene && (
            <>
              <dl className="detail-list small">
                <div>
                  <dt>Scene range</dt>
                  <dd>
                    {previewTime(currentScene.startFrame, fps)} –{" "}
                    {previewTime(
                      currentScene.startFrame + currentScene.durationInFrames,
                      fps,
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Narration</dt>
                  <dd>
                    {currentScene.audioDurationMs === undefined
                      ? "No audio"
                      : (currentScene.audioDurationMs / 1000).toFixed(3) + " s"}
                  </dd>
                </div>
                <div>
                  <dt>Subtitles</dt>
                  <dd>{currentScene.captions.length} cues</dd>
                </div>
                {currentScene.illustration && (
                  <div>
                    <dt>Illustration</dt>
                    <dd>Verified generated image required</dd>
                  </div>
                )}
              </dl>
              <details className="preview-script-details">
                <summary>Approved narration script</summary>
                <p className="wrap-text small">
                  {currentScene.scene.narration}
                </p>
              </details>
              <p className="muted small">
                To change the script, use a new revision. Review narration and
                subtitle cues in Media.
              </p>
            </>
          )}
        </aside>
      </div>
      <PreviewTimeline
        manifest={manifest}
        frame={frame}
        selectedSceneId={manifest.scenes[sceneIndex]?.scene.id}
        onSeek={seek}
      />
      <p className="muted small">
        This preview uses the same approved timeline, scene animations,
        narration and burned-in subtitles as the renderer. Refresh media after
        regeneration to load the new snapshot.
      </p>
    </div>
  );
}

export function VideoPreview({
  manifest,
  selectedSceneId,
  onSelectScene,
  active,
}: PreviewProps & { active: boolean }) {
  const [open, setOpen] = useState(true);
  const [bookmark, setBookmark] = useState<PreviewBookmark | null>(null);
  const { id: manifestId, revisionId } = manifest;
  const remember = useCallback(
    (frame: number) => {
      setBookmark((previous) =>
        previous?.manifestId === manifestId &&
        previous.revisionId === revisionId &&
        previous.frame === frame
          ? previous
          : { manifestId, revisionId, frame },
      );
    },
    [manifestId, revisionId],
  );
  const kind = useMemo(() => {
    try {
      return previewCompositionKind(manifest);
    } catch {
      return null;
    }
  }, [manifest]);
  const valid = kind !== null;
  return (
    <section className="workspace-video-review" aria-label="Video preview">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Preview · Frozen manifest</p>
          <h3>Watch your video</h3>
          <p className="muted small">
            {manifest.format.width} × {manifest.format.height} ·{" "}
            {manifest.format.fps} fps ·{" "}
            {previewTime(manifest.durationInFrames, manifest.format.fps)}
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={!valid}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Close preview" : "Open video preview"}
        </button>
      </div>
      {!valid && (
        <p role="alert" className="notice error">
          The prepared media is not compatible with this preview. Check media
          status before continuing.
        </p>
      )}
      {active && open && kind !== null && (
        <Playback
          kind={kind}
          manifest={manifest}
          startFrame={resumePreviewFrame(manifest, selectedSceneId, bookmark)}
          onPositionChange={remember}
          onSelectScene={onSelectScene}
        />
      )}
      {active && !open && valid && (
        <p className="muted small">
          Preview is closed. Reopen to resume at the last position or the
          currently selected scene. Playback never starts automatically.
        </p>
      )}
    </section>
  );
}
