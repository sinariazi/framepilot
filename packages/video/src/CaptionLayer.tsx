import type { Caption, VideoFormat } from "@framepilot/schemas";
import { captionFrameRange } from "@framepilot/timeline";
import { fitText, subtitleLayout } from "./layout.ts";

export function activeCaption(
  cues: readonly Caption[],
  frame: number,
  fps: VideoFormat["fps"],
): Caption | undefined {
  return cues.find((cue) => {
    const range = captionFrameRange(cue, fps);
    return (
      frame >= range.startFrame &&
      frame < range.startFrame + range.durationInFrames
    );
  });
}

export function CaptionLayer({
  text,
  format,
}: {
  text: string;
  format: VideoFormat;
}) {
  const band = subtitleLayout(format);
  const size = fitText(
    text,
    format.width - band.side * 2 - 48,
    band.height - 20,
    48,
    1.18,
  );
  return (
    <div
      style={{
        position: "absolute",
        left: band.side,
        right: band.side,
        top: band.top,
        height: band.height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          maxWidth: "100%",
          maxHeight: "100%",
          overflow: "hidden",
          boxSizing: "border-box",
          padding: "10px 24px",
          borderRadius: 12,
          backgroundColor: "#191919",
          color: "#ffffff",
          fontFamily: "Arial, sans-serif",
          fontWeight: 600,
          fontSize: size,
          lineHeight: 1.18,
          textAlign: "center",
          overflowWrap: "anywhere",
        }}
      >
        {text}
      </div>
    </div>
  );
}
