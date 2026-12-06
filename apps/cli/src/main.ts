import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  AiError,
  DraftGenerationError,
  OllamaProvider,
  generateDraft,
  generateDocumentaryDraft,
} from "@framepilot/ai";
import { isDocumentaryDuration } from "@framepilot/schemas";
import {
  ConfigError,
  findWorkspaceRoot,
  loadRuntimeConfig,
} from "@framepilot/runtime";
import { TimelineError } from "@framepilot/timeline";
import { localMediaInputOptions } from "@framepilot/media";
import { COMPOSITION_ID } from "@framepilot/video/contracts";
import {
  checkedInputs,
  CliError,
  parseCommand,
  prepareRender,
  readJson,
  runDirectory,
  verifyProbe,
} from "./workflow.ts";

const HELP = `FramePilot local CLI
  pnpm framepilot generate <run-id> [brief-json] [theme-json]
  pnpm framepilot validate <run-id>
  pnpm framepilot render <run-id> --approve

Review/edit data/cli/<run-id>/storyboard.json before rendering.
The original draft and script are retained separately.
Output: data/cli/<run-id>/video.mp4 (silent H.264).`;

const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const writeJson = (dir: string, name: string, value: unknown) =>
  writeFileSync(resolve(dir, name), json(value), { mode: 0o600 });
const log = (
  dir: string,
  event: string,
  details: Record<string, unknown> = {},
) =>
  appendFileSync(
    resolve(dir, "events.jsonl"),
    JSON.stringify({ at: new Date().toISOString(), event, ...details }) + "\n",
    { mode: 0o600 },
  );
const errorText = (error: unknown) =>
  error instanceof CliError ||
  error instanceof TimelineError ||
  error instanceof ConfigError
    ? error.message
    : error instanceof DraftGenerationError
      ? error.code + " (" + error.attempts + " attempt(s)): " + error.message
      : error instanceof AiError
        ? error.code + ": " + error.message
        : "Operation failed. Check the local files, permissions and command output.";

