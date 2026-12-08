import {
  bindChoreography,
  IdSchema,
  SceneSchema,
  VideoManifestSchema,
  type Caption,
} from "@framepilot/schemas";

export type CaptionAnchor =
  | { type: "packet"; edge: string; phrase: string }
  | { type: "highlight"; nodeId: string; phrase: string };

export interface VisualEdit {
  sceneId: string;
  expectedNarration: string;
  visual: { type: string; props: unknown };
  cueAnchors?: readonly CaptionAnchor[];
}

const tokens = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

// Require one exact token-sequence match across contiguous measured caption
// segments. No inferred timestamps, fuzzy guesses or selection by duration.
function findCaptionMatch(captions: readonly Caption[], phrase: string) {
  const needle = tokens(phrase);
  if (!needle.length) throw Error("Empty caption anchor.");
  const words = captions.flatMap((caption, index) =>
    tokens(caption.text).map((token) => ({ token, index })),
  );
  const matches = [];
  for (let i = 0; i <= words.length - needle.length; i++) {
    if (needle.every((token, offset) => words[i + offset]?.token === token))
      matches.push({
        start: words[i]!.index,
        end: words[i + needle.length - 1]!.index,
        wordStart: i,
        wordEnd: i + needle.length,
      });
  }
  if (matches.length !== 1)
    throw Error(
      matches.length ? "Ambiguous caption anchor." : "Caption anchor absent.",
    );
  return matches[0]!;
}

export function uniqueCaptionWindow(
  captions: readonly Caption[],
  phrase: string,
) {
  const { start, end } = findCaptionMatch(captions, phrase);
  return {
    startCaptionId: captions[start]!.id,
    endCaptionId: captions[end]!.id,
  };
}

// Adjacent actions can share a caption or cross its boundary. Only combine
// overlapping caption windows after proving the spoken phrase order itself.
// The existing compiler then assigns sequential events within that measured
// union; the timing remains explicitly caption-segment precision.
export function resolveCaptionAnchors(
  captions: readonly Caption[],
  anchors: readonly CaptionAnchor[],
) {
  const matches = anchors.map((anchor) =>
    findCaptionMatch(captions, anchor.phrase),
  );
  for (let i = 1; i < matches.length; i++)
    if (matches[i]!.wordStart < matches[i - 1]!.wordEnd)
      throw Error("Caption anchor phrases overlap or are out of spoken order.");
  const cues = [];
  for (let cursor = 0; cursor < matches.length;) {
    const start = matches[cursor]!.start;
    let end = matches[cursor]!.end;
    let next = cursor + 1;
    while (next < matches.length && matches[next]!.start <= end) {
      end = Math.max(end, matches[next]!.end);
      next++;
    }
    const window = {
      startCaptionId: captions[start]!.id,
      endCaptionId: captions[end]!.id,
    };
    for (let i = cursor; i < next; i++) {
      const anchor = anchors[i]!;
      cues.push(
        anchor.type === "packet"
          ? { type: anchor.type, edge: anchor.edge, ...window }
          : { type: anchor.type, nodeId: anchor.nodeId, ...window },
      );
    }
    cursor = next;
  }
  return cues;
}

// Private visual-only revisions deliberately require a simple narrated source.
// Existing illustrated/choreographed snapshots are not silently invalidated.
export function compileVisualRevision(
  input: unknown,
  edits: readonly VisualEdit[],
  identity: { id: string; revisionId: string },
) {
  const source = VideoManifestSchema.parse(input);
  const id = IdSchema.parse(identity.id);
  const revisionId = IdSchema.parse(identity.revisionId);
  if (id === source.id || revisionId === source.revisionId)
    throw Error("New revision identity required.");
  if (
    source.scenes.some(
      (entry) =>
        !entry.audioAssetId ||
        !entry.captions.length ||
        entry.choreography ||
        entry.illustration ||
        entry.assetIds.length ||
        (entry.scene.type === "diagram" && entry.scene.objectAnimation),
    )
  )
    throw Error(
      "Expected an unchoreographed, narrated source without illustrations.",
    );
  if (
    !edits.length ||
    new Set(edits.map((edit) => edit.sceneId)).size !== edits.length
  )
    throw Error("Unique visual edits required.");
  const byId = new Map(edits.map((edit) => [edit.sceneId, edit]));
  for (const edit of edits)
    if (
      !source.scenes.some(
        (entry) =>
          entry.scene.id === edit.sceneId &&
          entry.scene.narration === edit.expectedNarration,
      )
    )
      throw Error(
        "Visual edit narration or scene binding changed: " + edit.sceneId,
      );
  let manifest = VideoManifestSchema.parse({
    ...source,
    id,
    revisionId,
    scenes: source.scenes.map((entry) => {
      const edit = byId.get(entry.scene.id);
      if (!edit) return entry;
      // Only type and props are editable here; identity, text and all measured
      // media fields are taken from the frozen source, never the visual spec.
      const scene = SceneSchema.parse({
        id: entry.scene.id,
        estimatedDurationSec: entry.scene.estimatedDurationSec,
        narration: entry.scene.narration,
        type: edit.visual.type,
        props: edit.visual.props,
      });
      if (
        edit.cueAnchors?.length &&
        (scene.type !== "diagram" ||
          !("objectVersion" in scene.props) ||
          scene.props.animation !== "reveal")
      )
        throw Error("Cue anchors require a static reveal fallback diagram.");
      return { ...entry, scene };
    }),
  });
  const results: {
    sceneId: string;
    status: "static" | "bound" | "unresolved";
    cues: number;
    reason?: string;
  }[] = [];
  for (const edit of edits) {
    if (!edit.cueAnchors?.length) {
      results.push({ sceneId: edit.sceneId, status: "static", cues: 0 });
      continue;
    }
    const entry = manifest.scenes.find(
      (item) => item.scene.id === edit.sceneId,
    )!;
    try {
      const cues = resolveCaptionAnchors(entry.captions, edit.cueAnchors);
      // Existing compiler enforces target, visibility and chronological
      // constraints and binds the plan to the actual WAV/caption identity.
      manifest = bindChoreography(
        manifest,
        edit.sceneId,
        { cues },
        { origin: "creator" },
      );
      results.push({
        sceneId: edit.sceneId,
        status: "bound",
        cues: cues.length,
      });
    } catch (error) {
      // Do not fabricate motion on ambiguous transcript or invalid ordering.
      // Keep the explicit reveal fallback and report the entire failed group.
      results.push({
        sceneId: edit.sceneId,
        status: "unresolved",
        cues: 0,
        reason: error instanceof Error ? error.message : "Invalid cue binding.",
      });
    }
  }
  return { manifest, results };
}
