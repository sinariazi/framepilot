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

function IllustratedScene({ scene, theme, format }: SceneViewProps<Extract<Scene, { type: "illustrated-composition" }>>) {
  return <IllustratedCompositionVisualV1 input={scene.props} theme={theme} format={format} />;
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
} satisfies Registry;

// Explicit narrowing preserves the scene/props correlation without unsafe casts.
export function SceneView({ scene, ...props }: SceneViewProps) {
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
    case "illustrated-composition":
      return <IllustratedScene {...props} scene={scene} />;
    default: {
      const exhaustive: never = scene;
      throw new Error("Unsupported scene type: " + String(exhaustive));
    }
  }
}
