import { Composition, type CalculateMetadataFunction } from "remotion";
import {
  COMPOSITION_ID,
  compositionMetadata,
  type MasterProps,
} from "./contracts.ts";
import { fixtureProps } from "./fixture.ts";
import { MasterComposition } from "./MasterComposition.tsx";

const calculateMetadata: CalculateMetadataFunction<MasterProps> = ({ props }) =>
  compositionMetadata(props.manifest);

export function RemotionRoot() {
  return (
    <Composition
      id={COMPOSITION_ID}
      component={MasterComposition}
      defaultProps={fixtureProps}
      width={fixtureProps.manifest.format.width}
      height={fixtureProps.manifest.format.height}
      fps={fixtureProps.manifest.format.fps}
      durationInFrames={fixtureProps.manifest.durationInFrames}
      calculateMetadata={calculateMetadata}
    />
  );
}
