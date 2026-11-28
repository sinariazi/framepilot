import { Composition, type CalculateMetadataFunction } from "remotion";
import {
  COMPOSITION_ID,
  compositionMetadata,
  type MasterProps,
} from "./contracts.ts";
import { fixtureProps } from "./fixture.ts";
import { MasterComposition } from "./MasterComposition.tsx";
import {
  TIMELINE_FIXTURE_ID,
  timelineFixtureProps,
} from "./timeline-fixture.ts";

const calculateMetadata: CalculateMetadataFunction<MasterProps> = ({ props }) =>
  compositionMetadata(props.manifest, props.captionMode);

export function RemotionRoot() {
  return (
    <>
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
      <Composition
        id={TIMELINE_FIXTURE_ID}
        component={MasterComposition}
        defaultProps={timelineFixtureProps}
        width={timelineFixtureProps.manifest.format.width}
        height={timelineFixtureProps.manifest.format.height}
        fps={timelineFixtureProps.manifest.format.fps}
        durationInFrames={timelineFixtureProps.manifest.durationInFrames}
        calculateMetadata={calculateMetadata}
      />
    </>
  );
}
