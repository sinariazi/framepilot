import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SceneSchema, ThemeSchema, ExtendedComparisonDetailSchema, ComparisonDetailSchema,
  architectureArtworkForDiagram, comparisonWindows, type ExtendedComparisonDetail, type VideoFormat,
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
const detail=ExtendedComparisonDetailSchema.parse(design.scenes.find(s=>s.sceneId==="authored-47")?.conceptualDetail);
const old=SceneSchema.parse(film.authoredStoryboard.scenes.find(s=>s.id==="authored-47"));
if(old.type!=="diagram"||!("objectVersion" in old.props))throw Error("Expected retained diagram.");
const first=SceneSchema.parse({...old,conceptualDetail:detail,
  props:{...old.props,artworkPresentation:architectureArtworkForDiagram(old.props,2)}});
if(first.type!=="diagram")throw Error("Expected diagram.");

const otherDetail:ExtendedComparisonDetail={
  kind:"comparison-v2",intro:"A document review example.",
  phases:[
    {phrase:"The editor checks the revision",summary:"Check the revision.",note:"Display the condition as an example.",
      panels:[{type:"code",title:"Example condition",tone:"accent",language:"Pseudocode",
        lines:["if revision < minimum:", "  request_review()", "else:", "  accept_revision()"],highlightLines:[1,2]}]},
    {phrase:"The reviewer examines the register",summary:"Examine the register.",note:"This register is illustrative.",
      panels:[{type:"records",title:"Example register",tone:"group",provenance:{kind:"illustrative"},
        columns:["Document","Status"],rows:[["Draft A","Review requested"],["Draft B","Accepted"]],highlightRows:[1]}]},
    {phrase:"The reviewer reads the supplied record",summary:"Read the supplied record.",note:"This is a synthetic provenance fixture.",
      panels:[{type:"records",title:"Supplied register",tone:"success",provenance:{kind:"creator-provided",source:"Example review register"},
        columns:["Document","Status"],rows:[["Draft C","Accepted"]],highlightRows:[1]}]},
  ],
};
const otherProps={...old.props,title:"Document review",
  nodes:[{id:"editor",label:"Editing Service",kind:"server" as const},{id:"store",label:"Document Store",kind:"database" as const}],
  edges:[{from:"editor",to:"store"}]};
const other=SceneSchema.parse({...old,id:"unrelated-evidence-panels",narration:otherDetail.phases.map(p=>p.phrase+".").join(" "),
  conceptualDetail:otherDetail,authoredMotion:{version:1,anchors:[{type:"highlight",nodeId:"editor",phrase:otherDetail.phases[0]!.phrase}]},
  props:{...otherProps,artworkPresentation:architectureArtworkForDiagram(otherProps,2)}});
if(other.type!=="diagram")throw Error("Expected diagram.");
const dark=ThemeSchema.parse({...themeInput,background:"#101E30",foreground:"#E4EDF5",accent:"#6ED4DF"});
const light=ThemeSchema.parse(themeInput);
const formats:VideoFormat[]=[{width:1920,height:1080,fps:30},{width:1080,height:1920,fps:30}];
const captionsFor=(d:ExtendedComparisonDetail)=>d.phases.map((p,i)=>({id:"cue-"+i,text:p.phrase,startMs:1000+2000*i,endMs:3000+2000*i}));
describe("production-line evidence panel portability",()=>{
  it("preserves retained narration and graph, keeping v1 unchanged",()=>{
    expect(first.narration).toBe(old.narration);
    expect(first.props.nodes).toEqual(old.props.nodes);
    expect(first.props.edges).toEqual(old.props.edges);
    expect(other.narration).not.toBe(first.narration);
    expect(ComparisonDetailSchema.safeParse({...detail,kind:"comparison-v1"}).success).toBe(false);
  });
  it("rejects malformed rows, provenance, unsafe properties and highlights",()=>{
    const code=otherDetail.phases[0]!.panels[0]!;
    const records=otherDetail.phases[1]!.panels[0]!;
    const metrics=detail.phases[0]!.panels[0]!;
    if(code.type!=="code"||records.type!=="records"||metrics.type!=="metrics")throw Error("Expected fixture panels.");
    const withPanels=(panels:unknown[])=>({...otherDetail,phases:[{...otherDetail.phases[0]!,panels},...otherDetail.phases.slice(1)]});
    for(const panels of [
      [{...code,highlightLines:[5]}],[{...code,highlightLines:[1,1]}],[{...code,lines:[""]}],
      [{...code,execute:true}],[{...code,lines:["x".repeat(49)]}],
      [{...records,rows:[["Draft"]]}],[{...records,columns:["Same","Same"]}],
      [{...records,provenance:{kind:"creator-provided"}}],
      [{...metrics,items:[metrics.items[0],metrics.items[0]]}],
      [{...metrics,items:[{...metrics.items[0],value:42}]}],
      [code,records],
    ])expect(SceneSchema.safeParse({...other,conceptualDetail:withPanels(panels)}).success).toBe(false);
  });
  it("resolves exact measured windows and rejects invented or absent anchors",()=>{
    const captions=captionsFor(detail);
    expect(comparisonWindows(detail,captions,30,300)).toEqual([
      {startFrame:30,endFrame:90},{startFrame:90,endFrame:150},
      {startFrame:150,endFrame:210},{startFrame:210,endFrame:270}]);
    expect(()=>comparisonWindows(detail,captions.slice(1),30,300)).toThrow();
    expect(()=>comparisonWindows(detail,captions,30,269)).toThrow();
    expect(SceneSchema.safeParse({...first,conceptualDetail:{...detail,phases:[
      {...detail.phases[0]!,phrase:"invented phrase"},...detail.phases.slice(1)]}}).success).toBe(false);
  });
  it.each(formats)("renders both narratives and evidence types at $width",format=>{
    const render=(scene:typeof first,d:ExtendedComparisonDetail,theme:typeof dark,frame:number)=>renderToStaticMarkup(createElement(DiagramVisual,{
      scene,theme,format,frame,durationInFrames:300,seed:1,captions:captionsFor(d)}));
    const metrics=render(first,detail,dark,89);
    const outcomes=render(first,detail,dark,149);
    const code=render(other,otherDetail,light,89);
    const records=render(other,otherDetail,light,149);
    const supplied=render(other,otherDetail,light,209);
    expect(metrics).toContain('data-conceptual-composition="comparison-v2"');
    expect(metrics.match(/data-metric-label=/g)).toHaveLength(3);
    expect(metrics).toContain("Backlog age");
    expect(metrics).not.toContain("Business completion");
    expect(outcomes).toContain("Business completion");
    expect(outcomes.match(/data-architecture-artwork=/g)).toHaveLength(4);
    expect(code).toContain("revision &lt; minimum");
    expect(code).not.toContain("revision < minimum");
    expect(code).toContain("display only");
    expect(code.match(/data-evidence-highlight="true"/g)).toHaveLength(2);
    expect(records).toContain("Illustrative records");
    expect(records).toContain("Review requested");
    expect(supplied).toContain("not independently verified");
    expect(supplied).toContain("Example review register");
    expect(supplied).toContain("#F5F2EA");
    expect(supplied).toContain("#17663D");
    expect(supplied).not.toContain("Backlog age");
  });
});
