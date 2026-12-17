import { describe, expect, it, vi } from "vitest";
import { OllamaProvider } from "@framepilot/ai";
import {
  CreateNativeVideoRequestSchema, SceneSchema, VideoManifestSchema,
  effectiveScene, resolveCaptionAnchors, AUTHORED_DOCUMENTARY_VISUAL_POLICY,
  productionVisualIssue, JobInputSchema, StoryboardSchema,
  AUTHORED_NATIVE_VISUAL_POLICY, productionVisualBrief, storyboardVisualBrief,
  standardTechnicalArtworkRequired, CreateProjectRequestSchema,
} from "@framepilot/schemas";
import { shouldReconcileSceneCaptions } from "@framepilot/media";
import { compileAudioTimeline } from "@framepilot/timeline";
import { validateNarratedManifest, validateUnboundNarratedTimeline } from "@framepilot/video/contracts";
import { planMeasuredChoreography } from "./measured-choreography.ts";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v2.json" with { type: "json" };
import theme from "../../../examples/theme.json" with { type: "json" };

const board = CreateNativeVideoRequestSchema.parse(film).authoredStoryboard!;
const selectedTheme = {...theme, id: board.themeId};
function fixture(inputBoard = board, splitSentences = false, inputTheme = selectedTheme) {
  // Synthetic caption timings exercise the contract only. Actual retained WAV
  // and caption checkpoints must pass the separate local read-only preflight.
  return compileAudioTimeline(inputBoard, inputTheme, inputBoard.scenes.map(scene => {
    const words = scene.narration.trim().split(/\s+/);
    const sentences = splitSentences ? scene.narration.split(/(?<=[.!?])\s+/) :
      Array.from({length:Math.ceil(words.length/8)},(_,i)=>words.slice(i*8,(i+1)*8).join(" "));
    const cueDurationMs = 3500;
    const durationMs = sentences.length * cueDurationMs;
    return {
      sceneId: scene.id,
      asset: {
        schemaVersion: 1 as const, id: "audio-" + scene.id, kind: "audio" as const,
        mimeType: "audio/wav" as const, durationMs, sha256: "a".repeat(64), sizeBytes: 1000,
        createdAt: "2026-12-16T00:00:00Z", provenance: {source: "generated" as const},
      },
      captions: sentences.map((text, i) => ({
        id: "cue-" + i,
        text,
        startMs: i * cueDurationMs,
        endMs: (i + 1) * cueDurationMs,
      })),
      pauseAfterMs: 0,
    };
  }), {manifestId:"authored-manifest",projectId:"project",revisionId:"revision",componentVersion:"0.1.0",seed:42});
}
function noInference() {
  const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new Error("No inference permitted"));
  const ai = new OllamaProvider({baseUrl:"http://localhost:11434",model:"gemma4:12b",fetchImpl});
  return {ai,fetchImpl};
}

