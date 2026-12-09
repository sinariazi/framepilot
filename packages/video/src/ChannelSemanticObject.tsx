import {
  channelEditorialAssets,
  isChannelEditorialAssetKind,
  type ChannelSemanticPlanV1,
  type IllustratedAssetAppearanceV1,
} from "@framepilot/schemas";
import { CinematicProp, isCinematicProp } from "./CinematicProp.tsx";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";

type Props = {
  kind: ChannelSemanticPlanV1["objects"][number]["kind"];
  background: string;
  foreground: string;
  accent: string;
  appearance?: IllustratedAssetAppearanceV1;
};

// Original renderer artwork. Technical objects reuse the repository's fixed
// diagram glyphs. All new objects fit the established 132-unit radius.
export function ChannelSemanticObject({ kind, ...palette }: Props) {
  if (!isChannelEditorialAssetKind(kind))
    return <ExpressiveIllustratedAssetV1 kind={kind} {...palette} />;
  if (isCinematicProp(kind)) return <CinematicProp kind={kind} {...palette} />;
  const { background, foreground, accent } = palette;
  return (
    <g
      data-editorial-asset={kind}
      data-editorial-category={channelEditorialAssets[kind].category}
      stroke={foreground}
      strokeWidth={5}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill={background}
    >
      {kind === "laptop" ? (
        <>
          <rect x={-82} y={-62} width={164} height={108} rx={10} />
          <rect
            x={-70}
            y={-50}
            width={140}
            height={84}
            rx={3}
            fill={accent}
            fillOpacity={0.28}
            stroke="none"
          />
          <path d="M-83 45 L-108 68 H108 L83 45 Z M-24 59 H24" />
          <path d="M-47 -27 H39 M-47 -9 H23 M-47 9 H45" stroke={accent} />
        </>
      ) : kind === "phone" ? (
        <>
          <rect x={-43} y={-84} width={86} height={168} rx={16} />
          <rect
            x={-32}
            y={-60}
            width={64}
            height={112}
            rx={6}
            fill={accent}
            fillOpacity={0.3}
            stroke="none"
          />
          <path d="M-12 -72 H12 M-9 68 H9" />
          <path d="M-20 -17 H20 M-20 1 H9 M-20 19 H16" stroke={accent} />
        </>
      ) : (
        <DiagramObjectGlyph
          kind={kind}
          x={-116}
          y={-116}
          size={232}
          color={foreground}
        />
      )}
    </g>
  );
}
