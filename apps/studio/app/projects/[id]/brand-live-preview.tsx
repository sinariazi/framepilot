"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import {
  BrandComposition,
  brandCompositionMetadata,
  type CaptionMode,
} from "@framepilot/video";
import { clampPreviewFrame, previewTime } from "../../../lib/preview-state";

type Metadata = ReturnType<typeof brandCompositionMetadata>;

function BrandPlayback({
  metadata,
  startFrame,
  onPositionChange,
}: {
  metadata: Metadata;
  startFrame: number;
  onPositionChange: (frame: number) => void;
}) {
  const player = useRef<PlayerRef>(null);
  const { width, height, fps, durationInFrames } = metadata;
  const { plan } = metadata.props;
  const [initialFrame] = useState(() =>
    clampPreviewFrame(startFrame, durationInFrames),
  );
  const [frame, setFrame] = useState(initialFrame);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const instance = player.current;
    if (!instance) return;

    const update = () => {
      const current = clampPreviewFrame(
        instance.getCurrentFrame(),
        durationInFrames,
      );
      setFrame(current);
      onPositionChange(current);
    };

    const play = () => setPlaying(true);
    const pause = () => setPlaying(false);

    const fail = () => {
      instance.pause();
      setPlaying(false);
      setError(
        "Branded preview playback failed. Check prepared media, then close and reopen the preview.",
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

      onPositionChange(
        clampPreviewFrame(instance.getCurrentFrame(), durationInFrames),
      );
      instance.pause();
    };
  }, [durationInFrames, onPositionChange]);

  const seek = (value: number) => {
    const instance = player.current;
    if (!instance) return;

    instance.pause();

    const next = clampPreviewFrame(value, durationInFrames);

    instance.seekTo(next);
    setFrame(next);
    onPositionChange(next);
  };

  const currentScene = plan.scenes.findIndex(
    (entry) =>
      frame >= entry.startFrame &&
      frame < entry.startFrame + entry.durationInFrames,
  );

  const currentSection =
    frame < plan.introFrames
      ? "Intro"
      : currentScene >= 0
        ? "Scene " + (currentScene + 1)
        : "Outro";

  return (
    <div className="video-preview">
      <div
        className="video-preview-stage"
        data-orientation={height > width ? "portrait" : "landscape"}
        style={{
          width: "100%",
          maxWidth: height > width ? 340 : 960,
        }}
      >
        <Player
          ref={player}
          component={BrandComposition}
          inputProps={metadata.props}
          compositionWidth={width}
          compositionHeight={height}
          fps={fps}
          durationInFrames={durationInFrames}
          initialFrame={initialFrame}
          controls={false}
          spaceKeyToPlayOrPause={false}
          style={{
            width: "100%",
            aspectRatio: width + " / " + height,
          }}
          errorFallback={() => (
            <p role="alert" className="notice error">
              Unable to display the branded composition. Check prepared media
              and reopen the preview.
            </p>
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
          disabled={!!error}
          onClick={() => {
            const instance = player.current;
            if (!instance) return;

            if (instance.isPlaying()) {
              instance.pause();
            } else {
              if (instance.getCurrentFrame() >= durationInFrames - 1) {
                seek(0);
              }
              instance.play();
            }
          }}
        >
          {playing ? "Pause branded preview" : "Play branded preview"}
        </button>

        <button
          type="button"
          className="button secondary"
          onClick={() => seek(0)}
        >
          Start
        </button>

        <button
          type="button"
          className="button secondary"
          disabled={frame === 0}
          onClick={() => seek(frame - 1)}
        >
          −1 frame
        </button>

        <button
          type="button"
          className="button secondary"
          disabled={frame >= durationInFrames - 1}
          onClick={() => seek(frame + 1)}
        >
          +1 frame
        </button>
      </div>

      <label className="field">
        Branded timeline position
        <input
          type="range"
          min={0}
          max={durationInFrames - 1}
          step={1}
          value={frame}
          aria-valuetext={
            currentSection + ", " + previewTime(frame, fps) + ", frame " + frame
          }
          onChange={(event) => seek(event.target.valueAsNumber)}
        />
      </label>

      <p className="muted small video-preview-time">
        {previewTime(frame, fps)} / {previewTime(durationInFrames, fps)} · Frame{" "}
        {frame} of {durationInFrames - 1} · {currentSection}
      </p>

      <div
        className="generation-actions"
        role="group"
        aria-label="Branded timeline sections"
      >
        {plan.introFrames > 0 && (
          <button
            type="button"
            className="button secondary"
            aria-current={currentSection === "Intro" ? "step" : undefined}
            onClick={() => seek(0)}
          >
            Seek to intro
          </button>
        )}

        {plan.scenes.map((entry, index) => (
          <button
            key={entry.sceneId}
            type="button"
            className="button secondary"
            aria-current={currentScene === index ? "step" : undefined}
            onClick={() => seek(entry.startFrame)}
          >
            Seek to scene {index + 1}
          </button>
        ))}

        {plan.outroFrames > 0 && (
          <button
            type="button"
            className="button secondary"
            aria-current={currentSection === "Outro" ? "step" : undefined}
            onClick={() => seek(durationInFrames - plan.outroFrames)}
          >
            Seek to outro
          </button>
        )}
      </div>
    </div>
  );
}

export function BrandLivePreview({
  planJson,
  captionMode,
  onCaptionModeChange,
  captionModeLocked,
  active,
}: {
  planJson: string;
  captionMode: CaptionMode;
  onCaptionModeChange: (mode: CaptionMode) => void;
  captionModeLocked: boolean;
  active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [bookmark, setBookmark] = useState(0);

  // The production panel polls saved status. A serialized immutable plan
  // keeps Player inputProps stable across equivalent API responses.
  const metadata = useMemo(() => {
    try {
      return brandCompositionMetadata(JSON.parse(planJson), captionMode);
    } catch {
      return null;
    }
  }, [planJson, captionMode]);

  if (!active) return null;

  return (
    <section
      className="workspace-video-review"
      aria-label="Live branded composition preview"
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">Preview · Frozen branded plan</p>
          <h3>Watch your branded composition</h3>

          {metadata && (
            <p className="muted small">
              {metadata.width} × {metadata.height} · {metadata.fps} fps ·{" "}
              {previewTime(metadata.durationInFrames, metadata.fps)}
            </p>
          )}
        </div>

        <button
          type="button"
          className="button secondary"
          disabled={!metadata}
          aria-expanded={open && !!metadata}
          onClick={() => setOpen((previous) => !previous)}
        >
          {open ? "Close branded preview" : "Open branded preview"}
        </button>
      </div>

      <label className="field">
        Preview caption delivery
        <select
          value={captionMode}
          disabled={captionModeLocked}
          onChange={(event) =>
            onCaptionModeChange(event.target.value as CaptionMode)
          }
        >
          <option value="burned-in">Burned-in captions</option>
          <option value="sidecar">Separate subtitle files</option>
        </select>
      </label>

      {captionModeLocked && (
        <p className="muted small">
          Caption delivery follows the submitted render.
        </p>
      )}

      {captionMode === "sidecar" && (
        <p className="muted small">
          Sidecar preview excludes burned-in captions, matching the rendered
          video. Separate subtitle files are delivered after rendering.
        </p>
      )}

      {!metadata && (
        <p role="alert" className="notice error">
          The prepared plan is not compatible with this caption delivery mode.
          Select a compatible mode or check prepared media.
        </p>
      )}

      {open && metadata && (
        <BrandPlayback
          key={captionMode}
          metadata={metadata}
          startFrame={bookmark}
          onPositionChange={setBookmark}
        />
      )}

      <p className="muted small">
        This read-only preview uses the same branded composition and global
        frame clock as rendering. Closing or leaving the preview stops playback.
        Reopening resumes paused at the saved position for this plan.
      </p>
    </section>
  );
}
