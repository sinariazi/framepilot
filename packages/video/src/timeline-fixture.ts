import storyboard from "../../../examples/storyboard.json";
import theme from "../../../examples/theme.json";
import { compileSilentTimeline } from "@framepilot/timeline";
import {
  COMPONENT_VERSION,
  validateRenderManifest,
  type MasterProps,
} from "./contracts.ts";

export const TIMELINE_FIXTURE_ID = "FramePilotTimeline";
export const timelineFixtureProps: MasterProps = {
  manifest: validateRenderManifest(
    compileSilentTimeline(storyboard, theme, {
      manifestId: "fp008-timeline",
      projectId: "fixture-project",
      revisionId: "fixture-revision",
      componentVersion: COMPONENT_VERSION,
      seed: 42,
      transitions: { process: { type: "fade", durationFrames: 12 } },
    }),
  ),
};
