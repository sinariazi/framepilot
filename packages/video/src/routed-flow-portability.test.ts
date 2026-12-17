import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SceneSchema, ThemeSchema, RoutedFlowDetailSchema, ObjectDiagramPropsSchema, architectureArtworkForDiagram,
  flowWindows, routedFlowLayoutInput, type RoutedFlowDetail, type VideoFormat,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { flowFrame } from "./AuthoredFlowVisual.tsx";
import { routedFlowViewBox } from "./AuthoredRoutedFlowVisual.tsx";
import { layoutObjectDiagram, diagramRectContains, segmentCrossesDiagramRect } from "./object-diagram-layout.ts";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v2.json";
import design from "../../../content/systems-of-tomorrow/message-queues-visuals.json";
import themeInput from "../../../examples/theme.json";

vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return { ...actual, Img: ({ src, alt, style }: ComponentProps<typeof actual.Img>) =>
    createElement("img", { src, alt, style }) };
});

const detail=RoutedFlowDetailSchema.parse(design.scenes.find(s=>s.sceneId==="authored-38")?.conceptualDetail);
const old=SceneSchema.parse(film.authoredStoryboard.scenes.find(s=>s.id==="authored-38"));
if(old.type!=="diagram"||!("objectVersion" in old.props))throw Error("Expected retained diagram.");
const first=SceneSchema.parse({...old,conceptualDetail:detail,
  props:{...old.props,artworkPresentation:architectureArtworkForDiagram(old.props,2)}});
if(first.type!=="diagram")throw Error("Expected diagram.");
const firstObjectProps=ObjectDiagramPropsSchema.parse(first.props);

const otherDetail:RoutedFlowDetail={
  kind:"flow-v2",intro:"Two existing drafts in an illustrative document handoff.",
  actors:[
    {nodeId:"editor",role:"Editing",tone:"accent"},
    {nodeId:"store",role:"Document archive",tone:"success"},
    {nodeId:"db",role:"Review storage",tone:"group"},
  ],
  groups:[{id:"stores",label:"Storage destinations",nodeIds:["store","db"]}],
  tokens:[{id:"draft1",label:"D1",nodeId:"editor"},{id:"draft2",label:"D2",nodeId:"editor"}],
  phases:[
    {type:"parallel",phrase:"The editor sends two drafts",summary:"Send two distinct drafts.",note:"Each example draft has a separate destination.",
      transfers:[{from:"editor",to:"store",tokenIds:["draft1"]},{from:"editor",to:"db",tokenIds:["draft2"]}]},
    {type:"transfer",phrase:"The editor retrieves one draft",summary:"Retrieve one draft.",note:"The other draft remains at its destination.",
      from:"store",to:"editor",tokenIds:["draft1"]},
  ],
};
const otherProps={...old.props,title:"Document handoff",
  nodes:[
    {id:"editor",label:"Editing Service",kind:"server" as const},
    {id:"store",label:"Document Store",kind:"database" as const},
    {id:"db",label:"Database",kind:"database" as const},
  ],
  edges:[{from:"editor",to:"store"},{from:"editor",to:"db"},{from:"store",to:"editor"}]};
const other=SceneSchema.parse({...old,id:"unrelated-routed-flow",
  narration:otherDetail.phases.map(p=>p.phrase+".").join(" "),
  conceptualDetail:otherDetail,authoredMotion:{version:1,anchors:[{type:"highlight",nodeId:"editor",phrase:otherDetail.phases[0]!.phrase}]},
  props:{...otherProps,artworkPresentation:architectureArtworkForDiagram(otherProps,2)}});
if(other.type!=="diagram")throw Error("Expected diagram.");
const otherObjectProps=ObjectDiagramPropsSchema.parse(other.props);

const dark=ThemeSchema.parse({...themeInput,background:"#101E30",foreground:"#E4EDF5",accent:"#6ED4DF"});
const light=ThemeSchema.parse(themeInput);
const formats:VideoFormat[]=[{width:1920,height:1080,fps:30},{width:1080,height:1920,fps:30}];
const captionsFor=(d:RoutedFlowDetail)=>d.phases.map((p,i)=>({id:"cue-"+i,text:p.phrase,startMs:1000+2000*i,endMs:3000+2000*i}));
const frames=300;
const windows=flowWindows(detail,captionsFor(detail),30,frames);

