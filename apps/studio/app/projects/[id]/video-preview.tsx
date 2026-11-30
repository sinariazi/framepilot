"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import {
  MasterComposition,
  compositionMetadata,
  type MasterProps,
} from "@framepilot/video";
import type { VideoManifest } from "@framepilot/schemas";
import { sceneStartFrame } from "../../../lib/workspace-scene";
import {
  clampPreviewFrame,
  previewSceneIndex,
  previewTime,
} from "../../../lib/preview-state";

type PreviewProps = {
  manifest: VideoManifest;
  selectedSceneId: string | undefined;
  onSelectScene: (id: string | undefined) => void;
};

function Playback({ manifest, selectedSceneId, onSelectScene }: PreviewProps) {
  const player = useRef<PlayerRef>(null);
  const [initialFrame, setInitialFrame] = useState(() =>
    sceneStartFrame(manifest.scenes, selectedSceneId),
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
    const update = () => setFrame(instance.getCurrentFrame());
    const play = () => setPlaying(true);
    const pause = () => setPlaying(false);
    const fail = () => {
      setPlaying(false);
      setError(
        "Preview playback failed. Check local audio availability, then reload the player.",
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
      instance.pause();
    };
  }, [reset]);
  const { width, height, fps } = manifest.format;
  const sceneIndex = previewSceneIndex(manifest, frame);
  const playingSceneId = manifest.scenes[sceneIndex]?.scene.id;
  useEffect(() => {
    if (playingSceneId) onSelectScene(playingSceneId);
  }, [playingSceneId, onSelectScene]);
  const seek = (value: number) =>
    player.current?.seekTo(clampPreviewFrame(value, manifest.durationInFrames));
  return (
    <div className="video-preview">
      <div
        className="video-preview-stage"
        style={{ width: "100%", maxWidth: height > width ? 420 : 960 }}
      >
        <Player
          key={reset}
          ref={player}
          component={MasterComposition}
          inputProps={props}
          compositionWidth={width}
          compositionHeight={height}
          fps={fps}
          durationInFrames={manifest.durationInFrames}
          initialFrame={initialFrame}
          controls
          style={{ width: "100%", aspectRatio: width + " / " + height }}
          errorFallback={() => (
            <div role="alert" className="notice error">
              Unable to display this preview. Check the media files and reload
              the player.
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
            if (player.current?.isPlaying()) player.current.pause();
            else player.current?.play();
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={sceneIndex <= 0}
          onClick={() => seek(manifest.scenes[sceneIndex - 1]?.startFrame ?? 0)}
        >
          Previous scene
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={sceneIndex < 0 || sceneIndex >= manifest.scenes.length - 1}
          onClick={() => seek(manifest.scenes[sceneIndex + 1]?.startFrame ?? 0)}
        >
          Next scene
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            setError("");
            setPlaying(false);
            const start = sceneStartFrame(manifest.scenes, selectedSceneId);
            setInitialFrame(start);
            setFrame(start);
            setReset((n) => n + 1);
          }}
        >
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
          onChange={(e) => seek(e.target.valueAsNumber)}
        />
      </label>
      <p className="muted small video-preview-time">
        {previewTime(frame, fps)} /{" "}
        {previewTime(manifest.durationInFrames, fps)} · Frame {frame} of{" "}
        {manifest.durationInFrames - 1} · Scene {sceneIndex + 1} of{" "}
        {manifest.scenes.length}
      </p>
      <div className="video-preview-timeline" aria-label="Scene navigation">
        {manifest.scenes.map((scene, i) => (
          <button
            type="button"
            key={scene.scene.id}
            className="video-preview-segment"
            aria-current={sceneIndex === i ? "step" : undefined}
            style={{ flexGrow: scene.durationInFrames, flexBasis: 0 }}
            onClick={() => seek(scene.startFrame)}
            title={scene.scene.id + " · " + previewTime(scene.startFrame, fps)}
          >
            Scene {i + 1}
          </button>
        ))}
      </div>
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
}: PreviewProps) {
  const [open, setOpen] = useState(false);
  const valid = useMemo(() => {
    try {
      compositionMetadata(manifest, "burned-in");
      return true;
    } catch {
      return false;
    }
  }, [manifest]);
  return (
    <section className="storyboard-review" aria-label="Video preview">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Preview</p>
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
      {open && valid && (
        <Playback
          manifest={manifest}
          selectedSceneId={selectedSceneId}
          onSelectScene={onSelectScene}
        />
      )}
    </section>
  );
}
