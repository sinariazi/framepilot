import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  RETIRED_QWEN4_MODEL,
  OllamaProvider,
  proposeIllustratedVisualPlanV1,
  proposeIllustratedVisualPlanV2,
  type VisualDirectorDecisionV1,
  type VisualDirectorDecisionV2,
} from "@framepilot/ai";
import { inspectPcmWav } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  compileVisualPlanV1,
  compileVisualPlanV2,
  IllustratedChoreographyV1Schema,
  narratedRenderDeadlines,
  ThemeSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { runSupervised } from "./process-supervisor.ts";
import {
  assessAutomaticPreview,
  assessTechnicalMultiActionPreview,
} from "./automatic-visual-preview-gate.ts";
import { openHostedVisualPreview } from "./hosted-visual-preview-session.ts";
import themeInput from "../../../examples/theme.json" with { type: "json" };

const sha = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const save = (path: string, value: unknown) =>
  writeFile(path, serial(value), { flag: "wx", mode: 0o600 });

function run(executable: string, args: string[], timeout = 120000) {
  return execFileSync(executable, args, {
    encoding: "utf8",
    timeout,
    maxBuffer: 2 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const cases = [
  {
    name: "technical",
    dir: "fp060-composition-remediation-51Hk0gib",
    wav: "original.wav",
    captionsFile: "original-captions.json",
    audioSha:
      "c48c151a818a3e4ad8abcf8d1ea60de046d5b89346e5cfd95a9ea2409d455076",
    captionsSha:
      "25e4db281928e73acd975ac9a194d107b47c4f342cb355c0c39406dd1b3b6ccb",
    frames: 452,
    audioHash:
      "SHA256=7e4aee8920f5b14a294bbb9cbb964caa8cd44e833efa04ad2695434dfe90dd2f",
  },
  {
    name: "psychology",
    dir: "fp060-psychology-preview-TG04T7Py",
    wav: "narration.wav",
    captionsFile: "captions.json",
    audioSha:
      "39a0fe040dc111660e239baff96baeefd5ad257955ba05b6bd64e5d791384d0e",
    captionsSha:
      "d25ce2e63261afe0e28cd0a9f0f88a8d8a06f9ede47269e897418c3414b4ef8c",
    frames: 573,
    audioHash:
      "SHA256=d39638d680dcc33e283969f7c3a5f60730d9a636969deb99f4a6e5d9c4c4f309",
  },
] as const;

async function main() {
  const args = process.argv.slice(2);
  const technicalV2 = args[0] === "--private-hosted-technical-v2";
  const hosted = technicalV2 || args[0] === "--private-hosted-visual-plan";
  assert.deepEqual(args, [
    technicalV2
      ? "--private-hosted-technical-v2"
      : hosted
        ? "--private-hosted-visual-plan"
        : "--private-automatic-visual-plan",
  ]);
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(process.env.FRAMEPILOT_AUTO_PREVIEW_TARGET ?? "");
  assert.equal(dirname(out), tmp);
  assert.match(basename(out), /^fp060-auto-preview-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(out)).mode & 0o077, 0);
  assert.equal((await readdir(out)).length, 0);
  const local = hosted
    ? undefined
    : new OllamaProvider({
        baseUrl: "http://127.0.0.1:11434",
        model: "qwen3:4b",
        timeoutMs: 180000,
      });
  const session = hosted
    ? openHostedVisualPreview(
        root,
        tmp,
        out,
        technicalV2 ? "technical-v2" : "v1",
      )
    : undefined;
  try {
    const provider = session?.provider ?? local;
    assert(provider);
    const model = hosted ? RETIRED_QWEN4_MODEL : "qwen3:4b";
    const installed = (await provider.listModels()).find(
      (candidate) => candidate.name === model,
    );
    assert(installed);
    if (!hosted)
      assert.equal(
        installed.digest,
        "359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7",
      );
    await save(join(out, "model.json"), installed);
    const outcomes = [];
    for (const item of technicalV2 ? [cases[0]] : cases) {
      const target = join(out, item.name);
      await mkdir(target, { mode: 0o700 });
      try {
        const original = join(tmp, item.dir);
        assert.equal(await realpath(original), original);
        const frozen = JSON.parse(
          await readFile(join(original, "choreography.json"), "utf8"),
        ) as { source: unknown };
        const prior = IllustratedChoreographyV1Schema.parse(frozen.source);
        // Do not expose the manually authored composition or cues to the model.
        const source = {
          version: prior.version,
          revisionId: prior.revisionId,
          sceneId: prior.sceneId,
          audioAssetId: prior.audioAssetId,
          audioSha256: prior.audioSha256,
          audioDurationMs: prior.audioDurationMs,
          captions: prior.captions,
          fps: prior.fps,
          durationInFrames: prior.durationInFrames,
        };
        assert.equal(source.audioSha256, item.audioSha);
        const captionsPath = join(original, item.captionsFile);
        const captionBytes = await readFile(captionsPath);
        assert.equal(sha(captionBytes), item.captionsSha);
        assert.deepEqual(
          JSON.parse(captionBytes.toString("utf8")),
          source.captions,
        );
        assert.equal(source.durationInFrames, item.frames);
        const wav = join(original, item.wav);
        const pcm = await readFile(wav);
        assert.equal(sha(pcm), item.audioSha);
        assert.equal(inspectPcmWav(pcm).durationMs, source.audioDurationMs);
        const narration = join(original, "narration.m4a");
        const audioHash = (file: string) =>
          run("ffmpeg", [
            "-nostdin",
            "-v",
            "error",
            "-xerror",
            "-i",
            file,
            "-map",
            "0:a:0",
            "-c:a",
            "pcm_s16le",
            "-f",
            "hash",
            "-hash",
            "sha256",
            "-",
          ]).trim();
        const referenceAudioHash = audioHash(narration);
        assert.equal(referenceAudioHash, item.audioHash);
        assert(!session?.summary().blocked, "Hosted usage is unresolved.");
        console.log("Planning with", model, ":", item.name);
        const onDecision = async (
          decision: VisualDirectorDecisionV1 | VisualDirectorDecisionV2,
        ) => {
          console.log(serial(decision));
          const index = source.captions.findIndex(
            (caption) => caption.id === decision.captionId,
          );
          assert(index >= 0);
          await save(join(target, "decision-" + index + ".json"), decision);
        };
        const result:
          | Awaited<ReturnType<typeof proposeIllustratedVisualPlanV1>>
          | Awaited<ReturnType<typeof proposeIllustratedVisualPlanV2>> =
          technicalV2
            ? await proposeIllustratedVisualPlanV2(provider, source, {
                model,
                onDecision,
              })
            : await proposeIllustratedVisualPlanV1(provider, source, {
                model,
                onDecision,
              });
        assert.equal(result.model, model);
        const compiled:
          | ReturnType<typeof compileVisualPlanV1>
          | ReturnType<typeof compileVisualPlanV2> =
          result.plan.version === 2
            ? compileVisualPlanV2(result.source, result.plan)
            : compileVisualPlanV1(result.source, result.plan);
        await save(join(target, "plan.json"), result);
        const plan = compiled.plan;
        const semantic =
          plan.version === 2
            ? assessTechnicalMultiActionPreview(plan)
            : assessAutomaticPreview(item.name, plan);
        await save(join(target, "semantic-gate.json"), semantic);
        assert(
          semantic.passed,
          "Minimum semantic coverage failed: " + semantic.failures.join("; "),
        );
        // Only a local execution loads Ollama weights.
        if (local) await local.releaseIfRunning();
        const durationInFrames = source.durationInFrames;
        const theme = ThemeSchema.parse(themeInput);
        const formats: { name: string; format: VideoFormat }[] = [
          { name: "landscape", format: { width: 1920, height: 1080, fps: 30 } },
          { name: "portrait", format: { width: 1080, height: 1920, fps: 30 } },
        ];
        const reports = [];
        for (const { name, format } of formats) {
          const props = join(target, name + "-props.json");
          await save(props, {
            source,
            plan,
            format,
            theme,
          });
          const silent = join(target, name + "-silent.mp4");
          const final = join(target, name + ".mp4");
          console.log("Rendering " + name + " " + durationInFrames + " frames");
          const deadlines = narratedRenderDeadlines(durationInFrames);
          await runSupervised(
            "pnpm",
            [
              "--filter",
              "@framepilot/video",
              "exec",
              "remotion",
              "render",
              "src/automatic-story-preview-entry.tsx",
              "FramePilotAutomaticStoryV1",
              silent,
              "--props=" + props,
              "--codec=h264",
              "--pixel-format=yuv420p",
              "--concurrency=1",
              "--disallow-parallel-encoding",
              "--muted",
            ],
            {
              cwd: root,
              signal: AbortSignal.timeout(deadlines.supervisorMs),
              timeoutMs: deadlines.renderMs,
            },
          );
          run("ffmpeg", [
            "-nostdin",
            "-v",
            "error",
            "-n",
            "-i",
            silent,
            "-i",
            narration,
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            final,
          ]);
          const probe = JSON.parse(
            run("ffprobe", [
              "-v",
              "error",
              "-show_entries",
              "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
              "-of",
              "json",
              final,
            ]),
          ) as unknown;
          const verified = verifyNarratedProbe(probe, {
            format,
            durationInFrames,
          });
          run("ffmpeg", [
            "-nostdin",
            "-v",
            "error",
            "-xerror",
            "-i",
            final,
            "-map",
            "0:v:0",
            "-map",
            "0:a:0",
            "-f",
            "null",
            "-",
          ]);
          assert.equal(audioHash(final), referenceAudioHash);
          await save(join(target, name + "-ffprobe.json"), probe);
          const stillFrames = new Set([
            0,
            ...compiled.beats.flatMap((beat) => [
              beat.startFrame,
              Math.floor((beat.startFrame + beat.endFrame - 1) / 2),
              beat.endFrame - 1,
            ]),
            durationInFrames - 1,
          ]);
          for (const frame of [...stillFrames].sort((a, b) => a - b)) {
            run("ffmpeg", [
              "-nostdin",
              "-v",
              "error",
              "-n",
              "-i",
              final,
              "-vf",
              "select=eq(n\\," + frame + ")",
              "-frames:v",
              "1",
              join(target, name + "-frame-" + frame + ".png"),
            ]);
          }
          reports.push({
            name,
            video: final,
            sha256: sha(await readFile(final)),
            ...verified,
            decodedAudioHash: referenceAudioHash,
            propsSha256: sha(await readFile(props)),
            stillFrames: [...stillFrames].sort((a, b) => a - b),
          });
        }
        assert.equal(sha(await readFile(wav)), item.audioSha);
        assert.equal(sha(await readFile(captionsPath)), item.captionsSha);
        const record = {
          name: item.name,
          passed: true,
          sourceAudioSha256: item.audioSha,
          sourceCaptionsSha256: item.captionsSha,
          frames: item.frames,
          semantic,
          metrics: result.metrics,
          attempts: result.attempts,
          reports,
        };
        await save(join(target, "preview-report.json"), record);
        outcomes.push(record);
        console.log(serial(record));
      } catch (error) {
        const record = {
          name: item.name,
          passed: false,
          error: error instanceof Error ? error.message : "Unknown failure",
        };
        await save(join(target, "failure.json"), record);
        outcomes.push(record);
        console.error(serial(record));
      }
    }
    if (local) {
      const after = (await local.listModels()).find(
        (candidate) => candidate.name === model,
      );
      assert.equal(after?.digest, installed.digest);
    }
    const usage = session?.summary();
    await save(join(out, "qualification-report.json"), {
      provider: hosted ? "vercel-ai-gateway" : "ollama",
      qualificationMode: technicalV2 ? "technical-v2" : "v1",
      model: installed,
      usage,
      outcomes,
      newHostedRequests: usage?.requests ?? 0,
      productionDeployment: false,
      syntheticFallback: false,
      visualQualityApproved: false,
    });
    assert(
      outcomes.every((item) => item.passed) && !usage?.blocked,
      "Automatic preview blocked.",
    );
  } finally {
    session?.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
