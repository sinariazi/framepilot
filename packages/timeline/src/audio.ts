import {
  AssetSchema,
  CaptionSchema,
  FormatSchema,
  LIMITS,
  StoryboardSchema,
  ThemeSchema,
  TransitionSchema,
  VideoManifestSchema,
  resolveNativeBrandTransition,
  type Asset,
  type Caption,
  type ResolvedScene,
  type VideoFormat,
  type VideoManifest,
} from "@framepilot/schemas";
import {
  TimelineError,
  type FrameRange,
  type SilentTimelineOptions,
} from "./silent.ts";

export interface AudioTiming {
  audioDurationMs: number;
  pauseAfterMs: number;
}

// Integer millisecond arithmetic. The cumulative ideal boundary is rounded up;
// a per-scene minimum ensures every audio clip fits, even with no pause slack.
// An explicit pause target may differ by less than one frame on the short side.
export function allocateAudioFrameRanges(
  timings: readonly AudioTiming[],
  fps: VideoFormat["fps"],
): FrameRange[] {
  if (!FormatSchema.safeParse({ width: 1920, height: 1080, fps }).success)
    throw new TimelineError("Unsupported frame rate.");
  if (
    !Array.isArray(timings) ||
    timings.length < 1 ||
    timings.length > LIMITS.maxScenes
  )
    throw new TimelineError("Invalid scene count.");
  let idealMs = 0;
  let startFrame = 0;
  const ranges: FrameRange[] = [];
  for (const timing of timings) {
    const { audioDurationMs, pauseAfterMs } = timing;
    const total = audioDurationMs + pauseAfterMs;
    if (
      !Number.isInteger(audioDurationMs) ||
      audioDurationMs < 1 ||
      !Number.isInteger(pauseAfterMs) ||
      pauseAfterMs < 0 ||
      total > LIMITS.maxSceneSeconds * 1000
    )
      throw new TimelineError("Invalid audio duration or pause.");
    idealMs += total;
    const minFrames = Math.max(
      Math.ceil((audioDurationMs * fps) / 1000),
      Math.floor((total * fps) / 1000),
    );
    const end = Math.max(
      startFrame + minFrames,
      Math.ceil((idealMs * fps) / 1000),
    );
    const durationInFrames = end - startFrame;
    if (
      durationInFrames > LIMITS.maxSceneSeconds * fps ||
      end > LIMITS.maxVideoSeconds * fps
    )
      throw new TimelineError("Audio timeline exceeds duration limit.");
    ranges.push({ startFrame, durationInFrames });
    startFrame = end;
  }
  return ranges;
}

// The caption is visible at frame timestamps t satisfying start <= t < end.
// Adjacent cues share a boundary, so frame conversion cannot introduce overlap.
export function captionFrameRange(
  caption: Caption,
  fps: VideoFormat["fps"],
): FrameRange {
  const cue = CaptionSchema.safeParse(caption);
  if (
    !cue.success ||
    !FormatSchema.safeParse({ width: 1920, height: 1080, fps }).success
  )
    throw new TimelineError("Invalid caption or frame rate.");
  const startFrame = Math.ceil((cue.data.startMs * fps) / 1000);
  const end = Math.ceil((cue.data.endMs * fps) / 1000);
  if (end <= startFrame)
    throw new TimelineError(
      "Caption is too short to display at this frame rate.",
    );
  return { startFrame, durationInFrames: end - startFrame };
}

export interface VerifiedSceneAudio {
  sceneId: string;
  asset: Extract<Asset, { kind: "audio" }>;
  captions: readonly Caption[];
  pauseAfterMs: number;
}

export interface AudioTimelineOptions extends SilentTimelineOptions {
  // New ordinary authored media only. Historical manifests and callers without
  // the explicit policy retain their original durations.
  closingHold?: "one-second-v1";
}