describe("production-line routed illustrative flow portability",()=>{
  it("preserves actual narration and the original flat graph and artwork",()=>{
    expect(first.narration).toBe(old.narration);
    expect(first.props.nodes).toEqual(old.props.nodes);
    expect(first.props.edges).toEqual(old.props.edges);
    expect(firstObjectProps.groups).toEqual([]);
    expect(firstObjectProps.artworkPresentation?.version).toBe(2);
    const projected=routedFlowLayoutInput(detail,firstObjectProps);
    expect(projected.groups).toHaveLength(1);
    expect(projected.artworkPresentation).toBeUndefined();
    expect(firstObjectProps.artworkPresentation?.version).toBe(2);
    expect(other.narration).not.toBe(first.narration);
  });
  it("rejects foreign groups, overlapping members, duplicate transfers and wrong sources",()=>{
    const p=detail.phases[1]!;
    if(p.type!=="parallel")throw Error("Expected parallel phase.");
    const replacePhase=(phase:unknown)=>({...detail,phases:[detail.phases[0],phase,...detail.phases.slice(2)]});
    for(const bad of [
      {...detail,groups:[{id:"foreign",label:"Foreign",nodeIds:["worker","missing"]}]},
      {...detail,groups:[...detail.groups,{id:"overlap",label:"Overlap",nodeIds:["worker","queue"]}]},
      {...detail,groups:[{id:"queue",label:"Collision",nodeIds:["worker","worker2"]}]},
      replacePhase({...p,transfers:[p.transfers[0],{...p.transfers[1],tokenIds:["a1"]}]}),
      replacePhase({...p,transfers:[p.transfers[0],{...p.transfers[1],from:"order"}]}),
      replacePhase({...p,transfers:[p.transfers[0],{...p.transfers[1],to:"worker"}]}),
      replacePhase({...p,phrase:"invented phrase"}),
    ])expect(SceneSchema.safeParse({...first,conceptualDetail:bad}).success).toBe(false);
  });
  it("conserves every identity and schedules simultaneous routes without guessing frame times",()=>{
    expect(windows).toEqual(Array.from({length:4},(_,i)=>({startFrame:30+60*i,endFrame:90+60*i})));
    expect(()=>flowWindows(detail,captionsFor(detail).slice(1),30,frames)).toThrow();
    expect(()=>flowWindows(detail,captionsFor(detail),30,269)).toThrow();
    for(let frame=0;frame<frames;frame++){
      const state=flowFrame(detail,windows,frame);
      expect([...state.locations.keys(),...state.movements.map(m=>m.id)].sort()).toEqual(detail.tokens.map(t=>t.id).sort());
    }
    const start=flowFrame(detail,windows,90);
    expect(start.movements.map(m=>[m.id,m.to,m.progress])).toEqual([["a1","worker",0],["b1","worker2",0]]);
    const next=flowFrame(detail,windows,120);
    expect(next.movements.map(m=>m.id)).toEqual(["a2","b2"]);
    const done=flowFrame(detail,windows,150);
    expect(done.movements).toEqual([]);
    expect([...done.locations.values()].sort()).toEqual(["worker","worker","worker2","worker2"]);
  });
  it.each(formats)("reuses safe graph routes and renders both narratives at $width",format=>{
    for(const [props,data] of [[firstObjectProps,detail],[otherObjectProps,otherDetail]] as const){
      const layout=layoutObjectDiagram(routedFlowLayoutInput(data,props),format,"animated");
      const bounds=routedFlowViewBox(layout);
      for(const item of [...layout.nodes,...layout.groups])
        expect(diagramRectContains(bounds,item.rect)).toBe(true);
      for(const edge of layout.edges) for(const p of edge.points) {
        expect(p.x).toBeGreaterThan(bounds.x);
        expect(p.x).toBeLessThan(bounds.x+bounds.width);
        expect(p.y).toBeGreaterThan(bounds.y);
        expect(p.y).toBeLessThan(bounds.y+bounds.height);
      }
      for(const group of layout.groups)
        for(const node of layout.nodes.filter(n=>n.groupId===group.id))
          expect(diagramRectContains(group.rect,node.rect)).toBe(true);
      for(const edge of layout.edges)
        for(const node of layout.nodes.filter(n=>n.id!==edge.from&&n.id!==edge.to))
          for(let i=1;i<edge.points.length;i++)
            expect(segmentCrossesDiagramRect(edge.points[i-1]!,edge.points[i]!,node.rect)).toBe(false);
    }
    const render=(scene:typeof first,d:RoutedFlowDetail,theme:typeof dark,frame:number)=>renderToStaticMarkup(createElement(DiagramVisual,{
      scene,theme,format,frame,durationInFrames:frames,seed:1,captions:captionsFor(d)}));
    const actual=render(first,detail,dark,105);
    const unrelated=render(other,otherDetail,light,45);
    expect(actual).toContain('data-conceptual-composition="flow-v2"');
    expect(actual).toContain('data-flow-viewport="fitted"');
    expect(actual).toContain("Illustrative consumer lanes");
    expect(actual.match(/data-flow-moving="true"/g)).toHaveLength(2);
    expect(actual.match(/data-flow-token=/g)).toHaveLength(4);
    expect(actual.match(/data-flow-route-active="true"/g)).toHaveLength(2);
    expect(actual.match(/data-architecture-artwork=/g)).toHaveLength(4);
    expect(unrelated).toContain("Storage destinations");
    expect(unrelated).toContain("Send two distinct drafts.");
    expect(unrelated).toContain("#F5F2EA");
    expect(unrelated).toContain("#63439B");
    expect(unrelated.match(/data-flow-moving="true"/g)).toHaveLength(2);
    expect(unrelated).not.toContain("consumer lanes");
  });
});
