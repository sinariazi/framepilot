import { Composition, registerRoot, useCurrentFrame } from "remotion";
import { IllustratedCompositionV1Schema, authoredIllustratedCues, type IllustratedCompositionV1, type VideoFormat } from "@framepilot/schemas";
import { DirectedEditorialV1 } from "./DirectedEditorialV1.tsx";
import { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";

type Props = { composition: IllustratedCompositionV1; format: VideoFormat; frames: number };
const fallback: Props = {
  composition: {version:1, packVersion:1, title:"Qualification placeholder", layout:"character-story", objects:[{id:"actor",kind:"person",label:"Actor",appearance:{kind:"person",expression:"neutral",pose:"neutral"}}],relationships:[]},
  format:{width:1920,height:1080,fps:30}, frames:240,
};
function Probe(props: Props) {
  const frame = useCurrentFrame();
  const composition = IllustratedCompositionV1Schema.parse(props.composition);
  const actions = composition.authoredCharacterActions?.actions ?? [];
  if (!actions.length) throw new Error("Qualification requires authored actions");
  const audioDurationMs = Math.floor(props.frames * 1000 / props.format.fps);
  // Synthetic caption clock for isolated renderer testing only, not production audio evidence.
  const captions = actions.map((action,i)=>({id:`cue-${i}`,text:action.phrase,startMs:Math.floor((i+1)*audioDurationMs/(actions.length+2)),endMs:Math.floor((i+2)*audioDurationMs/(actions.length+2))}));
  const motion = compileIllustratedMotionV1({version:1,revisionId:"qualification",sceneId:"qualification",audioAssetId:"synthetic",audioSha256:"0".repeat(64),audioDurationMs,captions,fps:props.format.fps,durationInFrames:props.frames,composition,cues:authoredIllustratedCues(composition,captions)});
  return <DirectedEditorialV1 composition={composition} format={props.format} frame={frame} motion={motion}/>;
}
function Root(){return <Composition id="EditorialCapabilityProbe" component={Probe} defaultProps={fallback} width={1920} height={1080} fps={30} durationInFrames={240} calculateMetadata={({props})=>({width:props.format.width,height:props.format.height,fps:props.format.fps,durationInFrames:props.frames})}/>;}
registerRoot(Root);
