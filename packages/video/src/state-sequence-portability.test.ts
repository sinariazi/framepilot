import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SceneSchema, ThemeSchema, StateSequenceDetailSchema, architectureArtworkForDiagram,
  stateSequenceWindows, conceptualDetailCandidates, type StateSequenceDetail, type VideoFormat,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { stateSequenceStage } from "./AuthoredStateSequenceVisual.tsx";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v2.json";
import design from "../../../content/systems-of-tomorrow/message-queues-visuals.json";
import themeInput from "../../../examples/theme.json";

vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: ({ src, alt, style }: ComponentProps<typeof actual.Img>) =>
      createElement("img", { src, alt, style }),
  };
});

const detail = StateSequenceDetailSchema.parse(design.scenes[0]!.conceptualDetail);
const old = SceneSchema.parse(film.authoredStoryboard.scenes.find(s => s.id === design.scenes[0]!.sceneId));
if (old.type !== "diagram" || !("objectVersion" in old.props)) throw Error("Expected retained diagram.");
const first = SceneSchema.parse({
  ...old, conceptualDetail: detail,
  props: { ...old.props, artworkPresentation: architectureArtworkForDiagram(old.props, 2) },
});
if (first.type !== "diagram") throw Error("Expected diagram.");

const otherDetail: StateSequenceDetail = {
  kind: "state-sequence-v1",
  intro: "An illustrative document review process.",
  steps: [
    { label: "Draft", phrase: "The editor creates a draft", summary: "A new draft exists.", note: "The document is not approved yet." },
    { label: "Review", phrase: "The reviewer requests a change", summary: "The reviewer requests a change.", note: "Keep the original draft available." },
    { label: "Accept", phrase: "The reviewer accepts the revision", summary: "The revised document is accepted.", note: "The example ends at acceptance." },
  ],
  rows: [
    { nodeId: "editor", cells: [{ text: "Draft created", tone: "accent" }, { text: "Revision needed", tone: "pending" }, { text: "Revised", tone: "neutral" }] },
    { nodeId: "repository", cells: [{ text: "Draft saved", tone: "neutral" }, { text: "Keep draft", tone: "group" }, { text: "Accepted revision", tone: "success" }] },
  ],
};
const otherProps = {
  ...old.props, title: "Document review example",
  nodes: [{ id: "editor", label: "Editing Service", kind: "server" as const },
    { id: "repository", label: "Document Store", kind: "database" as const }],
  edges: [{ from: "editor", to: "repository" }],
};
const other = SceneSchema.parse({
  ...old, id: "unrelated-review-example",
  narration: otherDetail.steps.map(s => s.phrase + ".").join(" "),
  conceptualDetail: otherDetail,
  authoredMotion: { version: 1, anchors: [{ type: "highlight", nodeId: "editor", phrase: otherDetail.steps[0]!.phrase }] },
  props: { ...otherProps, artworkPresentation: architectureArtworkForDiagram(otherProps, 2) },
});
if (other.type !== "diagram") throw Error("Expected second diagram.");
const dark = ThemeSchema.parse({ ...themeInput, background: "#101E30", foreground: "#E4EDF5", accent: "#6ED4DF" });
const light = ThemeSchema.parse(themeInput);
const formats: VideoFormat[] = [{width:1920,height:1080,fps:30},{width:1080,height:1920,fps:30}];
// Independent synthetic timing fixtures. They do not prove a new film has rendered.
const captionsFor = (data: StateSequenceDetail) => data.steps.map((s,i)=>({
  id:"cue-"+i,text:s.phrase,startMs:1000+i*2000,endMs:3000+i*2000,
}));
const frames = 300;
describe("production-line state sequence portability",()=>{
  it("uses channel content data and accepts a distinct narrative without changing renderer code",()=>{
    expect(first.narration).toBe(old.narration);
    expect(first.props.nodes).toEqual(old.props.nodes);
    expect(first.props.edges).toEqual(old.props.edges);
    expect(other.narration).not.toBe(first.narration);
    expect(other.props.nodes.map(n=>n.id)).toEqual(["editor","repository"]);
    expect(conceptualDetailCandidates(other.narration)).toEqual([]);
  });
  it("rejects foreign roles, duplicate rows/labels, missing cells and invalid or unordered anchors",()=>{
    for(const bad of [
      {...detail, rows:[{...detail.rows[0]!,nodeId:"foreign"},...detail.rows.slice(1)]},
      {...detail, rows:[detail.rows[0],detail.rows[0],detail.rows[2]]},
      {...detail, rows:detail.rows.map(r=>({...r,cells:r.cells.slice(1)}))},
      {...detail, steps:[...detail.steps.slice(1),detail.steps[0]]},
      {...detail, steps:detail.steps.map(s=>({...s,label:"Same"}))},
      {...detail, steps:detail.steps.map((s,i)=>i===0?{...s,phrase:"invented phrase"}:s)},
      {...detail, rows:detail.rows.map(r=>({...r,cells:r.cells.map(c=>({...c,tone:"arbitrary-color"}))}))},
      {...detail, script:"alert(1)"},
    ])expect(SceneSchema.safeParse({...first,conceptualDetail:bad}).success).toBe(false);
  });
  it("uses shared measured windows, rejects missing captions and does not reveal future steps",()=>{
    const captions=captionsFor(detail);
    const windows=stateSequenceWindows(detail,captions,30,frames);
    expect(windows).toEqual([{startFrame:30,endFrame:90},{startFrame:90,endFrame:150},
      {startFrame:150,endFrame:210},{startFrame:210,endFrame:270}]);
    expect([29,30,89,90,150,210].map(f=>stateSequenceStage(windows,f))).toEqual([-1,0,0,1,2,3]);
    expect(()=>stateSequenceWindows(detail,captions.slice(1),30,frames)).toThrow();
    expect(()=>stateSequenceWindows(detail,captions,30,269)).toThrow();
  });
  it.each(formats)("renders both narratives and distinct themes on canonical DiagramVisual at $width",format=>{
    const render=(scene:typeof first, data:StateSequenceDetail, theme:typeof dark, frame:number)=>
      renderToStaticMarkup(createElement(DiagramVisual,{scene,theme,format,frame,durationInFrames:frames,seed:1,captions:captionsFor(data)}));
    const early=render(first,detail,dark,89);
    const complete=render(first,detail,dark,269);
    const unrelated=render(other,otherDetail,light,209);
    expect(early).toContain("Result committed");
    expect(early).toContain('data-state-cell-wrapped="true"');
    expect(early).not.toContain("Crashed before ACK");
    expect(complete).toContain("Tolerate duplicates");
    expect(complete).toContain('data-conceptual-composition="state-sequence-v1"');
    expect(unrelated).toContain("Accepted revision");
    expect(unrelated).toContain("Document Store");
    expect(unrelated).not.toContain("ACK pending");
    expect(unrelated).toContain("#F5F2EA");
    expect(unrelated).toContain("#17663D");
    // Success is visible at commit. Landscape retains historical columns;
    // portrait intentionally presents only the current stage for legibility.
    expect(early).toContain("#6FD19A");
    expect(early).toContain('data-sequence-cell="db:0"');
    expect(complete).toContain('data-sequence-cell="db:3"');
    if (format.height > format.width) {
      expect(complete).not.toContain('data-sequence-cell="db:0"');
      expect(complete).not.toContain("Result committed");
      expect(complete).not.toContain("#6FD19A");
    } else {
      expect(complete).toContain('data-sequence-cell="db:0"');
      expect(complete).toContain("Result committed");
      expect(complete).toContain("#6FD19A");
    }
    expect(complete.match(/data-sequence-row=/g)).toHaveLength(3);
    expect(unrelated.match(/data-sequence-row=/g)).toHaveLength(2);
  });
});
