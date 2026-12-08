import {
  compileIllustratedChoreographyV1,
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

  const boundary = (ms: number) => Math.ceil((ms * fps) / 1000);
  const second = captions[1]!;
  const third = captions[2]!;
  const start = boundary(captions[0]!.startMs);
  const loss = Math.floor(
    (boundary(second.startMs) + boundary(second.endMs)) / 2,
  );
  const retry = Math.floor(
    (boundary(third.startMs) + boundary(third.endMs)) / 2,
  );
  const arrived = boundary(third.endMs);
  const consequence = boundary(captions[4]!.startMs);
  if (!(
    start < loss &&
    loss < retry &&
    retry < arrived &&
    arrived <= consequence &&
    consequence < durationInFrames
  ))
    throw new Error("Insufficient packet loss story timing.");

  function at(frame: number) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= durationInFrames)
      throw new Error("Invalid packet loss preview frame.");
    const stage =
      frame < loss
        ? "send"
        : frame < retry
          ? "timeout"
          : frame < arrived
            ? "retry"
            : frame < consequence
              ? "arrived"
              : "consequence";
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
