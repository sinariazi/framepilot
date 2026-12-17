// Operator-only read-only qualification against existing actual media. Does
// not submit jobs, invoke a provider, publish a manifest or write the database.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { OllamaProvider } from "@framepilot/ai";
import { LocalAssetStore, reconcileCaptionRecord, shouldReconcileSceneCaptions, KOKORO_ID } from "@framepilot/media";
import { CreateNativeVideoRequestSchema, StoryboardSchema, ThemeSchema, resolveCaptionAnchors, queueBufferingWindows } from "@framepilot/schemas";
import { compileAudioTimeline, type VerifiedSceneAudio } from "@framepilot/timeline";
import { COMPONENT_VERSION, validateNarratedManifest } from "@framepilot/video/contracts";
import { checkedSpeech, checkedCaption } from "./artifact-cache.ts";
import { planMeasuredChoreography } from "./measured-choreography.ts";

async function main() {
  const [revisionId, packagePath, reviewMode, ...extra] = process.argv.slice(2);
  assert.ok(!extra.length && (reviewMode === undefined || reviewMode === "--queue-buffering-review"), "Unexpected review mode.");
  assert.ok(revisionId && /^[a-f0-9-]{36}$/.test(revisionId) && packagePath, "Expected source revision UUID and package path.");
  const film = CreateNativeVideoRequestSchema.parse(JSON.parse(readFileSync(packagePath,"utf8")));
  const board = film.authoredStoryboard!;
  assert.ok(board, "Missing authored storyboard.");
  const query = `
    SELECT jsonb_build_object(
      'status',r.status,'projectId',r.project_id,'brief',r.brief,'storyboard',r.storyboard,
      'theme',w.theme,'manifestId',w.manifest_id,'jobStatus',j.status,
      'checkpoints',(SELECT jsonb_agg(jsonb_build_object('id',m.scene_id,'speech',m.speech,'captions',m.captions))
         FROM workflow_scene_media m WHERE m.revision_id=r.id)
    ) FROM revisions r JOIN workflow_runs w ON w.revision_id=r.id
      JOIN jobs j ON j.id=w.media_job_id WHERE r.id='${revisionId}';
  `;
  const state = JSON.parse(execFileSync("docker",["exec","framepilot-db-1","psql","-X","-U","framepilot","-d","framepilot","-At","-v","ON_ERROR_STOP=1","-c",query],{encoding:"utf8",maxBuffer:16*1024*1024}));
  assert.equal(state.status,"approved");
  assert.ok(["cancelled","failed"].includes(state.jobStatus));
  assert.equal(state.manifestId,null);
  const old = StoryboardSchema.parse(state.storyboard);
  const unchanged = structuredClone(board);
  const buffering = unchanged.scenes.filter(s => s.type === "diagram" && s.conceptualDetail?.kind === "queue-buffering-v1");
  if (reviewMode === "--queue-buffering-review") {
    assert.equal(buffering.length, 1, "Expected one explicit queue buffering review.");
    const selected = buffering[0]!;
    if (selected.type !== "diagram") throw Error("Expected diagram.");
    delete selected.conceptualDetail;
  } else assert.equal(buffering.length, 0, "Explicit buffering review mode required.");
  for (const scene of unchanged.scenes) if(scene.type === "diagram") delete scene.authoredMotion;
  assert.deepEqual(unchanged,old,"Candidate must preserve the approved narration and topology.");
  const theme = ThemeSchema.parse(state.theme);
  assert.equal(theme.id,board.themeId);
  assert.equal(state.checkpoints.length,board.scenes.length);
  const store = await LocalAssetStore.create(resolve("../../data"));
  const sources: VerifiedSceneAudio[] = [];
  const failures = [];
  let reconciledScenes = 0, correctedCues = 0;
  for (const [index,scene] of board.scenes.entries()) {
    const row = state.checkpoints.find((item: {id:string}) => item.id === scene.id);
    assert.ok(row, "Missing checkpoint: " + scene.id);
    const source = await checkedSpeech(row.speech,scene,state.brief.language,KOKORO_ID,"af_sarah",1,store);
    assert.ok(source,"Speech checkpoint invalid: " + scene.id);
    const raw = checkedCaption(row.captions,source,"whisper-cpp-base.en");
    assert.ok(raw,"Caption checkpoint invalid: " + scene.id);
    // Use the same bounded reconciliation policy as the production worker.
    let cues = raw.cues;
    let phase = "caption-reconciliation";
    try {
      if (shouldReconcileSceneCaptions(scene)) {
        const reconciled = reconcileCaptionRecord(raw,source);
        cues = reconciled.corrected.cues;
        reconciledScenes++;
        correctedCues += reconciled.changes.length;
      }
      phase = "caption-anchor-resolution";
      if (scene.type === "diagram" && scene.authoredMotion)
        resolveCaptionAnchors(cues,scene.authoredMotion.anchors);
    } catch(error) {
      failures.push({sceneId:scene.id,phase,reason:error instanceof Error?error.message:String(error),
        rawTranscript:raw.cues.map(c=>c.text).join(" "),transcript:cues.map(c=>c.text).join(" "),
        anchors:scene.type === "diagram" ? scene.authoredMotion?.anchors : undefined});
    }
    sources.push({sceneId:scene.id,asset:source.asset,captions:cues,pauseAfterMs:index===board.scenes.length-1?0:250});
  }
  if(failures.length) {
    console.log(JSON.stringify({verifiedCheckpoints:sources.length,reconciledScenes,correctedCues,unresolvedAnchors:failures},null,2));
    throw Error("Measured phrase anchors unresolved; no deployment or draft changes.");
  }
  const input = compileAudioTimeline(board,theme,sources,{manifestId:"authored-motion-preflight",projectId:state.projectId,revisionId,componentVersion:COMPONENT_VERSION,seed:42});
  let modelRequests=0;
  const provider = new OllamaProvider({baseUrl:"http://localhost:11434",model:"gemma4:12b",fetchImpl:async()=>{modelRequests++;throw Error("Inference forbidden during authored preflight");}});
  const started=performance.now();
  const next=await planMeasuredChoreography(provider,input,new AbortController().signal,undefined,{
    requireStandardArtwork:true,executionDirector:true,authoredOnly:true,
  });
  assert.equal(modelRequests,0);
  assert.equal(next.scenes.filter(s=>s.choreography||s.executionBinding).length,board.scenes.length);
  validateNarratedManifest(next,"burned-in");
  const bufferingReview = next.scenes.flatMap(entry => entry.scene.type === "diagram" && entry.scene.conceptualDetail?.kind === "queue-buffering-v1" ? [{sceneId:entry.scene.id, windows:queueBufferingWindows(entry.scene.conceptualDetail,entry.captions,next.format.fps,entry.durationInFrames), audioAssetId:entry.audioAssetId, durationInFrames:entry.durationInFrames}] : []);
  console.log(JSON.stringify({sourceRevisionId:revisionId,verifiedCheckpoints:sources.length,reconciledScenes,correctedCues,authoredMotionScenes:next.scenes.filter(s=>s.choreography?.origin==="creator").length,structuredExecutionScenes:next.scenes.filter(s=>s.executionBinding).length,measuredSeconds:next.durationInFrames/next.format.fps,compilationMs:Math.round(performance.now()-started),modelRequests,bufferingReview,productionChanges:false},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
