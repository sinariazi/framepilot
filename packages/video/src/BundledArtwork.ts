import { BUNDLED_ARTWORK_V1 } from "@framepilot/schemas";
import tabler from "../python/framepilot_video/assets/tabler-architecture-v1.json" with { type: "json" };
import fluent from "../python/framepilot_video/assets/fluent-color-objects-v1.json" with { type: "json" };
import part1 from "../python/framepilot_video/assets/fluent-color-objects-part1.json" with { type: "json" };
import part2 from "../python/framepilot_video/assets/fluent-color-objects-part2.json" with { type: "json" };

const sources: Record<string, string> = { ...part1, ...part2 };
export function bundledArtwork(id: string, sha256: string) {
  const metadata = BUNDLED_ARTWORK_V1.assets.find(
    (a) => a.id === id && a.sha256 === sha256,
  );
  if (!metadata) throw Error("Unsupported pinned artwork identity.");
  const svg =
    tabler.assets.find(
      (a) => a.id === id && a.gitBlobSha === metadata.gitBlobSha,
    )?.svg ??
    sources[
      fluent.assets.find(
        (a) => a.id === id && a.gitBlobSha === metadata.gitBlobSha,
      )?.path ?? ""
    ];
  if (!svg) throw Error("Pinned artwork bytes missing.");
  // No external URL, network request, untrusted SVG or regenerated illustration.
  return {
    svg,
    style: metadata.style,
    src: "data:image/svg+xml," + encodeURIComponent(svg),
  };
}
