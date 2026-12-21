import { ACTOR_ARTWORK_CATALOG } from "@framepilot/schemas";
import tabler from "../python/framepilot_video/assets/tabler-architecture-v1.json" with { type: "json" };
import fluent from "../python/framepilot_video/assets/fluent-color-objects-v1.json" with { type: "json" };
import part1 from "../python/framepilot_video/assets/fluent-color-objects-part1.json" with { type: "json" };
import part2 from "../python/framepilot_video/assets/fluent-color-objects-part2.json" with { type: "json" };

import contextual from "./contextual-artwork-v1.json" with { type: "json" };

const contextualSources: Record<string, string> = contextual;
const sources: Record<string, string> = { ...part1, ...part2 };
export function bundledArtwork(id: string, sha256: string) {
  const metadata = ACTOR_ARTWORK_CATALOG.find(
    (a) => a.id === id && a.sha256 === sha256,
  );
  if (!metadata) throw Error("Unsupported pinned artwork identity.");
  const svg =
    metadata.style === "framepilot-contextual-v1"
      ? contextualSources[id]
      : historicalSource(id, metadata);
  if (!svg) throw Error("Pinned artwork bytes missing.");
  return {
    svg,
    style: metadata.style,
    src: "data:image/svg+xml," + encodeURIComponent(svg),
  };
}

function historicalSource(
  id: string,
  metadata: (typeof ACTOR_ARTWORK_CATALOG)[number],
) {
  if (!("gitBlobSha" in metadata))
    throw Error("Missing historical source identity.");
  return (
    tabler.assets.find(
      (a) => a.id === id && a.gitBlobSha === metadata.gitBlobSha,
    )?.svg ??
    sources[
      fluent.assets.find(
        (a) => a.id === id && a.gitBlobSha === metadata.gitBlobSha,
      )?.path ?? ""
    ]
  );
}
