import { useMemo } from "react";
import {
  compileBoundExecution,
  type ResolvedScene,
  type VideoManifest,
} from "@framepilot/schemas";
import { ArchitectureExecutionDiagram } from "./ArchitectureExecutionDiagram.tsx";

// The existing master owns narration, caption layout and transitions.
// This projection draws only the verified scene-local visual.
export function ManifestExecutionVisual({
  manifest,
  entry,
  frame,
}: {
  manifest: VideoManifest;
  entry: ResolvedScene;
  frame: number;
}) {
  const resolved = useMemo(
    () => compileBoundExecution(manifest, entry, entry.executionBinding),
    [manifest, entry],
  );
  const theme = manifest.theme;
  return (
    <ArchitectureExecutionDiagram
      resolved={{
        ...resolved,
        profile: {
          theme,
          captions: {
            background: theme.background,
            foreground: theme.foreground,
            font: theme.font,
            size: "standard",
          },
        },
      }}
      frame={frame}
      captionMode="sidecar"
      current={resolved.compiled.at(frame)}
    />
  );
}
