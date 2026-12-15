import { BrandCaption } from "./BrandCaption.tsx";
import type { Caption, VideoFormat, Theme } from "@framepilot/schemas";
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
  theme,
}: {
  text: string;
  format: VideoFormat;
  theme?: Theme;
}) {
  if (theme?.brandPresentation)
    return (
      <BrandCaption
        text={text}
        format={format}
        theme={theme}
        style={theme.brandPresentation.captions}
      />
    );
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
