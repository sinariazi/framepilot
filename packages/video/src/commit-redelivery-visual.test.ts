import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SceneSchema, ThemeSchema, architectureArtworkForDiagram,
  commitRedeliveryWindows, conceptualDetailCandidates,
  type CommitRedeliveryDetail, type VideoFormat,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { commitRedeliveryStage } from "./CommitRedeliveryVisual.tsx";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v2.json";
import themeInput from "../../../examples/theme.json";

vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: ({ src, alt, style }: ComponentProps<typeof actual.Img>) =>
      createElement("img", { src, alt, style }),
  };
});
const detail: CommitRedeliveryDetail = {
  kind:"commit-redelivery-v1",brokerId:"queue",workerId:"worker",databaseId:"db",
  anchor:"database transaction succeeds",
  crashAnchor:"worker crashes before acknowledging",
  redeliveryAnchor:"broker may redeliver the message",
  duplicateAnchor:"worker must tolerate duplicates",
};
const old=SceneSchema.parse(film.authoredStoryboard.scenes.find(s=>s.id==="authored-17"));
if(old.type!=="diagram"||!("objectVersion" in old.props)) throw Error("Expected retained diagram.");
const scene=SceneSchema.parse({...old,conceptualDetail:detail,
  props:{...old.props,artworkPresentation:architectureArtworkForDiagram(old.props,2)}});
if(scene.type!=="diagram")throw Error("Expected diagram.");
const theme=ThemeSchema.parse(themeInput);
const formats:VideoFormat[]=[{width:1920,height:1080,fps:30},{width:1080,height:1920,fps:30}];
// Synthetic timings only; retained audio/caption qualification uses the real checkpoints.
const captions=[
  {id:"a",startMs:0,endMs:1000,text:"A late acknowledgement has the opposite failure window."},
  {id:"b",startMs:1000,endMs:5000,text:"Suppose the database transaction succeeds and the worker crashes before acknowledging."},
  {id:"c",startMs:5000,endMs:7000,text:"The broker may redeliver the message after recovery or a visibility timeout."},
  {id:"d",startMs:7000,endMs:9000,text:"That is why a durable business result does not guarantee that the message has disappeared from the queue."},
  {id:"e",startMs:9000,endMs:10000,text:"The worker must tolerate duplicates."},
];
const timing=commitRedeliveryWindows(detail,captions,30,300);
describe("explicit commit/redelivery state lanes",()=>{
  it("preserves retained narration and topology without automatic selection",()=>{
    expect(scene.narration).toBe(old.narration);
    expect(scene.props.nodes).toEqual(old.props.nodes);
    expect(scene.props.edges).toEqual(old.props.edges);
    expect(old.conceptualDetail).toBeUndefined();
    expect(conceptualDetailCandidates(old.narration)).toEqual([]);
  });
  it("rejects incorrect roles, missing routes and invalid or reordered phrases",()=>{
    for(const bad of [
      {...scene,conceptualDetail:{...detail,databaseId:"worker"}},
      {...scene,conceptualDetail:{...detail,crashAnchor:"fabricated crash"}},
      {...scene,conceptualDetail:{...detail,redeliveryAnchor:detail.anchor}},
      {...scene,props:{...scene.props,edges:[{from:"queue",to:"worker"},{from:"worker",to:"db"}]}},
      {...scene,visualIntent:undefined},
    ])expect(SceneSchema.safeParse(bad).success).toBe(false);
  });
  it("splits shared caption windows without reordering commit and crash",()=>{
    expect(timing).toEqual({
      commit:{startFrame:30,endFrame:90},crash:{startFrame:90,endFrame:150},
      redelivery:{startFrame:150,endFrame:210},duplicates:{startFrame:270,endFrame:300},
    });
    expect([29,30,89,90,150,269,270].map(frame=>commitRedeliveryStage(timing,frame))).toEqual([-1,0,0,1,2,2,3]);
    expect(()=>commitRedeliveryWindows(detail,captions.slice(0,4),30,300)).toThrow();
    expect(()=>commitRedeliveryWindows(detail,captions,30,299)).toThrow();
  });
  it.each(formats)("renders the reached state only through canonical DiagramVisual at $width",format=>{
    const render=(frame:number)=>renderToStaticMarkup(createElement(DiagramVisual,{
      scene,theme,format,frame,durationInFrames:300,seed:1,captions,
    }));
    const before=render(29),commit=render(89),crash=render(149),retry=render(209),end=render(299);
    expect(before).not.toContain("Result committed");
    expect(commit).toContain("Result committed");
    expect(commit).not.toContain("Crashed before ACK");
    expect(crash).toContain("Crashed before ACK");
    expect(crash).toContain("Result still committed");
    expect(crash).not.toContain("May redeliver");
    expect(retry).toContain("May redeliver");
    expect(retry).toContain("Redelivery is possible, not guaranteed.");
    expect(end).toContain("Tolerate duplicates");
    expect(end).toContain("Avoid repeated effects");
    expect(end.match(/data-architecture-artwork=/g)).toHaveLength(3);
    expect(end.match(/data-sequence-row=/g)).toHaveLength(3);
  });
});
