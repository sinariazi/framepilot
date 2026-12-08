import {
  compileIllustratedChoreographyV1,
  compileIllustratedStoryBeatsV1,
  type IllustratedChoreographyV1,
} from "@framepilot/schemas";

// Private creator-authored example, not an automatic TCP simulator.
// Caption-segment timing illustrates a possible lost SYN and retry.
export function compilePacketLossStoryV1(input: IllustratedChoreographyV1) {
  const { source } = compileIllustratedChoreographyV1(input);
  const { captions, fps, durationInFrames } = source;
  if (
    source.sceneId !== "episode-03-scene-05" ||
    captions.length !== 5 ||
    source.composition.objects.map((object) => object.kind).join(",") !==
      "browser,server,clock"
  )
    throw new Error("Packet loss preview requires its qualified source.");

  const stages = [
    "send",
    "timeout",
    "retry",
    "arrived",
    "consequence",
  ] as const;
  const story = compileIllustratedStoryBeatsV1(
    { captions, fps, durationInFrames },
    {
      version: 1,
      beats: [
        { id: stages[0], captionId: captions[0]!.id, boundary: "start" },
        { id: stages[1], captionId: captions[1]!.id, boundary: "middle" },
        { id: stages[2], captionId: captions[2]!.id, boundary: "middle" },
        { id: stages[3], captionId: captions[2]!.id, boundary: "end" },
        { id: stages[4], captionId: captions[4]!.id, boundary: "start" },
      ],
    },
  );
  const [start, loss, retry, arrived, consequence] = story.beats.map(
    (beat) => beat.startFrame,
  ) as [number, number, number, number, number];

  function at(frame: number) {
    const stage = stages[story.at(frame).index]!;
    const packet =
      stage === "send"
        ? 0.5 * Math.max(0, (frame - start) / (loss - start))
        : stage === "retry"
          ? (frame - retry) / Math.max(1, arrived - retry - 1)
          : null;
    const wait = Math.max(0, Math.min(frame - loss, retry - loss));
    return {
      stage,
      packet,
      lost: frame >= loss,
      retrySent: frame >= retry,
      retryArrived: frame >= arrived,
      waiting: stage === "timeout",
      waitProgress: wait / (retry - loss),
      clockAngle: (wait * 180) / fps,
    };
  }
  return { at, boundaries: { start, loss, retry, arrived, consequence } };
}
