import { useMemo } from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import type { ResolvedScene, VideoManifest } from "@framepilot/schemas";
import { fadeOpacity } from "./animation.ts";
import { validateRenderManifest, type MasterProps } from "./contracts.ts";
import { TypographyScene } from "./TypographyScene.tsx";

function SceneLayer({
  entry,
  manifest,
}: {
  entry: ResolvedScene;
  manifest: VideoManifest;
}) {
  const frame = useCurrentFrame();
  const opacity =
    entry.transition.type === "fade"
      ? fadeOpacity(frame, entry.transition.durationFrames)
      : 1;
  if (entry.scene.type !== "typography")
    throw new Error("Unsupported scene type.");
  return (
    <AbsoluteFill style={{ opacity, overflow: "hidden" }}>
      <TypographyScene
        scene={entry.scene}
        theme={manifest.theme}
        format={manifest.format}
        durationInFrames={entry.durationInFrames}
        seed={manifest.seed}
      />
    </AbsoluteFill>
  );
}

export function MasterComposition({ manifest: input }: MasterProps) {
  const manifest = useMemo(() => validateRenderManifest(input), [input]);
  return (
    <AbsoluteFill
      style={{ backgroundColor: manifest.theme.background, overflow: "hidden" }}
    >
      {manifest.scenes.map((entry) => (
        <Sequence
          key={entry.scene.id}
          name={entry.scene.id}
          from={entry.startFrame}
          durationInFrames={entry.durationInFrames}
        >
          <SceneLayer entry={entry} manifest={manifest} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}
