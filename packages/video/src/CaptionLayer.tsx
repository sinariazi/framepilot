import type { Caption, VideoFormat } from "@framepilot/schemas";
import { captionFrameRange } from "@framepilot/timeline";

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
  const size = Math.min(48, Math.floor(format.width / 30));
  return (
    <div
      style={{
        position: "absolute",
        left: "8%",
        right: "8%",
        top: "84%",
        bottom: "3%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          maxWidth: "100%",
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
