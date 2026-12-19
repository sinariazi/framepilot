import { Img, useCurrentFrame } from "remotion";
import { artworkSequenceWindows, type Scene } from "@framepilot/schemas";
import type { SceneViewProps } from "./contracts.ts";
import { bundledArtwork } from "./BundledArtwork.ts";
import { fitText, safeBounds, themeTokens } from "./layout.ts";
import { SceneCanvas } from "./SceneCanvas.tsx";

type ArtworkScene = Extract<Scene, { type: "artwork-sequence" }>;
type Props = SceneViewProps<ArtworkScene>;

export function ArtworkSequenceVisual({
  scene,
  theme,
  format,
  durationInFrames,
  captions,
  frame,
}: Props & { frame: number }) {
  const p = scene.props;
  const windows = captions?.length
    ? artworkSequenceWindows(p, captions, format.fps, durationInFrames)
    : [];
  const active = windows.length
    ? windows.reduce(
        (index, window, i) => (frame >= window.startFrame ? i : index),
        -1,
      )
    : 0;
  const phase = p.phases[Math.max(active, 0)]!;
  const introductory = active < 0;
  const bounds = safeBounds(format);
  const tokens = themeTokens(theme);
  const width = bounds.width;
  const height = bounds.height;
  const gap = Math.round(height * 0.025);
  const mediaHeight = Math.round(height * 0.55);
  const artWidth = introductory
    ? Math.min(width * 0.7, mediaHeight * 0.8)
    : Math.min((width * 0.86) / phase.assets.length, mediaHeight * 0.8);
  const artHeight = Math.min(mediaHeight * 0.72, artWidth);
  const summary = introductory ? p.introduction : phase.summary;
  const subjects = introductory ? phase.assets.slice(0, 1) : phase.assets;
  const elapsed =
    active >= 0 && windows[active]
      ? frame - windows[active]!.startFrame
      : format.fps;
  const reveal = Math.min(
    1,
    Math.max(0, elapsed / Math.max(1, Math.round(format.fps * 0.3))),
  );
  return (
    <SceneCanvas theme={theme} format={format}>
      <div
        style={{
          width,
          height,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap,
        }}
      >
        <div
          style={{
            width,
            height: height * 0.13,
            textAlign: "center",
            color: tokens.accent,
            fontWeight: 700,
            fontSize: fitText(
              p.title,
              width,
              height * 0.13,
              Math.round(height * 0.072),
            ),
          }}
        >
          {p.title}
        </div>
        <div
          data-artwork-phase={active}
          style={{
            width,
            height: mediaHeight,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            gap,
            background: "rgba(127,127,127,.06)",
            borderRadius: 18,
          }}
        >
          <>
            {!introductory && phase.relationship && (
              <div
                style={{
                  color: tokens.accent,
                  fontWeight: 700,
                  textAlign: "center",
                  height: mediaHeight * 0.105,
                  fontSize: fitText(
                    phase.relationship,
                    width * 0.9,
                    mediaHeight * 0.105,
                    Math.round(height * 0.043),
                  ),
                }}
              >
                {phase.relationship}
              </div>
            )}
            <div
              style={{
                width: width * 0.96,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: Math.round(width * 0.025),
                opacity: 0.65 + 0.35 * reveal,
                transform: `scale(${0.97 + 0.03 * reveal})`,
              }}
            >
              {subjects.map((asset) => {
                const art = bundledArtwork(asset.id, asset.sha256);
                return (
                  <div
                    key={asset.id}
                    style={{
                      width: artWidth,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: Math.round(gap * 0.45),
                    }}
                  >
                    <div
                      style={{
                        width: artHeight,
                        height: artHeight,
                        display: "flex",
                        justifyContent: "center",
                        alignItems: "center",
                        borderRadius: Math.round(artHeight * 0.11),
                        background:
                          art.style === "tabler-outline"
                            ? "#e8f2f6"
                            : "transparent",
                      }}
                    >
                      <Img
                        data-artwork-id={asset.id}
                        src={art.src}
                        alt={asset.label}
                        style={{
                          width: "81%",
                          height: "81%",
                          objectFit: "contain",
                        }}
                      />
                    </div>
                    <div
                      style={{
                        height: mediaHeight * 0.115,
                        width: artWidth,
                        textAlign: "center",
                        fontWeight: 700,
                        fontSize: fitText(
                          asset.label,
                          artWidth,
                          mediaHeight * 0.115,
                          Math.round(height * 0.049),
                        ),
                        lineHeight: 1.15,
                      }}
                    >
                      {asset.label}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        </div>
        {
          <div
            style={{
              width: width * 0.92,
              textAlign: "center",
              fontWeight: 700,
              height: height * 0.095,
              fontSize: fitText(
                summary,
                width * 0.92,
                height * 0.095,
                Math.round(height * 0.061),
              ),
            }}
          >
            {summary}
          </div>
        }
        {!introductory && (
          <div
            style={{
              width: width * 0.9,
              textAlign: "center",
              height: height * 0.1,
              fontSize: fitText(
                phase.detail,
                width * 0.9,
                height * 0.1,
                Math.round(height * 0.04),
              ),
              lineHeight: 1.2,
            }}
          >
            {phase.detail}
          </div>
        )}
      </div>
    </SceneCanvas>
  );
}

export function ArtworkSequenceScene(props: Props) {
  const frame = useCurrentFrame();
  return <ArtworkSequenceVisual {...props} frame={frame} />;
}
