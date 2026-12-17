import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SceneSchema, ThemeSchema, architectureArtworkForDiagram,
  retryTimingWindows, conceptualDetailCandidates,
  type RetryTimingDetail, type VideoFormat,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { retryTimingPhase, retryIllustrativePositions } from "./RetryTimingVisual.tsx";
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
const detail: RetryTimingDetail = {
  kind: "retry-timing-v1",
  brokerId: "queue",
  workerId: "worker",
  dependencyId: "payment",
  anchor: "Backoff spaces out attempts",
  capAnchor: "sets a maximum delay",
  jitterAnchor: "Jitter reduces the chance that many workers retry together",
  schedulerAnchor: "broker may offer delayed delivery",
};
const old = SceneSchema.parse(film.authoredStoryboard.scenes.find(s => s.id === "authored-27"));
if (old.type !== "diagram" || !("objectVersion" in old.props))
  throw Error("Expected retained diagram.");
const scene = SceneSchema.parse({
  ...old,
  conceptualDetail: detail,
  props: { ...old.props, artworkPresentation: architectureArtworkForDiagram(old.props, 2) },
});
if (scene.type !== "diagram") throw Error("Expected diagram.");
const theme = ThemeSchema.parse(themeInput);
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];
// Synthetic caption timing for regression only; actual WAV/caption preflight separate.
const captions = [
  {id:"a",startMs:0,endMs:2000,text:"Backoff spaces out attempts so a struggling dependency has room to recover."},
  {id:"b",startMs:2000,endMs:5000,text:"A typical policy increases the delay after repeated failures, sets a maximum delay and adds random jitter."},
  {id:"c",startMs:5000,endMs:7000,text:"Jitter reduces the chance that many workers retry together."},
  {id:"d",startMs:7000,endMs:10000,text:"The broker may offer delayed delivery, or the application may need a separate retry scheduler."},
];
const timing = retryTimingWindows(detail,captions,30,300);
describe("explicit retry timing comparison",()=>{
  it("preserves actual narration and topology and is not automatically selected",()=>{
    expect(scene.narration).toBe(old.narration);
    expect(scene.props.nodes).toEqual(old.props.nodes);
    expect(scene.props.edges).toEqual(old.props.edges);
    expect(old.conceptualDetail).toBeUndefined();
    expect(conceptualDetailCandidates(old.narration)).toEqual([]);
  });
  it("rejects incorrect roles, missing routes and invalid or reordered phrases",()=>{
    for(const bad of [
      {...scene,conceptualDetail:{...detail,brokerId:"payment"}},
      {...scene,conceptualDetail:{...detail,capAnchor:"fabricated limit"}},
      {...scene,conceptualDetail:{...detail,jitterAnchor:detail.anchor}},
      {...scene,props:{...scene.props,edges:[{from:"queue",to:"worker"},{from:"worker",to:"payment"}]}},
      {...scene,visualIntent:undefined},
    ]) expect(SceneSchema.safeParse(bad).success).toBe(false);
  });
  it("resolves exact measured boundaries and rejects missing or out-of-range captions",()=>{
    expect(timing).toEqual({
      backoff:{startFrame:0,endFrame:60},cap:{startFrame:60,endFrame:150},
      jitter:{startFrame:150,endFrame:210},scheduler:{startFrame:210,endFrame:300},
    });
    expect(retryTimingPhase(timing,59)).toBe("backoff");
    expect(retryTimingPhase(timing,60)).toBe("cap");
    expect(retryTimingPhase(timing,150)).toBe("jitter");
    expect(retryTimingPhase(timing,210)).toBe("scheduler");
    expect(()=>retryTimingWindows(detail,captions.slice(0,3),30,300)).toThrow();
    expect(()=>retryTimingWindows(detail,captions,30,299)).toThrow();
  });
  it("uses genuinely increasing gaps, then equal capped gaps, without changing attempt count",()=>{
    const gaps=(values: number[])=>values.slice(1).map((value,i)=>Math.round((value-values[i]!)*100));
    const fixed=retryIllustrativePositions("fixed");
    const increasing=retryIllustrativePositions("increasing");
    const capped=retryIllustrativePositions("capped");
    expect(gaps(fixed)).toEqual([17,17,17,17]);
    expect(gaps(increasing)).toEqual([6,12,24,48]);
    expect(gaps(capped)).toEqual([6,12,18,18]);
    expect([fixed,increasing,capped].every(row=>row.length===5&&row.every(p=>p>=0&&p<=1))).toBe(true);
  });
  it.each(formats)("renders the four treatments via canonical DiagramVisual at $width",format=>{
    const render=(frame:number)=>renderToStaticMarkup(createElement(DiagramVisual,{
      scene,theme,format,frame,durationInFrames:300,seed:1,captions,
    }));
    const first=render(59),cap=render(149),jitter=render(209),scheduler=render(299);
    expect(first).toContain('data-retry-phase="backoff"');
    expect(first).toContain("Increasing delay");
    expect(cap).toContain("Bounded backoff");
    expect(jitter).toContain('data-retry-phase="jitter"');
    expect(jitter.match(/data-timeline-row=/g)).toHaveLength(6);
    expect(jitter).toContain("Staggered retries with jitter");
    expect(scheduler).toContain("Broker delayed delivery");
    expect(scheduler).toContain("Application retry scheduler");
    expect(scheduler.match(/data-retry-route=/g)).toHaveLength(3);
    expect(scheduler.match(/data-architecture-artwork=/g)).toHaveLength(3);
    expect(jitter).toContain("no measured delays or retry limits");
  });
});
