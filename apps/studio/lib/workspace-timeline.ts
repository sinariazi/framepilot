import type { VideoManifest } from "@framepilot/schemas";
import { clampPreviewFrame } from "./preview-state";

export type TimelineClip = {
  id: string;
  sceneId: string;
  label: string;
  // Fractional frame units preserve the measured millisecond geometry.
  start: number;
  end: number;
  seekFrame: number;
};

export type TimelineTracks = {
  scenes: TimelineClip[];
  narration: TimelineClip[];
  captions: TimelineClip[];
};

// The caller supplies the validated, frozen preview manifest. No estimates,
// storyboard target lengths, or generated waveform data are used.
export function measuredTimeline(manifest: VideoManifest): TimelineTracks {
  const fps = manifest.format.fps;
  const tracks: TimelineTracks = { scenes: [], narration: [], captions: [] };
  manifest.scenes.forEach((entry, index) => {
    const start = entry.startFrame;
    const end = start + entry.durationInFrames;
    const sceneId = entry.scene.id;
    tracks.scenes.push({
      id: sceneId,
      sceneId,
      label: "Scene " + (index + 1),
      start,
      end,
      seekFrame: start,
    });
    if (entry.audioAssetId && entry.audioDurationMs !== undefined) {
      tracks.narration.push({
        id: sceneId,
        sceneId,
        label: "Narration " + (index + 1),
        start,
        end: start + (entry.audioDurationMs * fps) / 1000,
        seekFrame: start,
      });
    }
    for (const cue of entry.captions) {
      tracks.captions.push({
        id: sceneId + ":" + cue.id,
        sceneId,
        label: cue.text,
        start: start + (cue.startMs * fps) / 1000,
        end: start + (cue.endMs * fps) / 1000,
        // Same inclusive-start frame conversion as captionFrameRange in the renderer.
        seekFrame: start + Math.ceil((cue.startMs * fps) / 1000),
      });
    }
  });
  return tracks;
}

export function timelinePercent(
  frame: number,
  durationInFrames: number,
): number {
  return Math.max(0, Math.min(100, (frame / durationInFrames) * 100));
}

// Cap the layout width for long videos, without changing relative clip geometry.
export function timelineWidth(durationInFrames: number, fps: number): number {
  return Math.max(
    560,
    Math.min(24000, Math.ceil((durationInFrames / fps) * 72)),
  );
}

export function timelineTicks(durationInFrames: number, fps: number): number[] {
  const seconds = durationInFrames / fps;
  const minimum = (seconds * 72) / timelineWidth(durationInFrames, fps);
  const step =
    [1, 2, 5, 10, 15, 30, 60, 120, 300].find((n) => n >= minimum) ?? 300;
  const ticks: number[] = [0];
  for (let frame = step * fps; frame < durationInFrames; frame += step * fps) {
    // Avoid overlapping the exact end label with a nearly adjacent tick.
    if (durationInFrames - frame >= step * fps * 0.75) ticks.push(frame);
  }
  ticks.push(durationInFrames);
  return ticks;
}

export function timelineSeekFrame(
  frame: number,
  durationInFrames: number,
): number {
  return clampPreviewFrame(frame, durationInFrames);
}
