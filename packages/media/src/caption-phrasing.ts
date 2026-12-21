import {
  comparisonWindows,
  flowWindows,
  resolveCaptionAnchors,
  stateSequenceWindows,
  type Caption,
  type Scene,
} from "@framepilot/schemas";

// Compare the measured semantic windows, not the identity of a caption cue:
// a merged display cue is allowed only if every bound action retains its timing.
function measuredSignature(
  scene: Scene,
  cues: readonly Caption[],
  durationMs: number,
) {
  if (scene.type !== "diagram") return "";
  const detail = scene.conceptualDetail;
  const byId = new Map(cues.map((cue) => [cue.id, cue]));
  const anchors = scene.authoredMotion
    ? resolveCaptionAnchors(cues, scene.authoredMotion.anchors).map((a) => [
        byId.get(a.startCaptionId)!.startMs,
        byId.get(a.endCaptionId)!.endMs,
      ])
    : [];
  const windows = [24, 30, 60].map((fps) => {
    const duration = Math.ceil((durationMs * fps) / 1000);
    if (detail?.kind === "flow-v2")
      return flowWindows(detail, cues, fps, duration);
    if (detail?.kind === "state-sequence-v1")
      return stateSequenceWindows(detail, cues, fps, duration);
    if (detail?.kind === "comparison-v1" || detail?.kind === "comparison-v2")
      return comparisonWindows(detail, cues, fps, duration);
    return [];
  });
  return JSON.stringify({ anchors, windows });
}

// Conservative English sentence-tail cleanup for newly prepared native
// composed diagrams. Retain the raw and reconciled records separately.
// No word timestamps are inferred, no narration is rewritten, no scene
// boundary is crossed, and a protected motion boundary is never moved.
export function groupAuthoredCaptionTails(
  scene: Scene,
  cues: readonly Caption[],
  durationMs: number,
): Caption[] {
  const result = cues.map((cue) => ({ ...cue }));
  if (
    scene.type !== "diagram" ||
    scene.actorArtwork?.version !== 2 ||
    ![
      "flow-v2",
      "state-sequence-v1",
      "comparison-v1",
      "comparison-v2",
    ].includes(scene.conceptualDetail?.kind ?? "")
  )
    return result;
  let signature: string;
  try {
    signature = measuredSignature(scene, result, durationMs);
  } catch {
    // Do not conceal a failed measured contract; the canonical compiler owns it.
    return result;
  }
  for (let i = 1; i < result.length; i++) {
    const previous = result[i - 1]!,
      tail = result[i]!;
    const text = previous.text + " " + tail.text;
    if (
      /[.!?;:]$/.test(previous.text.trim()) ||
      !/[.!?]$/.test(tail.text.trim()) ||
      !/^[a-z]/.test(tail.text.trim()) ||
      tail.text.trim().split(/\s+/).length > 2 ||
      tail.endMs - tail.startMs > 900 ||
      tail.startMs - previous.endMs > 120 ||
      tail.startMs < previous.endMs ||
      tail.endMs - previous.startMs > 5000 ||
      text.length > 100
    )
      continue;
    const merged = { ...previous, text, endMs: tail.endMs };
    const candidate = [
      ...result.slice(0, i - 1),
      merged,
      ...result.slice(i + 1),
    ];
    try {
      if (measuredSignature(scene, candidate, durationMs) !== signature)
        continue;
    } catch {
      continue;
    }
    result.splice(i - 1, 2, merged);
    i--;
  }
  return result;
}
