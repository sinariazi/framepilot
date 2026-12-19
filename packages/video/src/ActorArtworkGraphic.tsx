import { Img } from "remotion";
import type { ActorArtwork, Theme } from "@framepilot/schemas";
import { bundledArtwork } from "./BundledArtwork.ts";

// Render the actual pinned source as an actor, not a second ornamental badge.
// Monochrome source art adapts to the theme by a presentation filter; the
// source bytes, ID and digest remain unchanged. No white icon cards.
export function ActorArtworkGraphic({
  selection,
  size,
  theme,
}: {
  selection: ActorArtwork["nodes"][number];
  size: number;
  theme: Theme;
}) {
  const art = bundledArtwork(selection.assetId, selection.sha256);
  const rgb = [1, 3, 5].map(
    (i) => parseInt(theme.background.slice(i, i + 2), 16) / 255,
  );
  const dark = 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]! < 0.5;
  return (
    <g
      data-actor-artwork={selection.assetId}
      data-actor-node={selection.nodeId}
    >
      <foreignObject x={-size / 2} y={-size / 2} width={size} height={size}>
        <Img
          src={art.src}
          alt=""
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
            filter:
              art.style === "tabler-outline"
                ? dark
                  ? "brightness(0) invert(1)"
                  : "brightness(0)"
                : undefined,
          }}
        />
      </foreignObject>
    </g>
  );
}
