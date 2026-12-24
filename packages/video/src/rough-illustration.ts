import rough from "roughjs";
import type { Options } from "roughjs/bin/core";

export const ROUGH_ILLUSTRATION_VERSION = "rough-illustration-v1" as const;

export type RoughIllustrationShape =
  | {
      kind: "rectangle";
      x: number;
      y: number;
      width: number;
      height: number;
    }
  | {
      kind: "ellipse";
      x: number;
      y: number;
      width: number;
      height: number;
    }
  | {
      kind: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | {
      kind: "path";
      d: string;
    };

export type RoughIllustrationPath = {
  d: string;
  stroke: string;
  strokeWidth: number;
  fill: string;
};

export function illustrationSeed(identity: string): number {
  let hash = 2166136261;

  for (let i = 0; i < identity.length; i++) {
    hash ^= identity.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return ((hash >>> 0) % 2147483646) + 1;
}

export function createRoughIllustration(
  identity: string,
  shape: RoughIllustrationShape,
  options: Omit<Options, "seed"> = {},
): RoughIllustrationPath[] {
  const generator = rough.generator();

  const drawingOptions: Options = {
    roughness: 0.8,
    bowing: 0.7,
    stroke: "#292D32",
    strokeWidth: 1.5,
    fillStyle: "solid",
    ...options,
    seed: illustrationSeed(identity),
  };

  const drawable = (() => {
    switch (shape.kind) {
      case "rectangle":
        return generator.rectangle(
          shape.x,
          shape.y,
          shape.width,
          shape.height,
          drawingOptions,
        );

      case "ellipse":
        return generator.ellipse(
          shape.x,
          shape.y,
          shape.width,
          shape.height,
          drawingOptions,
        );

      case "line":
        return generator.line(
          shape.x1,
          shape.y1,
          shape.x2,
          shape.y2,
          drawingOptions,
        );

      case "path":
        return generator.path(shape.d, drawingOptions);
    }
  })();

  return generator.toPaths(drawable).map((path) => ({
    d: path.d,
    stroke: path.stroke,
    strokeWidth: path.strokeWidth,
    fill: path.fill ?? "none",
  }));
}
