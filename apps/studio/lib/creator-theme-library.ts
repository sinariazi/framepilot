import type { CreatorThemeReferenceV1 } from "@framepilot/schemas";
import { listBrands } from "./brand-client";
import { listChannels } from "./channel-client";

export type CreatorThemeOption = {
  reference: CreatorThemeReferenceV1;
  label: string;
  kind: "brand" | "profile";
};
export const themeReferenceKey = (ref:CreatorThemeReferenceV1) =>
  ref.presetId+":"+ref.presetVersion+":"+ref.sha256;

// Discover current library heads using existing APIs. Historical references
// on a saved channel remain exact even if the latest library head advances.
// Bound discovery; reject a malformed/repeating cursor instead of hanging.
export async function readCreatorThemeCatalog(authoring:boolean,signal?:AbortSignal):Promise<CreatorThemeOption[]> {
  const items:CreatorThemeOption[]=[];
  let after:string|undefined;
  const seen=new Set<string>();
  for(let page=0;page<100;page++){
    const result=await listBrands(after,signal);
    items.push(...result.presets.map(({preset,sha256})=>({reference:{presetId:preset.theme.id,presetVersion:preset.revision,sha256},label:preset.theme.name,kind:"brand" as const})));
    if(!result.nextCursor)break;
    if(seen.has(result.nextCursor)||page===99)throw Error("Theme library pagination limit.");
    seen.add(result.nextCursor);after=result.nextCursor;
  }
  if(authoring){
    after=undefined;seen.clear();
    for(let page=0;page<100;page++){
      const result=await listChannels(after,signal);
      items.push(...result.profiles.map(({profile,sha256})=>({reference:{presetId:profile.theme.id,presetVersion:profile.revision,sha256},label:profile.theme.name,kind:"profile" as const})));
      if(!result.nextCursor)break;
      if(seen.has(result.nextCursor)||page===99)throw Error("Theme library pagination limit.");
      seen.add(result.nextCursor);after=result.nextCursor;
    }
  }
  return items;
}
