import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SceneSchema, ThemeSchema, FlowDetailSchema, architectureArtworkForDiagram,
  flowWindows, type FlowDetail, type VideoFormat,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { flowFrame } from "./AuthoredFlowVisual.tsx";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v2.json";
import design from "../../../content/systems-of-tomorrow/message-queues-visuals.json";
import themeInput from "../../../examples/theme.json";

vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return { ...actual, Img: ({ src, alt, style }: ComponentProps<typeof actual.Img>) =>
    createElement("img", { src, alt, style }) };
});
const detail=FlowDetailSchema.parse(design.scenes.find(s=>s.sceneId==="authored-05")?.conceptualDetail);
const old=SceneSchema.parse(film.authoredStoryboard.scenes.find(s=>s.id==="authored-05"));
if(old.type!=="diagram"||!("objectVersion" in old.props))throw Error("Expected retained diagram.");
const first=SceneSchema.parse({...old,conceptualDetail:detail,
  props:{...old.props,artworkPresentation:architectureArtworkForDiagram(old.props,2)}});
if(first.type!=="diagram")throw Error("Expected diagram.");

const otherDetail:FlowDetail={
  kind:"flow-v1",intro:"An illustrative document handoff.",
  actors:[{nodeId:"editor",role:"Editing",tone:"accent"},{nodeId:"store",role:"Storage",tone:"group"}],
  tokens:[{id:"draft",label:"D",nodeId:"editor"}],
  phases:[
    {type:"transfer",phrase:"The editor saves a draft",summary:"Save the draft.",note:"The document moves to storage.",
      from:"editor",to:"store",tokenIds:["draft"]},
    {type:"transfer",phrase:"The editor retrieves the draft",summary:"Retrieve the draft.",note:"The same document returns for editing.",
      from:"store",to:"editor",tokenIds:["draft"]},
  ],
};
const otherProps={...old.props,title:"Document handoff",
  nodes:[{id:"editor",label:"Editing Service",kind:"server" as const},{id:"store",label:"Document Store",kind:"database" as const}],
  edges:[{from:"editor",to:"store"},{from:"store",to:"editor"}]};
const other=SceneSchema.parse({...old,id:"unrelated-document-flow",
  narration:otherDetail.phases.map(p=>p.phrase+".").join(" "),
  conceptualDetail:otherDetail,authoredMotion:{version:1,anchors:[{type:"highlight",nodeId:"editor",phrase:otherDetail.phases[0]!.phrase}]},
  props:{...otherProps,artworkPresentation:architectureArtworkForDiagram(otherProps,2)}});
if(other.type!=="diagram")throw Error("Expected diagram.");
const dark=ThemeSchema.parse({...themeInput,background:"#101E30",foreground:"#E4EDF5",accent:"#6ED4DF"});
const light=ThemeSchema.parse(themeInput);
const formats:VideoFormat[]=[{width:1920,height:1080,fps:30},{width:1080,height:1920,fps:30}];
const captionsFor=(d:FlowDetail)=>d.phases.map((p,i)=>({id:"cue-"+i,text:p.phrase,startMs:1000+2000*i,endMs:3000+2000*i}));
const frames=360;
const windows=flowWindows(detail,captionsFor(detail),30,frames);
describe("production-line finite illustrative flow portability",()=>{
  it("preserves actual narration and topology while accepting independent bidirectional content",()=>{
    expect(first.narration).toBe(old.narration);
    expect(first.props.nodes).toEqual(old.props.nodes);
    expect(first.props.edges).toEqual(old.props.edges);
    expect(other.narration).not.toBe(first.narration);
    expect(other.props.edges).toHaveLength(2);
  });
  it("rejects foreign identities, duplicate tokens, wrong source, nonexistent routes and invalid anchors",()=>{
    const initial=detail.phases[0]!;
    if(initial.type!=="transfer")throw Error("Expected transfer.");
    const replacePhase=(p:unknown)=>({...detail,phases:[p,...detail.phases.slice(1)]});
    for(const bad of [
      {...detail,actors:[...detail.actors].reverse()},
      {...detail,tokens:[detail.tokens[0],...detail.tokens]},
      {...detail,tokens:detail.tokens.map((t,i)=>i===0?{...t,nodeId:"foreign"}:t)},
      replacePhase({...initial,tokenIds:["work-a"]}),
      replacePhase({...initial,tokenIds:["work-b","work-b"]}),
      replacePhase({...initial,to:"worker"}),
      replacePhase({...initial,phrase:"invented phrase"}),
      {...detail,phases:[...detail.phases].reverse()},
      {...detail,script:"alert(1)"},
    ])expect(SceneSchema.safeParse({...first,conceptualDetail:bad}).success).toBe(false);
  });
  it("resolves measured windows and preserves token identity without duplication or loss",()=>{
    expect(windows).toEqual(Array.from({length:5},(_,i)=>({startFrame:30+60*i,endFrame:90+60*i})));
    expect(()=>flowWindows(detail,captionsFor(detail).slice(1),30,frames)).toThrow();
    expect(()=>flowWindows(detail,captionsFor(detail),30,329)).toThrow();
    const short=captionsFor(detail).map((c,i)=>i===2?{...c,endMs:c.startMs+100}:c);
    expect(()=>flowWindows(detail,short,30,frames)).toThrow();
    for(let frame=0;frame<frames;frame++){
      const state=flowFrame(detail,windows,frame);
      const ids=[...state.locations.keys(),...(state.moving?[state.moving.id]:[])];
      expect(ids.sort()).toEqual(detail.tokens.map(t=>t.id).sort());
    }
    const pending=(frame:number)=>[...flowFrame(detail,windows,frame).locations.values()].filter(id=>id==="queue").length;
    expect([pending(29),pending(90-1),pending(149),pending(210),pending(270)]).toEqual([1,1,1,3,1]);
    expect(flowFrame(detail,windows,30).moving).toMatchObject({id:"work-b",from:"order",to:"queue",progress:0});
    expect(flowFrame(detail,windows,89).moving?.progress).toBe(1);
    expect(flowFrame(detail,windows,330).moving).toBeUndefined();
    expect(flowFrame(detail,windows,330).locations.get("work-e")).toBe("queue");
  });
  it.each(formats)("renders both narratives and themes on canonical DiagramVisual at $width",format=>{
    const render=(scene:typeof first,d:FlowDetail,theme:typeof dark,frame:number)=>renderToStaticMarkup(createElement(DiagramVisual,{
      scene,theme,format,frame,durationInFrames:frames,seed:1,captions:captionsFor(d)}));
    const early=render(first,detail,dark,45),end=render(first,detail,dark,330);
    const unrelated=render(other,otherDetail,light,105);
    expect(early).toContain('data-flow-moving="true"');
    expect(early.match(/data-flow-token=/g)).toHaveLength(5);
    expect(end.match(/data-flow-token=/g)).toHaveLength(5);
    expect(end).not.toContain('data-flow-moving="true"');
    expect(end).toContain("Buffering buys time, not capacity.");
    expect(end).toContain('data-conceptual-composition="flow-v1"');
    expect(end.match(/data-architecture-artwork=/g)).toHaveLength(3);
    expect(unrelated).toContain("Retrieve the draft.");
    expect(unrelated).toContain("Document Store");
    expect(unrelated).toContain("#63439B");
    expect(unrelated).toContain("#F5F2EA");
    expect(unrelated.match(/data-flow-token=/g)).toHaveLength(1);
    expect(unrelated).not.toContain("Buffering buys time");
  });
});