// Only call with source records already bound to the current narration and
// independently verified audio bytes. This pure compiler has no I/O.
export function compileAudioTimeline(
  storyboardInput: unknown,
  themeInput: unknown,
  sources: readonly VerifiedSceneAudio[],
  options: AudioTimelineOptions,
): VideoManifest {
  const storyboard = StoryboardSchema.safeParse(storyboardInput);
  const theme = ThemeSchema.safeParse(themeInput);
  if (!storyboard.success) throw new TimelineError("Invalid storyboard.");
  if (!theme.success || theme.data.id !== storyboard.data.themeId)
    throw new TimelineError("Invalid or mismatched theme.");
  const fps = storyboard.data.format.fps;
  const ids = new Set(storyboard.data.scenes.map((scene) => scene.id));
  const entries = new Map<string, VerifiedSceneAudio>();
  const assets = new Map<string, Asset>();
  for (const source of sources) {
    if (!ids.has(source.sceneId) || entries.has(source.sceneId))
      throw new TimelineError("Unknown or duplicate scene audio.");
    const asset = AssetSchema.safeParse(source.asset);
    if (
      !asset.success ||
      asset.data.kind !== "audio" ||
      asset.data.mimeType !== "audio/wav"
    )
      throw new TimelineError("Invalid WAV narration asset.");
    const existing = assets.get(asset.data.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(asset.data))
      throw new TimelineError("Conflicting asset metadata.");
    assets.set(asset.data.id, asset.data);
    entries.set(source.sceneId, { ...source, asset: asset.data });
  }
  if (entries.size !== ids.size)
    throw new TimelineError(
      "Every scene requires verified narration and captions.",
    );
  const ordered = storyboard.data.scenes.map((scene) => entries.get(scene.id)!);
  const ranges = allocateAudioFrameRanges(
    ordered.map((source) => ({
      audioDurationMs: source.asset.durationMs,
      pauseAfterMs: source.pauseAfterMs,
    })),
    fps,
  );
  if (options.closingHold !== undefined) {
    if (options.closingHold !== "one-second-v1" || theme.data.brandPresentation)
      throw new TimelineError("Invalid authored closing hold policy.");
    // Extend only the last resolved range, after measured audio and any
    // existing pause. No audio, cue, start frame or prior range is changed.
    // Never make previously legal speech fail at the hard duration limits.
    const last = ranges[ranges.length - 1]!;
    const extraFrames = Math.min(
      fps,
      LIMITS.maxSceneSeconds * fps - last.durationInFrames,
      LIMITS.maxVideoSeconds * fps - last.startFrame - last.durationInFrames,
    );
    last.durationInFrames += extraFrames;
  }
  const transitions = new Map<string, ResolvedScene["transition"]>();
  if (options.transitions !== undefined) {
    if (
      !options.transitions ||
      typeof options.transitions !== "object" ||
      Array.isArray(options.transitions)
    )
      throw new TimelineError("Invalid transition overrides.");
    for (const [id, value] of Object.entries(options.transitions)) {
      const transition = TransitionSchema.safeParse(value);
      if (!ids.has(id) || !transition.success)
        throw new TimelineError("Invalid transition override.");
      transitions.set(id, transition.data);
    }
  }
  if (theme.data.brandPresentation && transitions.size)
    throw new TimelineError(
      "Saved brand presentation forbids separate transition overrides.",
    );
  const scenes: ResolvedScene[] = storyboard.data.scenes.map((scene, index) => {
    const source = ordered[index]!;
    const range = ranges[index]!;
    if (
      !Array.isArray(source.captions) ||
      !source.captions.length ||
      source.captions.length > LIMITS.maxCaptionsPerScene
    )
      throw new TimelineError("Every scene requires valid caption cues.");
    const captions = source.captions.map((raw) => {
      const parsed = CaptionSchema.safeParse(raw);
      if (!parsed.success || !parsed.data.text.trim())
        throw new TimelineError("Invalid caption cue.");
      captionFrameRange(parsed.data, fps);
      return parsed.data;
    });
    return {
      scene,
      ...range,
      audioAssetId: source.asset.id,
      audioDurationMs: source.asset.durationMs,
      assetIds: [],
      captions,
      transition: theme.data.brandPresentation
        ? resolveNativeBrandTransition(
            theme.data.brandPresentation,
            range.durationInFrames,
            fps,
          )
        : (transitions.get(scene.id) ?? { type: "cut" }),
    };
  });
  const last = ranges[ranges.length - 1]!;
  const manifest = VideoManifestSchema.safeParse({
    schemaVersion: 1,
    id: options.manifestId,
    projectId: options.projectId,
    revisionId: options.revisionId,
    componentVersion: options.componentVersion,
    seed: options.seed,
    title: storyboard.data.title,
    format: storyboard.data.format,
    theme: theme.data,
    durationInFrames: last.startFrame + last.durationInFrames,
    assets: [
      ...new Map(
        ordered.map((source) => [source.asset.id, source.asset]),
      ).values(),
    ],
    scenes,
  });
  if (!manifest.success)
    throw new TimelineError(
      "Invalid compiled audio manifest: " +
        manifest.error.issues
          .slice(0, 5)
          .map((issue) => issue.path.join(".") + " (" + issue.message + ")")
          .join("; "),
    );
  return manifest.data;
}
