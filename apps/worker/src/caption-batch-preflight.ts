// Operator-only isolated qualification. Reads approved checkpoint evidence and
// synthesizes missing scenes into transient scratch. Never connects to the DB.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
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
  SpeechError,
  CaptionError,
  validateKokoroRequest,
  synthesizeScene,
  generateCaptionRecord,
  reviewMeasuredCaptionBatch,
  type MeasuredCaptionInput,
  type SpeechRequest,
} from "@framepilot/media";
import { checkedSpeech, checkedCaption } from "./artifact-cache.ts";

const kokoro = {
  pythonPath: "/opt/kokoro/bin/python",
  scriptPath: "/app/packages/media/python/kokoro_synthesize.py",
  modelPath: "/app/models/kokoro/kokoro-v1.0.onnx",
  voicesPath: "/app/models/kokoro/voices-v1.0.bin",
};
const exec = promisify(execFile);

// The shared adapter deliberately hides child stderr. Only when it reports a
// synthesis failure, rerun the same local adapter once for failure diagnosis.
// Do not modify the production speech provider, whose source hash binds caches.
async function diagnoseSpeechFailure(request: SpeechRequest) {
  const dir = await mkdtemp(join(tmpdir(), "caption-diagnosis-"));
  try {
    const input = join(dir, "request.json");
    await writeFile(input, JSON.stringify(validateKokoroRequest(request)), {
      mode: 0o600,
      flag: "wx",
    });
    try {
      await exec(
        kokoro.pythonPath,
        [
          kokoro.scriptPath,
          kokoro.modelPath,
          kokoro.voicesPath,
          input,
          join(dir, "speech.wav"),
        ],
        {
          timeout: 120000,
          killSignal: "SIGKILL",
          maxBuffer: 1024 * 1024,
          env: { ...process.env, ONNX_PROVIDER: "CPUExecutionProvider" },
        },
      );
      return { result: "diagnostic-repeat-succeeded" };
    } catch (error) {
      const info = error as {
        stderr?: unknown;
        code?: unknown;
        signal?: unknown;
      };
      // Never print arbitrary child output, private text, paths or tracebacks.
      const pythonException =
        typeof info.stderr === "string"
          ? /^Kokoro synthesis failed: ([A-Za-z][A-Za-z0-9_]{0,80})$/m.exec(
              info.stderr,
            )?.[1]
          : undefined;
      return {
        result: "diagnostic-repeat-failed",
        pythonException: pythonException ?? null,
        exitCode: typeof info.code === "number" ? info.code : null,
        killed: info.signal === "SIGKILL",
      };
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function main() {
  const snapshot = JSON.parse(readFileSync(0, "utf8"));
  assert.equal(snapshot.status, "approved");
  assert.ok(["failed", "cancelled"].includes(snapshot.jobStatus));
  const board = StoryboardSchema.parse(snapshot.storyboard);
  const brief = CreativeBriefSchema.parse(snapshot.brief);
  const settings = NarrationSettingsSchema.parse(
    snapshot.settings ?? DEFAULT_NARRATION_SETTINGS,
  );
  const speech = new KokoroSpeechProvider(kokoro);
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
  let failure: Record<string, unknown> | undefined;
  const signal = new AbortController().signal;
  assert.ok(Array.isArray(snapshot.checkpoints));
  // Check all stored evidence before trying fresh generation, including sparse
  // checkpoints. A runtime failure cannot hide already available caption holds.
  const work = board.scenes
    .map((scene, i) => {
      const matches = snapshot.checkpoints.filter(
        (row: { sceneId: string }) => row.sceneId === scene.id,
      );
      assert.ok(matches.length <= 1, "Duplicate checkpoint");
      return { scene, sceneIndex: i + 1, row: matches[0] };
    })
    .sort((a, b) => Number(Boolean(b.row)) - Number(Boolean(a.row)));
  for (const { scene, sceneIndex, row } of work) {
    const store = row ? preserved : scratch;
    const speechRequest = {
      ...settings,
      language: brief.language,
      text: scene.narration,
      signal,
    };
    let phase = row ? "stored-speech" : "speech-synthesis";
    try {
      if (!row)
        console.log(
          JSON.stringify({ scene: scene.id, phase, checkpoint: "pending" }),
        );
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
      assert.ok(source, "Speech record invalid");
      phase = row?.captions ? "stored-caption" : "caption-alignment";
      const record = row?.captions
        ? checkedCaption(row.captions, source, whisper.id)
        : await generateCaptionRecord(whisper, store, source, signal);
      assert.ok(record, "Caption record invalid");
      if (row?.captions) reused++;
      else aligned++;
      inputs.push({ scene, source, sceneIndex, record });
      console.log(
        JSON.stringify({
          scene: scene.id,
          checkpoint: row?.captions ? "stored" : "isolated",
        }),
      );
    } catch (error) {
      failure = {
        sceneId: scene.id,
        sceneIndex,
        phase,
        code:
          error instanceof SpeechError || error instanceof CaptionError
            ? error.code
            : "CHECKPOINT_OR_RUNTIME_FAILURE",
        reason:
          error instanceof SpeechError || error instanceof CaptionError
            ? error.message
            : "Unable to verify or prepare scene media.",
      };
      if (
        phase === "speech-synthesis" &&
        error instanceof SpeechError &&
        error.code === "SYNTHESIS_FAILED"
      ) {
        console.log(
          JSON.stringify({
            scene: scene.id,
            phase: "isolated-speech-diagnosis",
          }),
        );
        try {
          failure.diagnostic = await diagnoseSpeechFailure(speechRequest);
        } catch {
          failure.diagnostic = { result: "diagnostic-unavailable" };
        }
      }
      break;
    }
  }
  inputs.sort((a, b) => a.sceneIndex - b.sceneIndex);
  const results = reviewMeasuredCaptionBatch(inputs);
  const issues = results.flatMap(({ result }) =>
    result.status === "held" ? [result.issue] : [],
  );
  const qualified =
    !failure && inputs.length === board.scenes.length && issues.length === 0;
  console.log(
    JSON.stringify(
      {
        event: "caption-batch-preflight",
        revisionId: snapshot.revisionId,
        expectedScenes: board.scenes.length,
        scenes: inputs.length,
        reused,
        synthesized,
        aligned,
        held: issues.length,
        issues,
        unqualifiedScenes: board.scenes
          .filter((s) => !inputs.some((i) => i.scene.id === s.id))
          .map((s) => s.id),
        failure: failure ?? null,
        qualified,
        measuredCheckpointMutation: false,
        productionMutation: false,
        hostedInference: 0,
      },
      null,
      2,
    ),
  );
  if (!qualified) process.exitCode = 1;
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Caption qualification failed.",
  );
  process.exitCode = 1;
});
