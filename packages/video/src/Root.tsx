import { Composition, type CalculateMetadataFunction } from "remotion";
import {
  COMPOSITION_ID,
  compositionMetadata,
  type MasterProps,
} from "./contracts.ts";
import { fixtureProps } from "./fixture.ts";
import { MasterComposition } from "./MasterComposition.tsx";
import { BrandComposition } from "./BrandComposition.tsx";
import { brandFixtureProps } from "./brand-fixture.ts";
import {
  BRAND_COMPOSITION_ID,
  brandCompositionMetadata,
} from "./brand-composition-contracts.ts";
import { IllustratedComposition } from "./IllustratedComposition.tsx";
import { NarratedIllustratedComposition } from "./NarratedIllustratedComposition.tsx";
import {
  NARRATED_ILLUSTRATED_ID,
  narratedIllustratedMetadata,
} from "./narrated-illustration-contracts.ts";
import {
  ILLUSTRATED_COMPOSITION_ID,
  illustratedMetadata,
} from "./illustration-contracts.ts";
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
        id={ILLUSTRATED_COMPOSITION_ID}
        component={IllustratedComposition}
        defaultProps={{ manifest: fixtureProps.manifest }}
        width={fixtureProps.manifest.format.width}
        height={fixtureProps.manifest.format.height}
        fps={fixtureProps.manifest.format.fps}
        durationInFrames={fixtureProps.manifest.durationInFrames}
        calculateMetadata={({ props }) => illustratedMetadata(props.manifest)}
      />
      <Composition
        id={NARRATED_ILLUSTRATED_ID}
        component={NarratedIllustratedComposition}
        defaultProps={fixtureProps}
        width={fixtureProps.manifest.format.width}
        height={fixtureProps.manifest.format.height}
        fps={fixtureProps.manifest.format.fps}
        durationInFrames={fixtureProps.manifest.durationInFrames}
        calculateMetadata={({ props }) =>
          narratedIllustratedMetadata(props.manifest, props.captionMode)
        }
      />
      <Composition
        id={BRAND_COMPOSITION_ID}
        component={BrandComposition}
        defaultProps={brandFixtureProps}
        width={brandFixtureProps.plan.content.format.width}
        height={brandFixtureProps.plan.content.format.height}
        fps={brandFixtureProps.plan.content.format.fps}
        durationInFrames={brandFixtureProps.plan.durationInFrames}
        calculateMetadata={({ props }) =>
          brandCompositionMetadata(props.plan, props.captionMode)
        }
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
