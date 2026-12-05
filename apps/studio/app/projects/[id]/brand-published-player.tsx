"use client";

import { useEffect, useRef, useState } from "react";
import type { BrandExportDetailResponse } from "@framepilot/schemas";
import { brandExportFileUrl } from "../../../lib/brand-client";
import { previewTime } from "../../../lib/preview-state";

// TextTrack is a browser-owned mutable object.
// Keep the imperative media operation outside React state.
function toggleCaptionTrack(element: HTMLVideoElement | null) {
  const track = element?.textTracks[0];

  if (!track) return;

  track.mode = track.mode === "showing" ? "disabled" : "showing";
}

export function BrandPublishedPlayer({
  published,
  language,
}: {
  published: BrandExportDetailResponse;
  language: string;
}) {
  const video = useRef<HTMLVideoElement>(null);

  const [nativeControls, setNativeControls] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(
    published.artifacts.video.durationSec,
  );
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [captions, setCaptions] = useState(false);
  const [error, setError] = useState("");

  const { width, height } = published.artifacts.video;
  const sidecar = published.artifacts.captionMode === "sidecar";

  useEffect(() => {
    const element = video.current;
    if (!element) return;

    const tracks = element.textTracks;

    const updateCaptions = () => {
      setCaptions(tracks[0]?.mode === "showing");
    };

    tracks.addEventListener("change", updateCaptions);

    return () => {
      tracks.removeEventListener("change", updateCaptions);
    };
  }, []);

  const sync = () => {
    const element = video.current;
    if (!element) return;

    setPlaying(!element.paused && !element.ended);
    setReady(element.readyState >= 1);
    setMuted(element.muted);
    setVolume(element.volume);
    setCaptions(element.textTracks[0]?.mode === "showing");

    const total =
      Number.isFinite(element.duration) && element.duration > 0
        ? element.duration
        : published.artifacts.video.durationSec;

    setDuration(total);
    setPosition(
      Number.isFinite(element.currentTime)
        ? Math.max(0, Math.min(total, element.currentTime))
        : 0,
    );
  };

  const togglePlayback = async () => {
    const element = video.current;
    if (!element) return;

    setError("");

    try {
      if (!element.paused && !element.ended) {
        element.pause();
      } else {
        if (element.error) {
          element.load();
        } else if (element.ended) {
          element.currentTime = 0;
        }

        await element.play();
      }

      sync();
    } catch {
      sync();
      setError(
        "Unable to play the published video. Try again or use the native player.",
      );
    }
  };

  const seek = (value: number) => {
    const element = video.current;

    if (!element || !ready || !Number.isFinite(value)) return;

    element.currentTime = Math.max(0, Math.min(duration, value));
    sync();
  };

  return (
    <section
      className="brand-published-player"
      aria-label="Published video review"
    >
      <div className="generation-actions">
        <button
          type="button"
          className="button secondary"
          onClick={() => setNativeControls((current) => !current)}
        >
          {nativeControls
            ? "Use caption review controls"
            : "Use native controls"}
        </button>
      </div>

      <p className="muted small">
        {nativeControls
          ? "Native browser controls are enabled."
          : "Caption review keeps playback controls outside the video image."}
      </p>

      <video
        ref={video}
        aria-label="Published branded video playback"
        controls={nativeControls}
        playsInline
        preload="none"
        className="brand-published-video"
        width={width}
        height={height}
        style={{
          maxWidth: `min(100%, ${(600 * width) / height}px, ${
            (70 * width) / height
          }dvh)`,
        }}
        src={brandExportFileUrl(published.id, "video.mp4")}
        onLoadedMetadata={sync}
        onDurationChange={sync}
        onTimeUpdate={sync}
        onPlay={sync}
        onPause={sync}
        onEnded={sync}
        onSeeked={sync}
        onVolumeChange={sync}
        onPlaying={() => {
          setError("");
          sync();
        }}
        onError={() => {
          sync();
          setError("Published video playback is unavailable.");
        }}
      >
        {sidecar && (
          <track
            kind="captions"
            label="Captions"
            srcLang={language}
            src={brandExportFileUrl(published.id, "captions.vtt")}
          />
        )}
      </video>

      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}

      {!nativeControls && (
        <div
          className="brand-review-controls"
          role="group"
          aria-label="Caption review controls"
        >
          <div className="generation-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void togglePlayback()}
            >
              {playing ? "Pause published video" : "Play published video"}
            </button>

            <button
              type="button"
              className="button secondary"
              onClick={() => {
                const element = video.current;
                if (!element) return;
                element.muted = !element.muted;
                sync();
              }}
            >
              {muted ? "Unmute video" : "Mute video"}
            </button>

            {sidecar && (
              <button
                type="button"
                className="button secondary"
                aria-pressed={captions}
                onClick={() => {
                  toggleCaptionTrack(video.current);
                  sync();
                }}
              >
                Show captions
              </button>
            )}
          </div>

          <label className="field">
            Published video position
            <input
              type="range"
              min={0}
              max={duration}
              step={0.01}
              value={position}
              disabled={!ready}
              aria-valuetext={previewTime(position, 1)}
              onChange={(event) => seek(event.target.valueAsNumber)}
            />
          </label>

          <p className="muted small brand-review-time">
            {previewTime(position, 1)} / {previewTime(duration, 1)}
          </p>

          {!ready && (
            <p className="muted small">Start playback to enable seeking.</p>
          )}

          <label className="field">
            Published video volume
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              aria-valuetext={Math.round(volume * 100) + "%"}
              onChange={(event) => {
                const element = video.current;
                if (!element) return;

                element.volume = Math.max(
                  0,
                  Math.min(1, event.target.valueAsNumber),
                );

                sync();
              }}
            />
          </label>
        </div>
      )}
    </section>
  );
}
