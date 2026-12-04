import { compileBrandRenderPlan } from "@framepilot/timeline";
import preset from "../../../examples/brand-preset.json";
import { fixtureProps } from "./fixture.ts";
import type { BrandCompositionProps } from "./brand-composition-contracts.ts";

export const brandFixtureProps: BrandCompositionProps = {
  plan: compileBrandRenderPlan(
    { ...fixtureProps.manifest, theme: preset.theme },
    preset,
  ),
};
