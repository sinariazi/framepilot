import landscape from "../../../examples/video-fixture-props.json";
import { validateRenderManifest, type MasterProps } from "./contracts.ts";

export const fixtureProps: MasterProps = {
  manifest: validateRenderManifest(landscape.manifest),
};
