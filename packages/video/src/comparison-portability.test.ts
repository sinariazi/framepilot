import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SceneSchema, ThemeSchema, ComparisonDetailSchema, architectureArtworkForDiagram,
  comparisonWindows, type ComparisonDetail, type VideoFormat,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v2.json";
import design from "../../../content/systems-of-tomorrow/message-queues-visuals.json";
import themeInput from "../../../examples/theme.json";

vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return { ...actual, Img: ({ src, alt, style }: ComponentProps<typeof actual.Img>) =>
    createElement("img", { src, alt, style }) };
});
const detail=ComparisonDetailSchema.parse(design.scenes.find(s=>s.sceneId==="authored-27")?.conceptualDetail);
const old=SceneSchema.parse(film.authoredStoryboard.scenes.find(s=>s.id==="authored-27"));
if(old.type!=="diagram"||!("objectVersion" in old.props))throw Error("Expected retained diagram.");
const first=SceneSchema.parse({...old,conceptualDetail:detail,
  props:{...old.props,artworkPresentation:architectureArtworkForDiagram(old.props,2)}});
if(first.type!=="diagram")throw Error("Expected diagram.");
const otherDetail:ComparisonDetail={
  kind:"comparison-v1",intro:"An illustrative document review schedule.",
  phases:[
    {phrase:"The editor plans reviews",summary:"Compare review schedules.",note:"Relative positions are examples.",
      panels:[{type:"timeline",title:"Review schedule",tone:"accent",rows:[
        {label:"Sequential",tone:"neutral",positions:[.1,.4,.7]},
        {label:"Overlapping",tone:"group",positions:[.1,.2,.3]}]}]},
    {phrase:"The reviewer chooses a plan",summary:"Choose the workflow.",note:"This example is not measured.",
      panels:[{type:"statement",title:"Selected plan",tone:"success",body:"Coordinate the reviewers before editing."}]},
  ],
};
const otherProps={...old.props,title:"Document review schedules",
  nodes:[{id:"editor",label:"Editing Service",kind:"server" as const},{id:"store",label:"Document Store",kind:"database" as const}],
  edges:[{from:"editor",to:"store"}]};
const other=SceneSchema.parse({...old,id:"unrelated-schedules",narration:otherDetail.phases.map(p=>p.phrase+".").join(" "),
  conceptualDetail:otherDetail,authoredMotion:{version:1,anchors:[{type:"highlight",nodeId:"editor",phrase:otherDetail.phases[0]!.phrase}]},
  props:{...otherProps,artworkPresentation:architectureArtworkForDiagram(otherProps,2)}});
if(other.type!=="diagram")throw Error("Expected diagram.");
const light=ThemeSchema.parse(themeInput);
const dark=ThemeSchema.parse({...themeInput,background:"#101E30",foreground:"#E4EDF5",accent:"#6ED4DF"});
const formats:VideoFormat[]=[{width:1920,height:1080,fps:30},{width:1080,height:1920,fps:30}];
const captionsFor=(d:ComparisonDetail)=>d.phases.map((p,i)=>({id:"cue-"+i,text:p.phrase,startMs:1000+2000*i,endMs:3000+2000*i}));
describe("production-line comparison portability",()=>{
  it("preserves actual narration and graph while supporting independent editorial data",()=>{
    expect(first.narration).toBe(old.narration);
    expect(first.props.nodes).toEqual(old.props.nodes);
    expect(first.props.edges).toEqual(old.props.edges);
    expect(other.narration).not.toBe(first.narration);
  });
  it("rejects invalid anchors, duplicate rows and unsafe or overlapping positions",()=>{
    const firstPanel=detail.phases[0]!.panels[0]!;
    if(firstPanel.type!=="timeline")throw Error("Expected timeline.");
    const replacePanel=(p:unknown)=>({...detail,phases:[{...detail.phases[0]!,panels:[p]},...detail.phases.slice(1)]});
    for(const bad of [
      {...detail,phases:[...detail.phases.slice(1),detail.phases[0]]},
      {...detail,phases:detail.phases.map((p,i)=>i===0?{...p,phrase:"invented phrase"}:p)},
      replacePanel({...firstPanel,rows:[firstPanel.rows[0],firstPanel.rows[0]]}),
      ...[[.2,.1],[.2,.21],[.1,1.2]].map(positions=>replacePanel({...firstPanel,rows:[{...firstPanel.rows[0],positions}]})),
      replacePanel({...firstPanel,script:"alert(1)"}),
    ])expect(SceneSchema.safeParse({...first,conceptualDetail:bad}).success).toBe(false);
  });
  it("resolves shared measured windows and preserves distinct capped geometry",()=>{
    const captions=captionsFor(detail);
    expect(comparisonWindows(detail,captions,30,300)).toEqual([
      {startFrame:30,endFrame:90},{startFrame:90,endFrame:150},
      {startFrame:150,endFrame:210},{startFrame:210,endFrame:270}]);
    expect(()=>comparisonWindows(detail,captions.slice(1),30,300)).toThrow();
    expect(()=>comparisonWindows(detail,captions,30,269)).toThrow();
    const p=detail.phases[1]!.panels[0]!;
    if(p.type!=="timeline")throw Error("Expected timeline.");
    const gaps=(values:number[])=>values.slice(1).map((v,i)=>Math.round((v-values[i]!)*100));
    expect(gaps(p.rows[0]!.positions)).toEqual([6,12,24,48]);
    expect(gaps(p.rows[1]!.positions)).toEqual([6,12,18,18]);
  });
  it.each(formats)("renders both narratives and themes via canonical DiagramVisual at $width",format=>{
    const render=(scene:typeof first,d:ComparisonDetail,theme:typeof dark,frame:number)=>renderToStaticMarkup(createElement(DiagramVisual,{
      scene,theme,format,frame,durationInFrames:300,seed:1,captions:captionsFor(d)}));
    const before=render(first,detail,dark,29),early=render(first,detail,dark,89);
    const cap=render(first,detail,dark,149),jitter=render(first,detail,dark,209),end=render(first,detail,dark,269);
    const unrelated=render(other,otherDetail,light,149);
    expect(before).toContain('data-comparison-overview="true"');
    expect(before).not.toContain("Capped backoff");
    expect(early).not.toContain("data-comparison-overview");
    expect(early).toContain("Fixed delay");
    expect(early).not.toContain("Capped backoff");
    expect(cap).toContain("Capped backoff");
    expect(jitter.match(/data-timeline-row=/g)).toHaveLength(6);
    expect(jitter).toContain("#F07888");
    expect(end).toContain("Application retry scheduler");
    expect(end).not.toContain("Aligned retries");
    expect(end.match(/data-architecture-artwork=/g)).toHaveLength(3);
    expect(unrelated).toContain("Selected plan");
    expect(unrelated).toContain("Document Store");
    expect(unrelated).toContain("#17663D");
    expect(unrelated).toContain("#F5F2EA");
    expect(unrelated).not.toContain("retry scheduler");
  });
});
