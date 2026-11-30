"use client";

import { memo, useMemo, useRef } from "react";
import type { VideoManifest } from "@framepilot/schemas";
import {
  measuredTimeline,
  timelinePercent,
  timelineSeekFrame,
  timelineTicks,
  timelineWidth,
  type TimelineClip,
} from "../../../lib/workspace-timeline";

function timeLabel(frame: number, fps: number) {
  return (frame / fps).toFixed(3) + " s";
}

const TimelineTrack = memo(function TimelineTrack({
  kind,
  clips,
  selectedSceneId,
  duration,
  fps,
  onSeek,
}: {
  kind: "scenes" | "narration" | "captions";
  clips: TimelineClip[];
  selectedSceneId: string | undefined;
  duration: number;
  fps: number;
  onSeek: (frame: number) => void;
}) {
  return (
    <div
      className={"preview-track preview-track-" + kind}
      role="group"
      aria-label={kind}
    >
      {clips.length === 0 && (
        <span className="preview-track-empty">No {kind}</span>
      )}
      {clips.map((clip) => {
        const label =
          clip.label +
          " · " +
          timeLabel(clip.start, fps) +
          "–" +
          timeLabel(clip.end, fps);
        const selected = clip.sceneId === selectedSceneId;
        return (
          <button
            key={clip.id}
            type="button"
            className="preview-track-clip"
            aria-label={label}
            aria-current={kind === "scenes" && selected ? "step" : undefined}
            data-selected={selected}
            title={label}
            style={{
              left: timelinePercent(clip.start, duration) + "%",
              width:
                timelinePercent(clip.end, duration) -
                timelinePercent(clip.start, duration) +
                "%",
            }}
            onClick={() => onSeek(clip.seekFrame)}
          >
            <span>{clip.label}</span>
          </button>
        );
      })}
    </div>
  );
});

export function PreviewTimeline({
  manifest,
  frame,
  selectedSceneId,
  onSeek,
}: {
  manifest: VideoManifest;
  frame: number;
  selectedSceneId: string | undefined;
  onSeek: (frame: number) => void;
}) {
  const duration = manifest.durationInFrames;
  const fps = manifest.format.fps;
  const tracks = useMemo(() => measuredTimeline(manifest), [manifest]);
  const ticks = useMemo(() => timelineTicks(duration, fps), [duration, fps]);
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const position = timelinePercent(frame, duration);
  function showPlayhead() {
    if (!scroller.current || !canvas.current) return;
    scroller.current.scrollLeft =
      (position / 100) * canvas.current.clientWidth -
      scroller.current.clientWidth / 2;
  }
  return (
    <section
      className="preview-timeline"
      aria-label="Measured production timeline"
    >
      <div className="section-heading">
        <div>
          <h3>Production timeline</h3>
          <p className="muted small">
            Read-only · measured narration and subtitle timing
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={showPlayhead}
        >
          Show playhead
        </button>
      </div>
      <div className="preview-timeline-layout">
        <div className="preview-timeline-labels" aria-hidden="true">
          <div>Time</div>
          <div>Scenes</div>
          <div>Narration</div>
          <div>Captions</div>
        </div>
        <div
          className="preview-timeline-scroll"
          ref={scroller}
          tabIndex={0}
          role="region"
          aria-label="Scrollable timeline tracks"
        >
          <div
            className="preview-timeline-canvas"
            ref={canvas}
            style={{
              width: "max(100%, " + timelineWidth(duration, fps) + "px)",
            }}
          >
            <div
              className="preview-track-ruler"
              role="group"
              aria-label="Seek by time"
            >
              {ticks.map((tick) => (
                <button
                  type="button"
                  key={tick}
                  className="preview-track-tick"
                  data-edge={
                    tick === 0 ? "start" : tick === duration ? "end" : "middle"
                  }
                  style={{ left: timelinePercent(tick, duration) + "%" }}
                  title={timeLabel(tick, fps)}
                  aria-label={"Seek to " + timeLabel(tick, fps)}
                  onClick={() => onSeek(timelineSeekFrame(tick, duration))}
                >
                  {tick % fps === 0
                    ? tick / fps + "s"
                    : (tick / fps).toFixed(2) + "s"}
                </button>
              ))}
            </div>
            <TimelineTrack
              kind="scenes"
              clips={tracks.scenes}
              selectedSceneId={selectedSceneId}
              duration={duration}
              fps={fps}
              onSeek={onSeek}
            />
            <TimelineTrack
              kind="narration"
              clips={tracks.narration}
              selectedSceneId={selectedSceneId}
              duration={duration}
              fps={fps}
              onSeek={onSeek}
            />
            <TimelineTrack
              kind="captions"
              clips={tracks.captions}
              selectedSceneId={selectedSceneId}
              duration={duration}
              fps={fps}
              onSeek={onSeek}
            />
            <div
              className="preview-timeline-playhead"
              style={{ left: position + "%" }}
              aria-hidden="true"
            />
          </div>
        </div>
      </div>
      <p className="muted small">
        Select a scene, narration block, caption or time marker to seek. Empty
        space in narration shows the actual pause or frame rounding. Scroll
        horizontally to inspect longer timelines.
      </p>
    </section>
  );
}
