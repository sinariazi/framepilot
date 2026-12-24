import { useMemo } from "react";
import {
  createRoughIllustration,
  ROUGH_ILLUSTRATION_VERSION,
} from "./rough-illustration";
import type { RoughIllustrationShape } from "./rough-illustration";
import type { Options } from "roughjs/bin/core";

export type RoughIllustrationProps = {
  identity: string;
  shape: RoughIllustrationShape;
  options?: Omit<Options, "seed">;
  transform?: string;
  opacity?: number;
};

export function RoughIllustration({
  identity,
  shape,
  options,
  transform,
  opacity = 1,
}: RoughIllustrationProps) {
  const paths = useMemo(
    () => createRoughIllustration(identity, shape, options),
    [identity, shape, options],
  );

  return (
    <g
      data-illustration-version={ROUGH_ILLUSTRATION_VERSION}
      data-illustration-id={identity}
      transform={transform}
      opacity={opacity}
    >
      {paths.map((path, index) => (
        <path
          key={index}
          d={path.d}
          stroke={path.stroke}
          strokeWidth={path.strokeWidth}
          fill={path.fill}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}
