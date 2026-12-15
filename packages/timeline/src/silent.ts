import {
  FormatSchema,
  LIMITS,
  SecondsSchema,
  StoryboardSchema,
  ThemeSchema,
  TransitionSchema,
  VideoManifestSchema,
  resolveNativeBrandTransition,
  type ResolvedScene,
  type VideoManifest,
  type VideoFormat,
} from "@framepilot/schemas";

type Transition = ResolvedScene["transition"];
export type FrameRange = { startFrame: number; durationInFrames: number };

export interface SilentTimelineOptions {
  manifestId: string;
  projectId: string;
  revisionId: string;
  componentVersion: string;
  seed: number;
  // Overrides are keyed by existing scene ID; default is a cut.
  transitions?: Readonly<Record<string, Transition>>;
}

export class TimelineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimelineError";
  }
}

// Cumulative boundary rounding prevents drift from rounding each scene separately.
// Compensated summation limits floating-point accumulation error. A tiny tolerance
// in frame units stabilizes exact half-frame ties from decimal-second inputs.
export function allocateFrameRanges(
  durations: readonly number[],
  fps: VideoFormat["fps"],
): FrameRange[] {
  if (!FormatSchema.safeParse({ width: 1920, height: 1080, fps }).success)
    throw new TimelineError("Unsupported frame rate.");
  if (
    !Array.isArray(durations) ||
    durations.length < 1 ||
    durations.length > LIMITS.maxScenes
  )
    throw new TimelineError("Invalid scene count.");
  let sum = 0;
  let correction = 0;
  let start = 0;
  const ranges: FrameRange[] = [];
  for (const seconds of durations) {
    if (!SecondsSchema.safeParse(seconds).success)
      throw new TimelineError("Invalid scene duration.");
    const adjusted = seconds - correction;
    const nextSum = sum + adjusted;
    correction = nextSum - sum - adjusted;
    sum = nextSum;
    if (sum > LIMITS.maxVideoSeconds + 1e-9)
      throw new TimelineError("Timeline exceeds the maximum video duration.");
    const end = Math.round(sum * fps + 1e-9);
    const length = end - start;
    if (length < 1 || length > LIMITS.maxSceneSeconds * fps)
      throw new TimelineError(
        "Scene frame count is outside the permitted range.",
      );
    ranges.push({ startFrame: start, durationInFrames: length });
    start = end;
  }
  return ranges;
}

export function compileSilentTimeline(
  storyboardInput: unknown,
  themeInput: unknown,
  options: SilentTimelineOptions,
): VideoManifest {
  const storyboard = StoryboardSchema.safeParse(storyboardInput);
  if (!storyboard.success)
    throw new TimelineError(
      "Invalid storyboard: " +
        storyboard.error.issues
          .map((issue) => issue.path.join(".") + " (" + issue.code + ")")
          .slice(0, 5)
          .join("; "),
    );
  const theme = ThemeSchema.safeParse(themeInput);
  if (!theme.success) throw new TimelineError("Invalid theme.");
  if (theme.data.id !== storyboard.data.themeId)
    throw new TimelineError("Theme ID must match the storyboard.");
  const frames = allocateFrameRanges(
    storyboard.data.scenes.map((scene) => scene.estimatedDurationSec),
    storyboard.data.format.fps,
  );
  const sceneIds = new Set(storyboard.data.scenes.map((scene) => scene.id));
  const overrides = new Map<string, Transition>();
  if (options.transitions !== undefined) {
    if (
      !options.transitions ||
      typeof options.transitions !== "object" ||
      Array.isArray(options.transitions)
    )
      throw new TimelineError("Invalid transition overrides.");
    for (const [id, transition] of Object.entries(options.transitions)) {
      if (!sceneIds.has(id))
        throw new TimelineError("Transition references an unknown scene.");
      const parsed = TransitionSchema.safeParse(transition);
      if (!parsed.success) throw new TimelineError("Invalid transition.");
      overrides.set(id, parsed.data);
    }
  }
  if (theme.data.brandPresentation && overrides.size)
    throw new TimelineError(
      "Saved brand presentation forbids separate transition overrides.",
    );
  const scenes: ResolvedScene[] = storyboard.data.scenes.map((scene, index) => {
    const range = frames[index]!;
    const transition: Transition = theme.data.brandPresentation
      ? resolveNativeBrandTransition(
          theme.data.brandPresentation,
          range.durationInFrames,
          storyboard.data.format.fps,
        )
      : (overrides.get(scene.id) ?? { type: "cut" });
    // A fade is a fade-in from the theme background inside this scene, not a
    // crossfade. It never consumes frames from an adjacent scene.
    if (
      transition.type === "fade" &&
      transition.durationFrames > range.durationInFrames
    )
      throw new TimelineError("Fade exceeds its scene duration.");
    return { scene, ...range, transition, assetIds: [], captions: [] };
  });
  const last = frames[frames.length - 1]!;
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
    assets: [],
    scenes,
  });
  if (!manifest.success)
    throw new TimelineError(
      "Invalid compiled manifest: " +
        manifest.error.issues
          .map((issue) => issue.path.join(".") + " (" + issue.code + ")")
          .slice(0, 5)
          .join("; "),
    );
  return manifest.data;
}
