// Operator-only read-only qualification against existing actual media. Does
// not submit jobs, invoke a provider, publish a manifest or write the database.
// Optional explicit review staging writes only private tmp evidence.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, statfsSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { OllamaProvider } from "@framepilot/ai";
import { LocalAssetStore, reconcileCaptionRecord, shouldReconcileSceneCaptions, KOKORO_ID } from "@framepilot/media";
import { authoredNarrationSettings, DOCUMENTARY_PACING_PROFILE_ID, authoredPacingVersion, CreateNativeVideoRequestSchema, StoryboardSchema, ThemeSchema, VideoManifestSchema, resolveCaptionAnchors, queueBufferingWindows, retryTimingWindows, commitRedeliveryWindows, stateSequenceWindows, comparisonWindows, flowWindows } from "@framepilot/schemas";
import { compileAudioTimeline, type VerifiedSceneAudio } from "@framepilot/timeline";
import { COMPONENT_VERSION, validateNarratedManifest, narrationFileName } from "@framepilot/video/contracts";
import { checkedSpeech, checkedCaption } from "./artifact-cache.ts";
import { planMeasuredChoreography } from "./measured-choreography.ts";
import { stageStandardArchitecture } from "../../cli/src/stage-standard-architecture.ts";

async function main() {
  const [revisionId, packagePath, reviewMode, stageMode, ...extra] = process.argv.slice(2);
  assert.ok(!extra.length && (reviewMode === undefined || reviewMode === "--queue-buffering-review" || reviewMode === "--retry-timing-review" || reviewMode === "--commit-redelivery-review" || reviewMode === "--state-sequence-review" || reviewMode === "--production-line-review"), "Unexpected review mode.");
  assert.ok(stageMode === undefined || (reviewMode !== undefined && stageMode === "--stage-visual-review"), "Explicit visual review staging required.");
  assert.ok(revisionId && /^[a-f0-9-]{36}$/.test(revisionId) && packagePath, "Expected source revision UUID and package path.");
  const film = CreateNativeVideoRequestSchema.parse(JSON.parse(readFileSync(packagePath,"utf8")));
  const board = film.authoredStoryboard!;
  assert.ok(board, "Missing authored storyboard.");
  const query = `
    SELECT jsonb_build_object(
      'status',r.status,'promptVersion',r.prompt_version,'jobInput',j.input,'projectId',r.project_id,'brief',r.brief,'storyboard',r.storyboard,
      'theme',w.theme,'manifestId',w.manifest_id,'jobStatus',j.status,
      'checkpoints',(SELECT jsonb_agg(jsonb_build_object('id',m.scene_id,'speech',m.speech,'captions',m.captions))
         FROM workflow_scene_media m WHERE m.revision_id=r.id)
    ) FROM revisions r JOIN workflow_runs w ON w.revision_id=r.id
      JOIN jobs j ON j.id=w.media_job_id WHERE r.id='${revisionId}';
  `;
  const state = JSON.parse(execFileSync("docker",["exec","framepilot-db-1","psql","-X","-U","framepilot","-d","framepilot","-At","-v","ON_ERROR_STOP=1","-c",query],{encoding:"utf8",maxBuffer:16*1024*1024}));
  assert.equal(state.status,"approved");
  const profile = film.authoredPacingProfileId ?? DOCUMENTARY_PACING_PROFILE_ID;
  const settings = authoredNarrationSettings(profile);
  assert.equal(state.promptVersion, authoredPacingVersion(profile));
  assert.deepEqual(state.jobInput.narrationSettings ?? {voiceId:"af_sarah",speed:1},settings);
  assert.ok(["cancelled","failed"].includes(state.jobStatus));
  assert.equal(state.manifestId,null);
  const old = StoryboardSchema.parse(state.storyboard);
  const unchanged = structuredClone(board);
  const detailKind = reviewMode === "--queue-buffering-review" ? "queue-buffering-v1" :
    reviewMode === "--retry-timing-review" ? "retry-timing-v1" :
    reviewMode === "--commit-redelivery-review" ? "commit-redelivery-v1" :
    reviewMode === "--state-sequence-review" ? "state-sequence-v1" : undefined;
  const treatments = unchanged.scenes.filter(s => s.type === "diagram" &&
    (s.conceptualDetail?.kind === "queue-buffering-v1" || s.conceptualDetail?.kind === "retry-timing-v1" || s.conceptualDetail?.kind === "commit-redelivery-v1" || s.conceptualDetail?.kind === "state-sequence-v1" || s.conceptualDetail?.kind === "comparison-v1" || s.conceptualDetail?.kind === "comparison-v2" || s.conceptualDetail?.kind === "flow-v1" || s.conceptualDetail?.kind === "flow-v2"));
  if (reviewMode === "--production-line-review") {
    assert.ok(treatments.length > 0, "Expected explicit generic production-line treatments.");
    for (const selected of treatments) {
      assert.ok(selected.type === "diagram" &&
        (selected.conceptualDetail?.kind === "state-sequence-v1" || selected.conceptualDetail?.kind === "comparison-v1" || selected.conceptualDetail?.kind === "comparison-v2" || selected.conceptualDetail?.kind === "flow-v1" || selected.conceptualDetail?.kind === "flow-v2"),
        "Only generic production-line treatments are eligible in this review.");
      delete selected.conceptualDetail;
    }
  } else if (detailKind) {
    assert.equal(treatments.length, 1, "Expected exactly one explicit visual review.");
    const selected = treatments[0]!;
    assert.ok(selected.type === "diagram" && selected.conceptualDetail?.kind === detailKind, "Review mode does not match candidate.");
    delete selected.conceptualDetail;
  } else assert.equal(treatments.length, 0, "Explicit visual review mode required.");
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
    const source = await checkedSpeech(row.speech,scene,state.brief.language,KOKORO_ID,settings.voiceId,settings.speed,store);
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
  const retryReview = next.scenes.flatMap(entry => entry.scene.type === "diagram" && entry.scene.conceptualDetail?.kind === "retry-timing-v1" ? [{sceneId:entry.scene.id, windows:retryTimingWindows(entry.scene.conceptualDetail,entry.captions,next.format.fps,entry.durationInFrames), audioAssetId:entry.audioAssetId, durationInFrames:entry.durationInFrames}] : []);
  const commitReview = next.scenes.flatMap(entry => entry.scene.type === "diagram" && entry.scene.conceptualDetail?.kind === "commit-redelivery-v1" ? [{sceneId:entry.scene.id, windows:commitRedeliveryWindows(entry.scene.conceptualDetail,entry.captions,next.format.fps,entry.durationInFrames), audioAssetId:entry.audioAssetId, durationInFrames:entry.durationInFrames}] : []);
  const stateSequenceReview = next.scenes.flatMap(entry => entry.scene.type === "diagram" && entry.scene.conceptualDetail?.kind === "state-sequence-v1" ? [{sceneId:entry.scene.id, windows:stateSequenceWindows(entry.scene.conceptualDetail,entry.captions,next.format.fps,entry.durationInFrames), audioAssetId:entry.audioAssetId, durationInFrames:entry.durationInFrames}] : []);
  const comparisonReview = next.scenes.flatMap(entry => entry.scene.type === "diagram" && (entry.scene.conceptualDetail?.kind === "comparison-v1" || entry.scene.conceptualDetail?.kind === "comparison-v2") ? [{sceneId:entry.scene.id, windows:comparisonWindows(entry.scene.conceptualDetail,entry.captions,next.format.fps,entry.durationInFrames), audioAssetId:entry.audioAssetId, durationInFrames:entry.durationInFrames}] : []);
  const flowReview = next.scenes.flatMap(entry => entry.scene.type === "diagram" && (entry.scene.conceptualDetail?.kind === "flow-v1" || entry.scene.conceptualDetail?.kind === "flow-v2") ? [{sceneId:entry.scene.id, windows:flowWindows(entry.scene.conceptualDetail,entry.captions,next.format.fps,entry.durationInFrames), audioAssetId:entry.audioAssetId, durationInFrames:entry.durationInFrames}] : []);
  const reviews = [...bufferingReview, ...retryReview, ...commitReview, ...stateSequenceReview, ...comparisonReview, ...flowReview];
  let reviewDirectory: string | undefined;
  if (stageMode === "--stage-visual-review") {
    const combined = reviewMode === "--production-line-review";
    assert.ok(combined ? reviews.length > 1 : reviews.length === 1);
    const root = resolve("../..");
    for (const path of [root, tmpdir()]) {
      const disk = statfsSync(path);
      assert.ok(disk.bavail * disk.bsize >= (combined ? 30 : 25) * 1024 ** 3,
        "Private review requires scratch-adjusted free disk (30 GiB combined, 25 GiB single).");
    }
    const byScene = new Map(reviews.map(review => [review.sceneId, review]));
    const selected = next.scenes.filter(entry => byScene.has(entry.scene.id));
    assert.equal(selected.length, reviews.length);
    let cursor = 0;
    const scenes = selected.map(entry => {
      assert.ok(entry.choreography?.origin === "creator");
      assert.ok(!entry.illustration && !entry.executionBinding && !entry.assetIds.length);
      const startFrame = cursor;
      cursor += entry.durationInFrames;
      return { ...entry, startFrame };
    });
    const assetIds = new Set(scenes.map(entry => entry.audioAssetId));
    const assets = next.assets.filter(asset => assetIds.has(asset.id));
    assert.equal(assets.length, assetIds.size);
    const manifest = validateNarratedManifest(VideoManifestSchema.parse({
      ...next,
      id: randomUUID(),
      durationInFrames: cursor,
      scenes,
      assets,
    }), "burned-in");
    reviewDirectory = mkdtempSync(resolve(root, combined ? "tmp/production-line-visual-" : detailKind === "state-sequence-v1" ? "tmp/state-sequence-visual-" : detailKind === "commit-redelivery-v1" ? "tmp/commit-redelivery-visual-" : detailKind === "retry-timing-v1" ? "tmp/retry-timing-visual-" : "tmp/queue-buffering-visual-"));
    const publicDir = resolve(reviewDirectory, "public");
    mkdirSync(resolve(publicDir, "narration"), { recursive: true, mode: 0o700 });
    const artwork = await stageStandardArchitecture(root, manifest, publicDir);
    assert.ok(artwork);
    const digest = (input: Uint8Array | string) => createHash("sha256").update(input).digest("hex");
    const audioHashes = new Map<string,string>();
    for (const asset of manifest.assets) {
      assert.ok(asset.kind === "audio");
      const { bytes, asset: loaded } = await store.read(asset.id);
      assert.deepEqual(loaded, asset);
      assert.equal(bytes.byteLength, asset.sizeBytes);
      assert.equal(digest(bytes), asset.sha256);
      writeFileSync(resolve(publicDir, narrationFileName(asset.id)), bytes, { mode: 0o600, flag: "wx" });
      audioHashes.set(asset.id, asset.sha256);
    }
    const props = JSON.stringify({ manifest, captionMode: "burned-in" }, null, 2) + "\n";
    const write = (name: string, value: unknown) =>
      writeFileSync(resolve(reviewDirectory!, name), JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    writeFileSync(resolve(reviewDirectory, "render-props.json"), props, { mode: 0o600, flag: "wx" });
    write("architecture-artwork.json", artwork);
    const reviewScenes = selected.map((entry,i) => ({
      sceneId: entry.scene.id,
      originalStartFrame: entry.startFrame,
      reviewStartFrame: scenes[i]!.startFrame,
      frames: entry.durationInFrames,
      audioAssetId: entry.audioAssetId,
      audioSha256: audioHashes.get(entry.audioAssetId!),
      windows: byScene.get(entry.scene.id)!.windows,
    }));
    write("review-source.json", {
      scope: combined ? "private-retained-production-line-review" : detailKind === "state-sequence-v1" ? "private-retained-state-sequence-scene" : detailKind === "commit-redelivery-v1" ? "private-retained-commit-redelivery-scene" : detailKind === "retry-timing-v1" ? "private-retained-retry-timing-scene" : "private-retained-buffering-scene", sourceRevisionId: revisionId,
      ...(combined ? { scenes: reviewScenes } : {
        sourceSceneId: selected[0]!.scene.id, originalStartFrame: selected[0]!.startFrame,
        audioSha256: reviewScenes[0]!.audioSha256, windows: reviews[0]!.windows,
      }),
      propsSha256: digest(props), candidateSha256: digest(readFileSync(packagePath)),
      frames: manifest.durationInFrames,
      modelRequests, productionChanges: false, editorialApproval: false, publicationAllowed: false,
    });
  }
  console.log(JSON.stringify({sourceRevisionId:revisionId,verifiedCheckpoints:sources.length,reconciledScenes,correctedCues,authoredMotionScenes:next.scenes.filter(s=>s.choreography?.origin==="creator").length,structuredExecutionScenes:next.scenes.filter(s=>s.executionBinding).length,measuredSeconds:next.durationInFrames/next.format.fps,compilationMs:Math.round(performance.now()-started),modelRequests,bufferingReview,retryReview,commitReview,stateSequenceReview,comparisonReview,flowReview,reviewDirectory,productionChanges:false},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
