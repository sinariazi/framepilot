import assert from "node:assert/strict";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { OllamaProvider, proposeNarrationChoreography } from "@framepilot/ai";
import {
  generateCaptionRecord,
  inspectPcmWav,
  KokoroSpeechProvider,
  loadCaptionSource,
  LocalAssetStore,
  synthesizeScene,
  validateCaptionRecord,
  WhisperCaptionProvider,
} from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  StoryboardSchema,
  VideoManifestSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import { COMPONENT_VERSION } from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import agent from "../../../examples/object-diagram-agent.json" with { type: "json" };
import distributed from "../../../examples/object-diagram-distributed.json" with { type: "json" };
import theme from "../../../examples/theme.json" with { type: "json" };

async function main() {
  const root = findWorkspaceRoot();
  const out = await realpath(process.env.FP058_OUTPUT ?? "");
  assert.equal(dirname(out), await realpath(resolve(root, "tmp")));
  assert.match(basename(out), /^fp058-live-[a-zA-Z0-9_-]+$/);
  const save = async (path: string, value: unknown) =>
    writeFile(path, JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const provider = new OllamaProvider({
    baseUrl: "http://127.0.0.1:11434",
    model: "qwen3:4b",
    timeoutMs: 300_000,
  });
  const installed = (await provider.listModels()).find(
    (model) => model.name === "qwen3:4b",
  );
  assert.ok(installed?.digest, "Expected installed Qwen model digest");
  const modelDir = resolve(root, "models", "kokoro");
  const speechProvider = new KokoroSpeechProvider({
    pythonPath:
      process.env.KOKORO_PYTHON_PATH ??
      resolve(modelDir, ".venv", "bin", "python"),
    scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
    modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
    voicesPath: resolve(modelDir, "voices-v1.0.bin"),
  });
  const captionProvider = new WhisperCaptionProvider({
    whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
    ffmpegPath: "ffmpeg",
    modelPath: resolve(root, "models/whisper/ggml-base.en.bin"),
  });
  const store = await LocalAssetStore.create(join(out, "data"));
  const landscape: VideoFormat = { width: 1920, height: 1080, fps: 30 };
  const portrait: VideoFormat = { width: 1080, height: 1920, fps: 30 };
  const cases = [
    {
      name: "agent",
      diagram: agent,
      format: landscape,
      narration:
        "The browser sends a request to the API gateway. The gateway forwards it to the agent. The agent returns its answer to the gateway. The gateway sends the response back to the browser.",
      required: ["browser:api", "api:agent", "agent:api", "api:browser"],
    },
    {
      name: "distributed",
      diagram: distributed,
      format: portrait,
      narration:
        "The API gateway publishes an event to the queue. The queue delivers it to the worker. The worker writes the result to the database.",
      required: ["gateway:queue", "queue:worker", "worker:database"],
    },
  ];
  const outcomes = [];
  for (const item of cases) {
    const dir = join(out, item.name);
    await mkdir(dir, { mode: 0o700 });
    try {
      const storyboard = StoryboardSchema.parse({
        schemaVersion: 1,
        title: item.diagram.title,
        themeId: "minimal-ink",
        format: item.format,
        scenes: [
          {
            id: "architecture",
            type: "diagram",
            narration: item.narration,
            estimatedDurationSec: 15,
            props: item.diagram,
          },
        ],
      });
      const original = structuredClone(storyboard);
      const scene = storyboard.scenes[0]!;
      await save(join(dir, "storyboard.json"), storyboard);
      console.log("Synthesizing speech:", item.name);
      const speech = await synthesizeScene(speechProvider, store, scene, {
        language: "en-us",
        voiceId: "af_sarah",
        speed: 1,
      });
      const source = await loadCaptionSource(scene, speech, "en-us", store);
      const loaded = await store.read(source.asset.id);
      const pcm = inspectPcmWav(loaded.bytes);
      assert.equal(pcm.sampleRate, 24000);
      assert.equal(pcm.durationMs, source.asset.durationMs);
      assert.ok(pcm.peak > 0);
      await save(join(dir, "speech.json"), speech);
      await save(join(dir, "pcm.json"), pcm);
      console.log("Aligning captions:", item.name);
      const captions = validateCaptionRecord(
        await generateCaptionRecord(captionProvider, store, source),
        source,
      );
      await save(join(dir, "captions.json"), captions);
      const manifest = compileAudioTimeline(
        storyboard,
        theme,
        [
          {
            sceneId: scene.id,
            asset: source.asset,
            captions: captions.cues,
            pauseAfterMs: 0,
          },
        ],
        {
          manifestId: "fp058-" + item.name,
          projectId: "fp058-" + item.name,
          revisionId: "qualification",
          componentVersion: COMPONENT_VERSION,
          seed: 42,
        },
      );
      await save(join(dir, "source-manifest.json"), manifest);
      console.log("Planning choreography:", item.name);
      const proposal = await proposeNarrationChoreography(provider, {
        manifest,
        sceneId: scene.id,
      });
      await save(join(dir, "proposal.json"), proposal);
      assert.equal(proposal.model, "qwen3:4b");
      assert.deepEqual(storyboard, original);
      assert.deepEqual(manifest.scenes[0]!.scene, scene);
      const packets = proposal.objectAnimation.plan.events.filter(
        (event) => event.type === "packet",
      );
      const packetEdges = packets.map((event) => event.from + ":" + event.to);
      const orderedCoverage =
        JSON.stringify(packetEdges) === JSON.stringify(item.required);
      // The detached render projection is qualification-only. Do not write
      // it into the approved revision or use it for production persistence.
      const projected = VideoManifestSchema.parse({
        ...manifest,
        scenes: manifest.scenes.map((entry) => ({
          ...entry,
          scene: {
            ...entry.scene,
            objectAnimation: proposal.objectAnimation,
          },
        })),
      });
      const selected = selectNarratedRender(projected, "burned-in");
      assert.equal(selected.compositionId, "FramePilot");
      await mkdir(join(dir, "public", "narration"), {
        recursive: true,
        mode: 0o700,
      });
      await writeFile(
        join(dir, "public", "narration", source.asset.id + ".wav"),
        loaded.bytes,
        { mode: 0o600, flag: "wx" },
      );
      await save(join(dir, "render-props.json"), {
        manifest: selected.manifest,
        captionMode: "burned-in",
      });
      const record = {
        name: item.name,
        passed: orderedCoverage,
        model: proposal.model,
        attempts: proposal.attempts,
        metrics: proposal.metrics,
        timingPrecision: proposal.timingPrecision,
        audioDurationMs: pcm.durationMs,
        durationInFrames: manifest.durationInFrames,
        captionCount: captions.cues.length,
        packetEdges,
        requiredEdges: item.required,
        cues: proposal.cues,
      };
      outcomes.push(record);
      await save(join(dir, "record.json"), record);
      console.log(JSON.stringify(record));
    } catch (error) {
      const record = {
        name: item.name,
        passed: false,
        error: error instanceof Error ? error.message : "Unknown failure",
      };
      outcomes.push(record);
      console.error(JSON.stringify(record));
    }
  }
  const after = (await provider.listModels()).find(
    (model) => model.name === "qwen3:4b",
  );
  assert.equal(after?.digest, installed.digest);
  await save(join(out, "ai-report.json"), {
    installed,
    actualProvider: true,
    syntheticFallback: false,
    outcomes,
  });
  assert.ok(
    outcomes.every((record) => record.passed),
    "Actual narration choreography gate failed",
  );
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Qualification failed",
  );
  process.exitCode = 1;
});
