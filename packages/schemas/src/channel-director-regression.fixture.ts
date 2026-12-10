import exemplar from "../../../examples/qualification/fp060-authored-story-exemplar.json" with { type: "json" };
import { ChannelSemanticPlanV1Schema } from "./channel-semantic-plan.ts";
import { reusableBeatFixture } from "./channel-visual-beats.fixture.ts";
import type { ChannelVisualBeatTrack } from "./channel-visual-beats.ts";

// Synthetic regression proposals derived from the existing authored timing
// and observed failure pattern, not signed or newly generated model output.
export function directorContractRegressionFixture() {
  const { profile, reference } = reusableBeatFixture(0);
  const source = {
    ...exemplar.sourceIdentity,
    captions: exemplar.beats.map(({ captionId, text, startMs, endMs }) => ({
      id: captionId,
      text,
      startMs,
      endMs,
    })),
  };
  const full = ChannelSemanticPlanV1Schema.parse(exemplar.plan);
  const baseCues = full.cues.map((cue) => ({
    ...cue,
    framing: { kind: "wide" as const },
  }));
  const beats: ChannelVisualBeatTrack["beats"] = [
    {
      captionId: "cue-1",
      boundary: "start",
      kind: "goal",
      actor: 0,
      assignment: "Choose actions toward a goal",
    },
    {
      captionId: "cue-2",
      boundary: "start",
      kind: "operation",
      object: 1,
      action: "inspect",
    },
    {
      captionId: "cue-3",
      boundary: "start",
      kind: "goal",
      actor: 0,
      assignment: "Check service availability",
    },
    {
      captionId: "cue-4",
      boundary: "start",
      kind: "operation",
      object: 0,
      action: "inspect",
    },
    {
      captionId: "cue-5",
      boundary: "start",
      kind: "communication",
      transfers: null,
    },
    {
      captionId: "cue-6",
      boundary: "start",
      kind: "communication",
      transfers: [
        { from: 1, to: 2, kind: "delivered", label: "Query" },
        { from: 2, to: 1, kind: "delivered", label: "Status" },
      ],
    },
    {
      captionId: "cue-7",
      boundary: "start",
      kind: "communication",
      transfers: null,
    },
    {
      captionId: "cue-8",
      boundary: "start",
      kind: "evidence",
      object: 0,
      observed: "Status data",
      limitation: "Conclusion not guaranteed",
    },
  ];
  const corrected = {
    title: full.title,
    objects: full.objects,
    cues: baseCues.map((cue) =>
      cue.captionId === "cue-6"
        ? { ...cue, event: { kind: "none" as const } }
        : cue,
    ),
    cinematic: null,
    visualBeats: { version: 2 as const, beats },
  };
  const missingService = {
    ...corrected,
    objects: corrected.objects.slice(0, 2),
    cues: corrected.cues.map((cue) => ({
      ...cue,
      updates:
        cue.captionId === "cue-2"
          ? [{ object: 1, state: "ready" as const }]
          : cue.updates.filter(({ object }) => object !== 2),
    })),
    cinematic: {
      world: "system-workspace-v2" as const,
      backdrop: "blueprint-v1" as const,
      shots: [
        {
          fromCaptionId: "cue-1",
          camera: "workspace" as const,
          intake: false,
        },
        {
          fromCaptionId: "cue-5",
          camera: "exchange" as const,
          intake: false,
        },
        {
          fromCaptionId: "cue-6",
          camera: "tool" as const,
          intake: false,
        },
        {
          fromCaptionId: "cue-7",
          camera: "exchange" as const,
          intake: false,
        },
        {
          fromCaptionId: "cue-8",
          camera: "workspace" as const,
          intake: false,
        },
      ],
    },
    visualBeats: {
      version: 2 as const,
      beats: beats.map((beat): ChannelVisualBeatTrack["beats"][number] =>
        beat.captionId === "cue-6"
          ? {
              captionId: "cue-6",
              boundary: "start",
              kind: "operation",
              object: 1,
              action: "inspect",
            }
          : beat,
      ),
    },
  };
  const overlapping = {
    ...missingService,
    visualBeats: {
      version: 2 as const,
      beats: [
        ...missingService.visualBeats.beats.slice(0, 7),
        { ...beats[7]!, captionId: "cue-7", boundary: "middle" as const },
      ],
    },
  };
  return structuredClone({
    profile,
    reference,
    source,
    corrected,
    missingService,
    overlapping,
  });
}

/** Synthetic reproduction of the third attempt's all-explicit transfer
 * representation. Uses the existing measured-caption fixture, not a receipt
 * or accepted model output. No automatic substitution in production. */
export function explicitTransferReviewFixture() {
  const fixture = directorContractRegressionFixture();
  const { corrected } = fixture;
  const beats = corrected.visualBeats.beats;
  const transfers: ChannelVisualBeatTrack["beats"] = [
    ...beats.slice(0, 4),
    {
      captionId: "cue-5",
      boundary: "start",
      kind: "communication",
      transfers: [
        { from: 0, to: 1, kind: "delivered", label: "Status request" },
        { from: 1, to: 2, kind: "delivered", label: "Status query" },
        { from: 2, to: 1, kind: "delivered", label: "Status data" },
      ],
    },
    {
      captionId: "cue-7",
      boundary: "start",
      kind: "communication",
      transfers: [
        { from: 1, to: 0, kind: "delivered", label: "Data return" },
      ],
    },
    beats[7]!,
  ];
  return {
    ...fixture,
    proposal: {
      ...corrected,
      cues: corrected.cues.map((cue) => ({
        ...cue,
        event: { kind: "none" as const },
      })),
      visualBeats: { version: 2 as const, beats: transfers },
    },
  };
}
