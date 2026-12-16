import { describe, expect, it, vi } from "vitest";
import { OllamaProvider } from "@framepilot/ai";
import {
  CreateNativeVideoRequestSchema, SceneSchema, VideoManifestSchema,
  effectiveScene, resolveCaptionAnchors,
} from "@framepilot/schemas";
import { shouldReconcileSceneCaptions } from "@framepilot/media";
import { compileAudioTimeline } from "@framepilot/timeline";
import { validateNarratedManifest } from "@framepilot/video/contracts";
import { planMeasuredChoreography } from "./measured-choreography.ts";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v2.json" with { type: "json" };
import theme from "../../../examples/theme.json" with { type: "json" };

const board = CreateNativeVideoRequestSchema.parse(film).authoredStoryboard!;
const selectedTheme = {...theme, id: board.themeId};
function fixture() {
  // Synthetic caption timings exercise the contract only. Actual retained WAV
  // and caption checkpoints must pass the separate local read-only preflight.
  return compileAudioTimeline(board, selectedTheme, board.scenes.map(scene => {
    const words = scene.narration.trim().split(/\s+/);
    const sentences = Array.from({length:Math.ceil(words.length/8)},(_,i)=>words.slice(i*8,(i+1)*8).join(" "));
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