describe("complete authored phrase motion", () => {
  it("uses shared script reconciliation for all authored and queue scenes without changing ordinary diagrams", () => {
    expect(board.scenes.filter(scene => shouldReconcileSceneCaptions(scene))).toHaveLength(48);
    const ordinary = structuredClone(board.scenes[0]!);
    if (ordinary.type !== "diagram") throw Error("Expected diagram");
    delete ordinary.authoredMotion;
    delete ordinary.queueExample;
    expect(shouldReconcileSceneCaptions(ordinary)).toBe(false);
    expect(shouldReconcileSceneCaptions(ordinary, true)).toBe(true);
  });

  it("compiles all 48 authored scenes without a model call and preserves approved content", async () => {
    const input = fixture(), before = structuredClone(input);
    const {ai,fetchImpl} = noInference();
    const completed = vi.fn(async () => {});
    const next = await planMeasuredChoreography(ai,input,new AbortController().signal,undefined,{
      requireStandardArtwork:true,executionDirector:true,authoredOnly:true,onSceneCompleted:completed,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(completed).toHaveBeenCalledTimes(48);
    expect(input).toEqual(before);
    expect(next.scenes.map(entry => entry.scene)).toEqual(board.scenes);
    expect(next.assets).toEqual(input.assets);
    expect(next.durationInFrames).toBe(input.durationInFrames);
    expect(next.scenes.filter(entry => entry.choreography?.origin === "creator")).toHaveLength(47);
    expect(next.scenes.filter(entry => entry.executionBinding)).toHaveLength(1);
    expect(next.scenes[3]!.executionBinding?.plan.operations.find(op => op.id === "acknowledge")?.text).toBe("202 Accepted");
    expect(next.scenes.flatMap(entry => entry.choreography?.cues ?? [])).toHaveLength(128);
    for(const entry of next.scenes) {
      if(entry.choreography) {
        const rendered = effectiveScene(entry);
        expect(rendered.type).toBe("diagram");
        if(rendered.type === "diagram") {
          expect(rendered.authoredMotion).toBeUndefined();
          expect(rendered.objectAnimation).toBeDefined();
        }
      }
    }
    expect(validateNarratedManifest(next,"burned-in")).toEqual(next);
    const stale = structuredClone(next);
    const first = stale.scenes[0]!.choreography!;
    const cue = first.cues[0]!;
    if(cue.type !== "highlight") throw Error("Expected highlight");
    cue.nodeId = "payment";
    expect(VideoManifestSchema.safeParse(stale).success).toBe(false);
  }, 60000);

  it("rejects invalid anchors, nonexistent targets, conceptual traffic and conflicting explicit animation", () => {
    const scene = board.scenes[0]!;
    if(scene.type !== "diagram" || !scene.authoredMotion) throw Error("Missing authored motion");
    for(const anchors of [
      [{type:"highlight",nodeId:"browser",phrase:"invented phrase"}],
      [{type:"highlight",nodeId:"missing",phrase:"customer clicks Place Order"}],
      [{type:"packet",edge:"browser:order",phrase:"customer clicks Place Order"}],
      [...scene.authoredMotion.anchors].reverse(),
    ])
      expect(SceneSchema.safeParse({...scene,authoredMotion:{version:1,anchors}}).success).toBe(false);
    expect(() => resolveCaptionAnchors([{id:"cue-1",startMs:0,endMs:1000,text:"Other words"}],scene.authoredMotion!.anchors)).toThrow("absent");
  });

  it("fails closed on missing measured phrases and incomplete authored coverage", async () => {
    const input = fixture(), {ai,fetchImpl} = noInference();
    input.scenes[0]!.captions[0]!.text = "Changed recognition";
    await expect(planMeasuredChoreography(ai,input,new AbortController().signal,undefined,{
      requireStandardArtwork:true,executionDirector:true,authoredOnly:true,
    })).rejects.toThrow();
    const incomplete = fixture();
    const scene = incomplete.scenes[0]!.scene;
    if(scene.type !== "diagram") throw Error("Expected diagram");
    delete scene.authoredMotion;
    await expect(planMeasuredChoreography(ai,incomplete,new AbortController().signal,undefined,{
      authoredOnly:true,
    })).rejects.toThrow("Complete authored motion");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});


describe("mixed external documentary production policy", () => {
  const request = CreateNativeVideoRequestSchema.parse(film);
  const old = board.scenes.find(scene => scene.id === "authored-05")!;
  if (old.type !== "diagram" || !("objectVersion" in old.props))
    throw Error("Expected retained architecture fixture.");
  const diagram = SceneSchema.parse({
    ...old,
    narration: "The producer submits new work. The consumer handles pending work.",
    authoredMotion: {version:1, anchors:[{type:"highlight",nodeId:old.props.nodes[0]!.id,phrase:"producer submits new work"}]},
    conceptualDetail: {
      kind:"comparison-v2",intro:"Illustrative stages of work.",
      phases:[
        {phrase:"producer submits new work",summary:"Work enters the system.",note:"Illustrative stage.",
          panels:[{type:"metrics",title:"Arrival",tone:"accent",items:[{label:"Arrival rate",meaning:"Work entering the system.",tone:"accent"}]}]},
        {phrase:"consumer handles pending work",summary:"Work is handled.",note:"Illustrative stage.",
          panels:[{type:"statement",title:"Processing",tone:"success",body:"Processing requires capacity."}]},
      ],
    },
  });
  const chart = SceneSchema.parse({
    id:"mixed-chart",estimatedDurationSec:board.scenes[1]!.estimatedDurationSec,
    narration:"This illustrative series shows how pending work may increase.",
    type:"line-chart",props:{title:"Example backlog",xLabel:"Illustrative interval",yLabel:"Illustrative items",
      values:[1,3,5],labels:["A","B","C"],provenance:"illustrative",animation:"draw-line"},
  });
  const text = SceneSchema.parse({
    id:"mixed-title",estimatedDurationSec:board.scenes[2]!.estimatedDurationSec,
    narration:"Capacity and demand must be considered together.",
    type:"typography",props:{headline:"Demand and capacity",animation:"fade-up"},
  });
  const brief = {...request.brief,documentaryVisualPolicy:AUTHORED_DOCUMENTARY_VISUAL_POLICY} as const;
  const mixedBoard = StoryboardSchema.parse({
    ...board,scenes:[diagram,chart,text,...board.scenes.filter(s=>s.id!==old.id).slice(2)],
  });
  // Retain exact duration budget for the full import, independently of
  // the compact media compilation fixture below.
  const fullBoard = StoryboardSchema.parse({...board,scenes:board.scenes.map((scene,i)=>
    i===0 ? {...chart,id:scene.id,estimatedDurationSec:scene.estimatedDurationSec} :
    i===1 ? {...text,id:scene.id,estimatedDurationSec:scene.estimatedDurationSec} :
    scene.id===old.id ? diagram : scene)});
  const candidate = {...request,brief,authoredStoryboard:fullBoard};

  it("allows explicit existing compositions only in the new imported policy", () => {
    expect(CreateNativeVideoRequestSchema.safeParse(candidate).success).toBe(true);
    expect(CreateNativeVideoRequestSchema.safeParse({...candidate,brief:request.brief}).success).toBe(false);
    expect(CreateNativeVideoRequestSchema.safeParse({...candidate,authoredStoryboard:undefined}).success).toBe(false);
    expect(CreateNativeVideoRequestSchema.safeParse({...candidate,automaticPrivateExport:true}).success).toBe(false);
    expect(JobInputSchema.safeParse({schemaVersion:1,projectId:"project",revisionId:"revision",
      kind:"generate-storyboard",brief,generationSelection:{provider:"ollama"}}).success).toBe(false);
    expect(productionVisualIssue(brief,mixedBoard.scenes.map(scene=>({scene})))).toBeUndefined();
  });

  it("rejects unlabeled evidence, unsupported families and incomplete authored coverage", () => {
    if(chart.type!=="line-chart" || diagram.type!=="diagram")throw Error("Fixture types.");
    expect(productionVisualIssue(brief,[{scene:{...chart,props:{...chart.props,provenance:undefined}}}])).toContain("provenance");
    expect(productionVisualIssue(brief,[{scene:{...chart,props:{...chart.props,labels:undefined}}}])).toContain("provenance");
    expect(productionVisualIssue(brief,[{scene:{...diagram,authoredMotion:undefined}}])).toContain("Explicit authored");
    const unsupported=SceneSchema.parse({...text,type:"quote",props:{mode:"quotation",text:"Example",attribution:"Example",source:"Example",animation:"reveal"}});
    expect(productionVisualIssue(brief,[{scene:unsupported}])).toContain("takeaway");
  });

  it("compiles mixed native scenes without inference and enforces strict final measured bindings", async () => {
    const compact=StoryboardSchema.parse({...board,scenes:[diagram,chart,text]});
    const unbound=fixture(compact,true);
    expect(validateUnboundNarratedTimeline(unbound,"burned-in")).toEqual(unbound);
    expect(()=>validateNarratedManifest(unbound,"burned-in")).toThrow("measured creator motion");
    expect(productionVisualIssue(brief,unbound.scenes,true)).toBeDefined();
    const {ai,fetchImpl}=noInference();
    const resolved=await planMeasuredChoreography(ai,unbound,new AbortController().signal,undefined,{
      authoredOnly:true,authoredMixedCompositions:true,executionDirector:true,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(resolved.scenes.map(e=>e.scene)).toEqual(compact.scenes);
    expect(resolved.scenes[0]!.choreography?.origin).toBe("creator");
    expect(resolved.scenes[0]!.architectureArtwork?.version).toBe(2);
    expect(resolved.scenes.slice(1).every(e=>!e.choreography && !e.architectureArtwork)).toBe(true);
    expect(resolved.assets).toEqual(unbound.assets);
    expect(resolved.durationInFrames).toBe(unbound.durationInFrames);
    expect(productionVisualIssue(brief,resolved.scenes,true)).toBeUndefined();
    expect(validateNarratedManifest(resolved,"burned-in")).toEqual(resolved);
    await expect(planMeasuredChoreography(ai,unbound,new AbortController().signal,undefined,{
      authoredMixedCompositions:true,
    })).rejects.toThrow("no-inference");
  });
});

describe("shared authored native video policy", () => {
  const request = CreateNativeVideoRequestSchema.parse(film);
  const titleScene = SceneSchema.parse({
    id: "opening", type: "typography", estimatedDurationSec: 30,
    narration: "A habit becomes easier when the next action is obvious.",
    props: {headline: "Make the next action obvious", animation: "fade-up"},
  });
  const chartScene = SceneSchema.parse({
    id: "evidence", type: "line-chart", estimatedDurationSec: 30,
    narration: "This illustrative series represents practice over three sessions.",
    props: {title: "Illustrative practice", xLabel: "Session", yLabel: "Example repetitions",
      values: [2,3,4], labels: ["A","B","C"], provenance: "illustrative", animation: "draw-line"},
  });
  function candidate(seconds: number, portrait: boolean, channelId?: string) {
    const format = portrait ? {width:1080 as const,height:1920 as const,fps:30 as const} : board.format;
    const themeId = portrait ? "habit-theme" : "science-theme";
    const count = Math.ceil(seconds / 60);
    const scenes = Array.from({length: count}, (_, i) => ({
      ...(i % 2 ? chartScene : titleScene), id: "scene-" + i,
      estimatedDurationSec: Math.min(60, seconds - i * 60),
    }));
    const brief = {...request.brief, topic: portrait ? "Building habits" : "Network architecture",
      audience: "Curious adults", format, themeId, targetDurationSec: seconds,
      documentaryVisualPolicy: AUTHORED_NATIVE_VISUAL_POLICY};
    const authoredStoryboard = {...board, themeId, format, scenes};
    return {title:"Shared authored fixture", brief, authoredStoryboard,
      reference:{...request.reference,presetId:themeId}, ...(channelId ? {channelId} : {})};
  }

  it.each([5,60,120,121,600,899,900,1200])("admits a complete native draft at %i seconds only under the explicit policy", seconds => {
    const input = candidate(seconds, seconds <= 120, seconds <= 120 ? "habits" : undefined);
    const parsed = CreateNativeVideoRequestSchema.parse(input);
    expect(productionVisualBrief(parsed.brief)).toEqual(parsed.brief);
    expect(storyboardVisualBrief(parsed.brief,"Network architecture")).toEqual(parsed.brief);
    expect(standardTechnicalArtworkRequired(parsed.brief)).toBe(false);
    expect(CreateNativeVideoRequestSchema.safeParse({...input, authoredStoryboard:undefined}).success).toBe(false);
    expect(CreateNativeVideoRequestSchema.safeParse({...input, automaticPrivateExport:true}).success).toBe(false);
    expect(JobInputSchema.safeParse({schemaVersion:1,projectId:"project",revisionId:"revision",
      kind:"generate-storyboard",brief:parsed.brief,generationSelection:{provider:"ollama"}}).success).toBe(false);
  });

  it("rejects stale theme and format, bad budgets and unsupported policy or theme combinations", () => {
    const input = candidate(600, false);
    for (const invalid of [
      candidate(1201,false), candidate(4,true),
      {...input, reference:{...input.reference,presetId:"other"}},
      {...input, authoredStoryboard:{...input.authoredStoryboard,format:{width:1080,height:1920,fps:30}}},
      {...input, authoredStoryboard:{...input.authoredStoryboard,scenes:input.authoredStoryboard.scenes.slice(1)}},
      {...input, brief:{...input.brief,language:"de"}},
      {...input, brief:{...input.brief,visualSources:["typography"]}},
      {...input, brief:{...input.brief,documentaryVisualPolicy:AUTHORED_DOCUMENTARY_VISUAL_POLICY}},
      {...input, brief:{...input.brief,documentaryVisualPolicy:undefined}},
    ]) expect(CreateNativeVideoRequestSchema.safeParse(invalid).success).toBe(false);
    expect(CreateProjectRequestSchema.safeParse({
      title:input.title,brief:{...input.brief,documentaryVisualPolicy:undefined},
      theme:{...theme,id:input.brief.themeId},
    }).success).toBe(false);
  });

  it.each([true,false])("compiles distinct ordinary-theme compositions with no inference (portrait=%s)", async portrait => {
    const input = candidate(120,portrait,portrait ? "habits" : undefined);
    const parsed = CreateNativeVideoRequestSchema.parse(input);
    const inputTheme = {...theme,id:parsed.brief.themeId,accent:portrait ? "#785634" : "#345678"};
    const unbound = fixture(parsed.authoredStoryboard!,false,inputTheme);
    const {ai,fetchImpl}=noInference();
    const resolved=await planMeasuredChoreography(ai,unbound,new AbortController().signal,undefined,{
      authoredOnly:true,authoredMixedCompositions:true,executionDirector:true,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(resolved).toEqual(unbound);
    expect(productionVisualIssue(parsed.brief,resolved.scenes,true)).toBeUndefined();
    expect(validateNarratedManifest(resolved,"burned-in")).toEqual(resolved);
  });

  it("rebinds an authored structured mechanism in the shared mixed policy without model inference", async () => {
    const example = board.scenes.find(scene => scene.type === "diagram" && !!scene.queueExample)!;
    const input = candidate(60,false);
    const parsed = CreateNativeVideoRequestSchema.parse({...input,authoredStoryboard:{...input.authoredStoryboard,
      scenes:[{...example,estimatedDurationSec:30},{...titleScene,estimatedDurationSec:30}]}});
    const inputTheme = {...theme,id:parsed.brief.themeId};
    const unbound = fixture(parsed.authoredStoryboard!,false,inputTheme);
    const {ai,fetchImpl}=noInference();
    const resolved=await planMeasuredChoreography(ai,unbound,new AbortController().signal,example.id,{
      authoredOnly:true,authoredMixedCompositions:true,executionDirector:true,executionRequired:true,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(resolved.scenes[0]!.executionBinding).toBeDefined();
    expect(productionVisualIssue(parsed.brief,resolved.scenes,true)).toBeUndefined();
    expect(validateNarratedManifest(resolved,"burned-in")).toEqual(resolved);
  });
});
