// Operator-only isolated qualification. Reads approved checkpoint evidence and
// synthesizes missing scenes into transient scratch. Never connects to the DB.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  NarrationSettingsSchema,
  DEFAULT_NARRATION_SETTINGS,
} from "@framepilot/schemas";
import {
  LocalAssetStore,
  KokoroSpeechProvider,
  WhisperCaptionProvider,
  synthesizeScene,
  generateCaptionRecord,
  reviewMeasuredCaptionBatch,
  type MeasuredCaptionInput,
} from "@framepilot/media";
import { checkedSpeech, checkedCaption } from "./artifact-cache.ts";

async function main() {
  const snapshot = JSON.parse(readFileSync(0, "utf8"));
  assert.equal(snapshot.status, "approved");
  assert.ok(["failed", "cancelled"].includes(snapshot.jobStatus));
  const board = StoryboardSchema.parse(snapshot.storyboard);
  const brief = CreativeBriefSchema.parse(snapshot.brief);
  const settings = NarrationSettingsSchema.parse(
    snapshot.settings ?? DEFAULT_NARRATION_SETTINGS,
  );
  const speech = new KokoroSpeechProvider({
    pythonPath: "/opt/kokoro/bin/python",
    scriptPath: "/app/packages/media/python/kokoro_synthesize.py",
    modelPath: "/app/models/kokoro/kokoro-v1.0.onnx",
    voicesPath: "/app/models/kokoro/voices-v1.0.bin",
  });
  const whisper = new WhisperCaptionProvider({
    whisperPath: "whisper-cli",
    ffmpegPath: "ffmpeg",
    modelPath: "/app/models/whisper/ggml-base.en.bin",
  });
  const preserved = await LocalAssetStore.openExisting("/live-data");
  const scratch = await LocalAssetStore.create("/tmp/caption-batch");
  const inputs: MeasuredCaptionInput[] = [];
  let reused = 0,
    synthesized = 0,
    aligned = 0;
  const signal = new AbortController().signal;
  assert.ok(Array.isArray(snapshot.checkpoints));
  for (const [i, scene] of board.scenes.entries()) {
    const matches = snapshot.checkpoints.filter(
      (row: { sceneId: string }) => row.sceneId === scene.id,
    );
    assert.ok(matches.length <= 1, "Duplicate checkpoint");
    const row = matches[0];
    const store = row ? preserved : scratch;
    const speechRecord = row
      ? row.speech
      : await synthesizeScene(speech, store, scene, {
          ...settings,
          language: brief.language,
          signal,
        });
    if (!row) synthesized++;
    const source = await checkedSpeech(
      speechRecord,
      scene,
      brief.language,
      speech.id,
      settings.voiceId,
      settings.speed,
      store,
    );
    assert.ok(source, "Speech record invalid: " + scene.id);
    const record = row?.captions
      ? checkedCaption(row.captions, source, whisper.id)
      : await generateCaptionRecord(whisper, store, source, signal);
    assert.ok(record, "Caption record invalid: " + scene.id);
    if (row?.captions) reused++;
    else aligned++;
    inputs.push({ scene, source, sceneIndex: i + 1, record });
    console.log(
      JSON.stringify({
        scene: scene.id,
        checkpoint: row?.captions ? "stored" : "isolated",
      }),
    );
  }
  const results = reviewMeasuredCaptionBatch(inputs);
  const issues = results.flatMap(({ result }) =>
    result.status === "held" ? [result.issue] : [],
  );
  console.log(
    JSON.stringify(
      {
        event: "caption-batch-preflight",
        revisionId: snapshot.revisionId,
        scenes: inputs.length,
        reused,
        synthesized,
        aligned,
        held: issues.length,
        issues,
        measuredCheckpointMutation: false,
        productionMutation: false,
        hostedInference: 0,
      },
      null,
      2,
    ),
  );
  if (issues.length) process.exitCode = 1;
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Caption qualification failed.",
  );
  process.exitCode = 1;
});