async function main() {
  const command = parseCommand(process.argv.slice(2));
  if (command.kind === "help") {
    console.log(HELP);
    return;
  }
  const root = findWorkspaceRoot();
  const dir = runDirectory(root, command.runId);
  if (command.kind === "generate") {
    const config = loadRuntimeConfig();
    const { brief, theme } = checkedInputs(
      readJson(resolve(root, command.briefFile), "creative brief"),
      readJson(resolve(root, command.themeFile), "theme"),
    );
    if (existsSync(dir))
      throw new CliError(
        "Run already exists. Choose a new run ID to preserve the original draft.",
      );
    mkdirSync(resolve(root, "data", "cli"), { recursive: true, mode: 0o700 });
    mkdirSync(dir, { mode: 0o700 });
    const started = performance.now();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once("SIGINT", cancel);
    try {
      writeJson(dir, "brief.json", brief);
      writeJson(dir, "theme.json", theme);
      log(dir, "generation.started", { model: config.ollamaModel });
      const provider = new OllamaProvider({
        baseUrl: config.ollamaBaseUrl,
        access: config.ollamaAccess,
        model: config.ollamaModel,
        timeoutMs: config.inferenceTimeoutMs,
        discoveryTimeoutMs: config.diagnosticTimeoutMs,
      });
      const options = {
        model: config.ollamaModel,
        signal: controller.signal,
        onStage: (stage: "script" | "storyboard") => {
          console.error("Generating " + stage + "...");
          log(dir, "generation.stage", { stage });
        },
      };
      const draft = isDocumentaryDuration(brief.targetDurationSec)
        ? await generateDocumentaryDraft(provider, brief, options)
        : await generateDraft(provider, brief, options);
      writeJson(dir, "draft.json", draft);
      writeJson(dir, "script.json", draft.script);
      writeJson(dir, "storyboard.json", draft.storyboard);
      log(dir, "generation.completed", {
        elapsedMs: Math.round(performance.now() - started),
        scenes: draft.storyboard.scenes.length,
        estimatedNarrationSec: draft.estimatedNarrationSec,
        generation: draft.generation,
      });
      console.log("Draft saved: " + resolve(dir, "storyboard.json"));
      console.log(
        "Review the storyboard before rendering. Narration estimate: " +
          draft.estimatedNarrationSec +
          "s (silent target: " +
          brief.targetDurationSec +
          "s).",
      );
    } catch (error) {
      log(dir, "generation.failed", {
        elapsedMs: Math.round(performance.now() - started),
        error: errorText(error),
      });
      throw error;
    } finally {
      process.removeListener("SIGINT", cancel);
    }
    return;
  }

  if (!existsSync(dir))
    throw new CliError("Run does not exist. Generate a draft first.");
  const started = performance.now();
  if (command.kind === "validate") {
    try {
      const { manifest, storyboardHash } = prepareRender(
        command.runId,
        readJson(resolve(dir, "storyboard.json"), "storyboard"),
        readJson(resolve(dir, "theme.json"), "theme"),
      );
      log(dir, "validation.completed", {
        elapsedMs: Math.round(performance.now() - started),
        storyboardHash,
        frames: manifest.durationInFrames,
      });
      console.log(
        json({
          status: "valid",
          title: manifest.title,
          format: manifest.format,
          durationSec: manifest.durationInFrames / manifest.format.fps,
          frames: manifest.durationInFrames,
          scenes: manifest.scenes.map(
            ({ scene, startFrame, durationInFrames }) => ({
              id: scene.id,
              type: scene.type,
              startFrame,
              durationInFrames,
            }),
          ),
        }),
      );
      console.log(
        "Validation is not editorial approval. Review content, then render with --approve.",
      );
    } catch (error) {
      log(dir, "validation.failed", {
        error: errorText(error),
        elapsedMs: Math.round(performance.now() - started),
      });
      throw error;
    }
    return;
  }

  const output = resolve(dir, "video.mp4");
  if (existsSync(output))
    throw new CliError(
      "A completed video already exists. Use a new run ID or manually archive the existing video before rendering again.",
    );
  // Local per-run lock avoids competing exports. If a process is killed without
  // cleanup, the operator must confirm it is stopped before removing the lock.
  const lock = resolve(dir, ".render-lock");
  try {
    mkdirSync(lock);
  } catch {
    throw new CliError(
      "Cannot acquire render lock. Check for an active render or stale .render-lock.",
    );
  }
  const attempt = randomUUID();
  const pending = resolve(dir, "video-" + attempt + ".pending.mp4");
  try {
    const config = loadRuntimeConfig();
    const { manifest, storyboardHash, themeHash, propsHash, propsJson } =
      prepareRender(
        command.runId,
        readJson(resolve(dir, "storyboard.json"), "storyboard"),
        readJson(resolve(dir, "theme.json"), "theme"),
      );
    const propsPath = resolve(dir, "render-props.json");
    writeFileSync(propsPath, propsJson, { mode: 0o600 });
    writeJson(dir, "manifest.json", manifest);
    writeJson(dir, "approval.json", {
      approvedAt: new Date().toISOString(),
      storyboardHash,
      themeHash,
      propsHash,
      method: "explicit-cli-approve",
      attempt,
    });
    log(dir, "render.started", {
      attempt,
      propsHash,
      frames: manifest.durationInFrames,
      fps: manifest.format.fps,
      concurrency: config.renderConcurrency,
    });
    const renderStarted = performance.now();
    const render = spawnSync(
      "pnpm",
      [
        "--filter",
        "@framepilot/video",
        "exec",
        "remotion",
        "render",
        "src/entry.ts",
        COMPOSITION_ID,
        pending,
        "--props=" + propsPath,
        "--codec=h264",
        "--pixel-format=yuv420p",
        "--concurrency=" + config.renderConcurrency,
        "--disallow-parallel-encoding",
        "--muted",
      ],
      { cwd: root, stdio: "inherit", timeout: 900000, killSignal: "SIGKILL" },
    );
    if (render.error || render.status !== 0)
      throw new CliError(
        "Remotion render failed (exit " +
          (render.status ?? render.signal ?? "unavailable") +
          ").",
      );
    const renderElapsedMs = Math.round(performance.now() - renderStarted);
    const probe = spawnSync(
      config.ffprobePath,
      [
        "-v",
        "error",
        ...localMediaInputOptions("mov"),
        "-show_entries",
        "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames:format=duration",
        "-of",
        "json",
        pending,
      ],
      { encoding: "utf8", timeout: 15000, maxBuffer: 1024 * 1024 },
    );
    if (probe.error || probe.status !== 0)
      throw new CliError("FFprobe failed. Check the configured FFPROBE_PATH.");
    let report: unknown;
    try {
      report = JSON.parse(probe.stdout) as unknown;
    } catch {
      throw new CliError("FFprobe returned invalid JSON.");
    }
    const verified = verifyProbe(report, manifest);
    writeJson(dir, "ffprobe.json", report);
    // Publish only after validation and metadata checks succeed.
    if (existsSync(output))
      throw new CliError("Output already exists; refusing to replace it.");
    renameSync(pending, output);
    log(dir, "render.completed", {
      attempt,
      renderElapsedMs,
      elapsedMs: Math.round(performance.now() - started),
      ...verified,
    });
    console.log(
      json({ status: "rendered", output, ...verified, renderElapsedMs }),
    );
    console.log(
      "Open the video and verify visual playback and editorial quality.",
    );
  } catch (error) {
    log(dir, "render.failed", {
      attempt,
      error: errorText(error),
      elapsedMs: Math.round(performance.now() - started),
    });
    throw error;
  } finally {
    rmSync(pending, { force: true });
    rmSync(lock, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(errorText(error));
  process.exitCode = 1;
});
