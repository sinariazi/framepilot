import { ArtworkSequenceScene } from "./ArtworkSequenceVisual.tsx";
import { useCurrentFrame } from "remotion";
import type { Scene, SceneType } from "@framepilot/schemas";
import type { SceneViewProps } from "./contracts.ts";
import { TypographyScene } from "./TypographyScene.tsx";
import { StickFigureScene } from "./StickFigureScene.tsx";
import { DiagramScene } from "./DiagramScene.tsx";
import { ChartScene } from "./ChartScene.tsx";
import { ComparisonScene } from "./ComparisonScene.tsx";
import { WhiteboardScene } from "./WhiteboardScene.tsx";
import { QuoteScene } from "./QuoteScene.tsx";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";

function IllustratedScene({
  scene,
  theme,
  format,
  contentViewport,
  illustratedMotion,
  illustratedInitialState,
}: SceneViewProps<Extract<Scene, { type: "illustrated-composition" }>>) {
  // Static registry rendering remains usable outside Remotion (e.g. editor tests).
  if (!illustratedMotion)
    return (
      <IllustratedCompositionVisualV1
        input={scene.props}
        theme={theme}
        format={format}
        contentViewport={contentViewport}
      />
    );
  return (
    <MeasuredIllustratedScene
      scene={scene}
      theme={theme}
      format={format}
      contentViewport={contentViewport}
      motion={illustratedMotion}
      initial={illustratedInitialState}
    />
  );
}

function MeasuredIllustratedScene({
  scene,
  theme,
  format,
  motion,
  initial,
  contentViewport,
}: Pick<
  SceneViewProps<Extract<Scene, { type: "illustrated-composition" }>>,
  "scene" | "theme" | "format"
> & {
  contentViewport?: SceneViewProps["contentViewport"];
  motion: NonNullable<SceneViewProps["illustratedMotion"]>;
  initial?: SceneViewProps["illustratedInitialState"];
}) {
  const frame = useCurrentFrame();
  return (
    <IllustratedCompositionVisualV1
      input={scene.props}
      theme={theme}
      format={format}
      contentViewport={contentViewport}
      choreography={motion}
      frame={frame}
      initial={initial}
    />
  );
}
import type { ComponentType } from "react";

type Registry = {
  [K in SceneType]: ComponentType<SceneViewProps<Extract<Scene, { type: K }>>>;
};
export const animationRegistry = {
  typography: TypographyScene,
  "stick-figure": StickFigureScene,
  diagram: DiagramScene,
  "line-chart": ChartScene,
  "bar-chart": ChartScene,
  comparison: ComparisonScene,
  whiteboard: WhiteboardScene,
  quote: QuoteScene,
  "illustrated-composition": IllustratedScene,
  "artwork-sequence": ArtworkSequenceScene,
} satisfies Registry;

// Explicit narrowing preserves the scene/props correlation without unsafe casts.
export function SceneView({ scene, ...props }: SceneViewProps) {
  if (
    props.theme.visualStyle === "psychology-cartoon-v1" &&
    scene.type !== "illustrated-composition"
  )
    throw new Error(
      "Psychology cartoon theme requires staged illustrated scenes.",
    );
  switch (scene.type) {
    case "typography":
      return <animationRegistry.typography {...props} scene={scene} />;
    case "stick-figure": {
      const Component = animationRegistry["stick-figure"];
      return <Component {...props} scene={scene} />;
    }
    case "diagram":
      return <animationRegistry.diagram {...props} scene={scene} />;
    case "line-chart": {
      const Component = animationRegistry["line-chart"];
      return <Component {...props} scene={scene} />;
    }
    case "bar-chart": {
      const Component = animationRegistry["bar-chart"];
      return <Component {...props} scene={scene} />;
    }
    case "comparison":
      return <animationRegistry.comparison {...props} scene={scene} />;
    case "whiteboard":
      return <animationRegistry.whiteboard {...props} scene={scene} />;
    case "quote":
      return <animationRegistry.quote {...props} scene={scene} />;
    case "artwork-sequence":
      return <ArtworkSequenceScene {...props} scene={scene} />;
    case "illustrated-composition":
      return <IllustratedScene {...props} scene={scene} />;
    default: {
      const exhaustive: never = scene;
      throw new Error("Unsupported scene type: " + String(exhaustive));
    }
  }
}
