import {
  bindChoreography,
  standardTechnicalArtworkRequired,
  executionStoryboardIssue,
  executionEligible,
  productionVisualIssue,
  isDocumentaryDuration,
  MODULAR_DOCUMENTARY_ENGINE,
  masteredRenderSupervisionMs,
  APPROVED_LOCAL_MODEL,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  isMixedAuthoredVisualPolicy,
  isTechnicalDocumentaryHostedModel,
  DOCUMENTARY_PACING_PROFILE_ID,
  AUTHORED_CACHE_DIRECTOR_VERSION,
  resolveAuthoredPacingProfile,
  QWEN_AUTHORED_PACING_PROFILE_ID,
} from "@framepilot/schemas";
import { randomUUID, createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { narrationProvider } from "./narration-provider.ts";
import { prepareQwenSpeech } from "./qwen-batch.ts";
import {
  parentSegmentSource,
  retainSuccessorCheckpoints,
} from "./successor-checkpoints.ts";
import {
  CaptionCheckpointError,
  restoreCaptionCheckpoints,
} from "./caption-checkpoints.ts";
import { reviewCaptionsWithAutomaticRecovery } from "./automatic-caption-recovery.ts";
import { recoverSegmentedSpeech } from "./segmented-speech-recovery.ts";
import { replaceRegeneratedScene } from "./regenerated-scene.ts";
import {
  planMeasuredChoreography,
  UnsupportedArchitectureArtworkError,
  AutomaticChoreographyError,
} from "./measured-choreography.ts";
import { runSupervised } from "./process-supervisor.ts";
import { renderProgressReader } from "./render-progress.ts";
import { partitionModularManifest } from "../../cli/src/modular-render.ts";
import { prepareAutomaticNarration } from "./automatic-narration-preparation.ts";
import { mkdir, writeFile, cp, rm, rename } from "node:fs/promises";
import {
  attemptPaths,
  prepareAttempt,
  verifyExport,
} from "./export-artifacts.ts";
import { resolve } from "node:path";
import {
  AiError,
  DraftGenerationError,
  OllamaProvider,
  type GenerationRequest,
  generateDraft,
  generateDocumentaryDraft,
  proposeScene,
  proposeNarrationRewrite,
} from "@framepilot/ai";
import {
  QwenSpeechProvider,
  QwenBatchFailure,
  WhisperCaptionProvider,
  LocalAssetStore,
  synthesizeScene,
  generateCaptionRecord,
  validateCaptionRecord,
  hasCaptionRecovery,
  type MeasuredCaptionInput,
  SpeechError,
  CaptionError,
} from "@framepilot/media";
import {
  compileAudioTimeline,
  compileBrandRenderPlan,
  TimelineError,
  type VerifiedSceneAudio,
} from "@framepilot/timeline";
import {
  COMPONENT_VERSION,
  validateNarratedManifest,
  validateUnboundNarratedTimeline,
} from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { brandCompositionInputs } from "@framepilot/video/brand-composition-contracts";
import {
  findWorkspaceRoot,
  loadRuntimeConfig,
  studioWhisperModel,
} from "@framepilot/runtime";
import {
  WorkflowService,
  WorkflowError,
  automaticStoryboardIssues,
} from "@framepilot/storage";
import { PermanentJobError, type Handlers } from "./worker.ts";
import { classifyShortDraftFailure } from "./short-draft-failure.ts";
import { hostedGeneration } from "./hosted-generation.ts";
import { hostedModularGeneration } from "./hosted-modular-generation.ts";
import { workflowRenderMode } from "./modular-render-route.ts";
import {
  preflightMicroDocumentary,
  runMicroDocumentary,
} from "./micro-documentary-generation.ts";
import {
  requiresCalibratedSpeech,
  preflightGenerationPacing,
  verifyCalibratedSpeech,
} from "./documentary-pacing.ts";
import {
  providerFingerprints,
  fileDigest,
  speechFingerprint,
  voicePreviewCacheKey,
  checkedVoicePreview,
  VOICE_SAMPLE_TEXT,
  speechCacheKey,
  captionCacheKey,
  checkedSpeech,
  checkedCaption,
} from "./artifact-cache.ts";

function assertAutomaticLocalInference(
  config: ReturnType<typeof loadRuntimeConfig>,
) {
  const origin = new URL(config.ollamaBaseUrl);
  if (
    config.ollamaAccess.allowRemote ||
    origin.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]", "host.docker.internal"].includes(
      origin.hostname,
    ) ||
    origin.port !== "11434"
  )
    throw new PermanentJobError(
      "Automatic private export requires the configured local Ollama endpoint.",
    );
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function classify(error: unknown): never {
  if (
    error instanceof WorkflowError ||
    error instanceof UnsupportedArchitectureArtworkError ||
    error instanceof TimelineError ||
    ((error instanceof AiError || error instanceof DraftGenerationError) &&
      error.code === "INVALID_REQUEST") ||
    (error instanceof SpeechError && error.code === "INVALID_REQUEST") ||
    (error instanceof CaptionError &&
      ["INVALID_INPUT", "STALE"].includes(error.code))
  )
    throw new PermanentJobError("Invalid workflow input or checkpoint.");
  throw error;
}
export function productionHandlers(service: WorkflowService): Handlers {
  const handlers: Handlers = {
    "regenerate-media": async ({ job, signal, progress }) => {
      try {
        if (job.input.kind !== "regenerate-media")
          throw new WorkflowError("Wrong regeneration job.");
        const {
          source,
          revision,
          provenance,
          generationResult,
          sourceRevisionId,
        } = await service.mediaRegenerationContext(job);
        const sceneId = job.input.sceneId;
        const entry = source.scenes.find((item) => item.scene.id === sceneId);
        if (!entry || !entry.audioAssetId)
          throw new WorkflowError("Missing scene audio.");
        const config = loadRuntimeConfig(),
          root = findWorkspaceRoot();
        const store = await LocalAssetStore.create(config.dataDir);
        const oldAsset = source.assets.find(
          (asset) => asset.id === entry.audioAssetId,
        );
        if (!oldAsset || oldAsset.kind !== "audio")
          throw new WorkflowError("Missing audio metadata.");
        let audio = oldAsset;
        const language = revision.brief.language;
        await progress(10);
        if (job.input.mode === "narration") {
          const pacingSource = {
            promptVersion: provenance.promptVersion,
            generationResult,
            sourceRevisionId,
          };
          const calibrated = requiresCalibratedSpeech(pacingSource);
          const authoredProfile = resolveAuthoredPacingProfile(pacingSource);
          const provider = narrationProvider(
            root,
            job.input.narrationSettings.voiceId,
            authoredProfile,
          );
          const settings = {
            ...job.input.narrationSettings,
            language,
            provider: provider.id,
          };
          if (calibrated)
            await verifyCalibratedSpeech(
              root,
              settings,
              signal,
              undefined,
              authoredProfile,
            );
          const speech = await synthesizeScene(provider, store, entry.scene, {
            ...job.input.narrationSettings,
            language,
            signal,
          });
          if (calibrated)
            await verifyCalibratedSpeech(
              root,
              settings,
              signal,
              undefined,
              authoredProfile,
            );
          audio = speech.asset;
        } else {
          const loaded = await store.read(audio.id);
          if (
            !isDeepStrictEqual(loaded.asset, audio) ||
            !(await service.matchesRegisteredAsset(audio))
          )
            throw new WorkflowError("Audio metadata conflict.");
        }
        signal.throwIfAborted();
        await progress(45);
        const caption = await generateCaptionRecord(
          new WhisperCaptionProvider({
            whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
            ffmpegPath: config.ffmpegPath,
            ...studioWhisperModel(root),
          }),
          store,
          {
            sceneId: entry.scene.id,
            narrationHash: hash(entry.scene.narration),
            transcript: entry.scene.narration,
            language,
            asset: audio,
          },
          signal,
        );
        const regenerated = replaceRegeneratedScene(
          source,
          entry.scene.id,
          audio,
          caption.cues,
          randomUUID(),
          job.input.mode,
        );
        let result = regenerated;
        if (entry.choreography?.origin === "creator") {
          if (
            !isDeepStrictEqual(
              entry.captions.map(({ id, text }) => ({ id, text })),
              caption.cues.map(({ id, text }) => ({ id, text })),
            )
          )
            throw new WorkflowError(
              "Regeneration changed creator cue anchors; preserve the current snapshot.",
            );
          result = bindChoreography(
            regenerated,
            sceneId,
            { cues: entry.choreography.cues },
            {
              origin: "creator",
              ...(entry.choreography.continuity
                ? { continuity: entry.choreography.continuity }
                : {}),
            },
          );
        } else if (
          entry.choreography ||
          entry.illustratedMotion ||
          entry.executionBinding
        ) {
          const mixedAuthored = isMixedAuthoredVisualPolicy(
            revision.brief.documentaryVisualPolicy,
          );
          if (entry.executionBinding && !mixedAuthored)
            assertAutomaticLocalInference(config);
          result = await planMeasuredChoreography(
            new OllamaProvider({
              baseUrl: config.ollamaBaseUrl,
              access: config.ollamaAccess,
              model: config.ollamaModel,
              timeoutMs: config.inferenceTimeoutMs,
            }),
            regenerated,
            signal,
            sceneId,
            {
              technicalContinuity: entry.choreography?.continuity ?? false,
              executionDirector: !!entry.executionBinding,
              executionRequired: !!entry.executionBinding,
              authoredOnly: mixedAuthored,
              authoredMixedCompositions: mixedAuthored,
            },
          );
        }
        if (
          isMixedAuthoredVisualPolicy(revision.brief.documentaryVisualPolicy)
        ) {
          const issue = productionVisualIssue(
            revision.brief,
            result.scenes,
            true,
          );
          if (issue) throw new WorkflowError(issue);
        }
        selectNarratedRender(result, "burned-in");
        signal.throwIfAborted();
        await progress(90);
        return service.mediaRegenerationCompletion(job, result);
      } catch (error) {
        if (error instanceof AutomaticChoreographyError)
          throw new PermanentJobError(
            "Automatic motion regeneration stopped: " + error.code,
          );
        classify(error);
      }
    },
    "voice-preview": async ({ job, signal, progress }) => {
      if (job.input.kind !== "voice-preview")
        throw new PermanentJobError("Invalid voice preview job.");
      const linked = await service.getWorkflowJob(job.id);
      if (!linked || !isDeepStrictEqual(linked.input, job.input))
        throw new PermanentJobError("Unlinked voice preview.");
      const root = findWorkspaceRoot();
      await progress(10);
      const previewState = await service.get(job.input.revisionId);
      const previewProfile = previewState.authoredPacingProfileId;
      const provider = narrationProvider(
        root,
        job.input.narrationSettings.voiceId,
        previewProfile,
        30000,
      );
      const previewSettings = {
        ...job.input.narrationSettings,
        provider: provider.id,
        language: previewState.revision.brief.language,
      };
      if (previewProfile)
        await verifyCalibratedSpeech(
          root,
          previewSettings,
          signal,
          undefined,
          previewProfile,
        );
      const key = voicePreviewCacheKey(
        job.input.narrationSettings,
        provider.id,
        await speechFingerprint(
          root,
          signal,
          job.input.narrationSettings.voiceId,
        ),
      );
      const store = await LocalAssetStore.create(loadRuntimeConfig().dataDir);
      let asset = await checkedVoicePreview(
        await service.cachedVoicePreview(job.input.projectId, key),
        store,
        provider.id,
      );
      const hit = !!asset && (await service.matchesRegisteredAsset(asset));
      if (!hit || !asset) {
        const sample = await provider.synthesize({
          text: VOICE_SAMPLE_TEXT,
          language: "en-us",
          ...job.input.narrationSettings,
          signal,
        });
        signal.throwIfAborted();
        const generated = await store.put(sample.bytes, sample.description);
        if (generated.kind !== "audio" || generated.mimeType !== "audio/wav")
          throw new PermanentJobError("Voice preview must be WAV audio.");
        asset = generated;
      }
      signal.throwIfAborted();
      await progress(90);
      console.log(
        JSON.stringify({
          event: "voice-preview.cache",
          jobId: job.id,
          cache: hit ? "hit" : "miss",
          assetId: asset.id,
        }),
      );
      if (previewProfile)
        await verifyCalibratedSpeech(
          root,
          previewSettings,
          signal,
          undefined,
          previewProfile,
        );
      return service.voicePreviewCompletion(job, asset, key);
    },
    "generate-storyboard": async ({
      job,
      signal,
      progress,
      beforeInference,
    }) => {
      let shortDraft = false;
      try {
        // Recovery publication jobs must never enter a fresh inference handler.
        if (
          job.input.kind === "generate-storyboard" &&
          job.input.generationSelection?.documentaryEngine ===
            MODULAR_DOCUMENTARY_ENGINE &&
          (await service.isModularRecoveryPublicationJob(job.id))
        )
          throw new PermanentJobError(
            "Recovery publication requires the dedicated offline operator.",
          );

        const { state, run } = await service.context(job);
        if (
          job.input.kind !== "generate-storyboard" ||
          state.revision.status !== "draft" ||
          state.revision.storyboard ||
          !isDeepStrictEqual(job.input.brief, state.revision.brief)
        )
          throw new WorkflowError("Draft differs from generation input.");
        const config = loadRuntimeConfig();
        if (job.input.automaticPrivateExport)
          assertAutomaticLocalInference(config);
        const technicalDocumentary =
          job.input.brief.documentaryVisualPolicy ===
          TECHNICAL_DOCUMENTARY_VISUAL_POLICY;
        if (technicalDocumentary) {
          if (
            !job.input.generationSelection ||
            (job.input.generationSelection.provider === "ollama"
              ? config.ollamaModel !== APPROVED_LOCAL_MODEL
              : !isTechnicalDocumentaryHostedModel(
                  job.input.generationSelection.model,
                )) ||
            job.input.generationSelection.documentaryEngine ||
            job.input.pacingProfileId !== DOCUMENTARY_PACING_PROFILE_ID ||
            job.input.automaticPrivateExport
          )
            throw new PermanentJobError(
              "Technical documentary requires approved calibrated section generation.",
            );
          if (job.input.generationSelection.provider === "ollama")
            assertAutomaticLocalInference(config);
        }
        await progress(5);
        if (
          job.input.generationSelection?.documentaryEngine ===
          MODULAR_DOCUMENTARY_ENGINE
        )
          return await hostedModularGeneration(
            service,
            job,
            signal,
            progress,
            config,
          );
        if (job.input.generationSelection?.documentaryEngine)
          preflightMicroDocumentary(job);
        if (job.input.generationSelection?.provider === "vercel-ai-gateway")
          return await hostedGeneration(
            service,
            job,
            signal,
            progress,
            config,
            beforeInference,
          );
        await preflightGenerationPacing(
          findWorkspaceRoot(),
          job.input.brief,
          job.input.pacingProfileId,
          signal,
        );
        const provider = new OllamaProvider({
          baseUrl: config.ollamaBaseUrl,
          access: config.ollamaAccess,
          model: config.ollamaModel,
          timeoutMs: config.inferenceTimeoutMs,
          discoveryTimeoutMs: config.diagnosticTimeoutMs,
        });
        if (job.input.generationSelection?.documentaryEngine) {
          const model = (await provider.listModels(signal)).find(
            (entry) => entry.name === config.ollamaModel,
          );
          if (!model?.digest || !/^[a-f0-9]{64}$/.test(model.digest))
            throw new PermanentJobError(
              "Micro documentary requires a verified local model digest.",
            );
          const draft = await runMicroDocumentary(
            service,
            job,
            provider,
            {
              provider: "ollama",
              model: model.name,
              digest: model.digest,
            },
            signal,
            progress,
            {
              generationResult: run.generation_result,
              version: run.generation_version,
            },
          );
          signal.throwIfAborted();
          await progress(90);
          return service.generationCompletion(
            job,
            draft.storyboard,
            {
              model: model.name,
              promptVersion: draft.promptVersion,
            },
            draft,
          );
        }
        const executionPlanning =
          technicalDocumentary ||
          (process.env.FRAMEPILOT_EXECUTION_DIRECTOR === "1" &&
            standardTechnicalArtworkRequired(job.input.brief) &&
            !isDocumentaryDuration(job.input.brief.targetDurationSec));
        if (executionPlanning) assertAutomaticLocalInference(config);
        const mechanismFirstCache =
          process.env.FRAMEPILOT_MECHANISM_FIRST_REVIEW === "1";
        if (
          mechanismFirstCache &&
          (!executionPlanning ||
            !job.input.automaticPrivateExport ||
            config.ollamaModel !== APPROVED_LOCAL_MODEL ||
            !/\bcache[- ]aside\b/i.test(job.input.brief.topic) ||
            !["en", "en-us"].includes(job.input.brief.language.toLowerCase()) ||
            job.input.brief.targetDurationSec < 30 ||
            job.input.brief.targetDurationSec > 90)
        )
          throw new PermanentJobError(
            "Mechanism-first review requires a fresh local English cache-aside Fast project.",
          );
        const options = {
          model: config.ollamaModel,
          signal,
          executionPlanning,
          ...(mechanismFirstCache
            ? { mechanismFirstCache: true, mechanismFirstAutoPacing: true }
            : {}),
          requireExecutionExample:
            !technicalDocumentary &&
            executionPlanning &&
            process.env.FRAMEPILOT_REQUIRE_EXECUTION_EXAMPLE === "1",
        };
        const checkpoint = run.generation_result;
        const resume =
          checkpoint &&
          typeof checkpoint === "object" &&
          "kind" in checkpoint &&
          checkpoint.kind === "documentary-checkpoint" &&
          "editVersion" in checkpoint &&
          checkpoint.editVersion === run.generation_version &&
          "data" in checkpoint
            ? checkpoint.data
            : undefined;
        // A hosted checkpoint is evidence only and cannot be resumed locally.
        const localResume =
          resume &&
          typeof resume === "object" &&
          "hostedIdentity" in resume &&
          resume.hostedIdentity !== undefined
            ? undefined
            : resume;
        if (technicalDocumentary && resume && localResume === undefined)
          throw new PermanentJobError(
            "Hosted technical checkpoint cannot be replaced with a local run.",
          );
        shortDraft = !isDocumentaryDuration(job.input.brief.targetDurationSec);
        if (job.input.automaticPrivateExport) {
          const draft = await generateDraft(provider, job.input.brief, {
            ...options,
            automaticPrivateProduction: true,
            onAttemptRejected: (rejection) =>
              console.error(
                JSON.stringify({
                  event: "generation.attempt.rejected",
                  jobId: job.id,
                  jobAttempt: job.attempt,
                  ...rejection,
                }),
              ),
          });
          signal.throwIfAborted();
          const prepared =
            automaticStoryboardIssues(draft.storyboard, job.input.brief)
              .length === 0
              ? await prepareAutomaticNarration(
                  service,
                  job,
                  provider,
                  draft,
                  config,
                  signal,
                  progress,
                )
              : undefined;
          signal.throwIfAborted();
          await progress(90);
          return service.generationCompletion(
            job,
            prepared?.storyboard ?? draft.storyboard,
            {
              model: draft.generation.storyboard.model,
              promptVersion: draft.promptVersion,
            },
            prepared?.result ?? draft,
            prepared?.preparation,
          );
        }
        const draft = !shortDraft
          ? await generateDocumentaryDraft(provider, job.input.brief, {
              ...options,
              resume: localResume,
              pacingProfileId: job.input.pacingProfileId,
              onSectionAttemptRejected: (section, rejection) => {
                console.error(
                  JSON.stringify({
                    event: "documentary.attempt.rejected",
                    jobId: job.id,
                    section,
                    ...rejection,
                  }),
                );
              },
              onCheckpoint: async (value) => {
                await service.saveDocumentaryCheckpoint(job, value);
                console.log(
                  JSON.stringify({
                    event: "documentary.checkpoint.saved",
                    jobId: job.id,
                    completedSections: value.sections.length,
                    plannedSections: value.outline.sections.length,
                  }),
                );
                await progress(
                  5 +
                    Math.floor(
                      (value.sections.length / value.outline.sections.length) *
                        80,
                    ),
                );
              },
            })
          : await generateDraft(provider, job.input.brief, {
              ...options,
              onAttemptRejected: (rejection) => {
                console.error(
                  JSON.stringify({
                    event: "generation.attempt.rejected",
                    jobId: job.id,
                    jobAttempt: job.attempt,
                    ...rejection,
                  }),
                );
              },
            });
        signal.throwIfAborted();
        await progress(90);
        return service.generationCompletion(
          job,
          draft.storyboard,
          {
            model: draft.generation.storyboard.model,
            promptVersion: draft.promptVersion,
          },
          draft,
        );
      } catch (error) {
        if (error instanceof DraftGenerationError) {
          console.error(
            JSON.stringify({
              event: "generation.failed",
              jobId: job.id,
              jobAttempt: job.attempt,
              stage: error.stage,
              stageAttempts: error.attempts,
              code: error.code,
              ...(job.input.kind === "generate-storyboard" &&
              isDocumentaryDuration(job.input.brief.targetDurationSec) &&
              ["SCHEMA_INVALID", "INVALID_JSON"].includes(error.code)
                ? { detail: error.message.slice(0, 500) }
                : {}),
            }),
          );
        }
        if (
          job.input.kind === "generate-storyboard" &&
          isDocumentaryDuration(job.input.brief.targetDurationSec) &&
          !(error instanceof DraftGenerationError)
        ) {
          console.error(
            JSON.stringify({
              event: "documentary.generation.failed",
              jobId: job.id,
              errorType: error instanceof Error ? error.name : "Unknown",
              ...(error instanceof AiError
                ? { code: error.code, detail: error.message.slice(0, 500) }
                : error instanceof WorkflowError
                  ? { detail: error.message.slice(0, 500) }
                  : {}),
            }),
          );
        }
        if (
          shortDraft &&
          error instanceof DraftGenerationError &&
          ["SCHEMA_INVALID", "INVALID_JSON"].includes(error.code)
        )
          classifyShortDraftFailure(error);
        classify(error);
      }
    },
    "regenerate-scene": async ({ job, signal, progress }) => {
      let phase = "context";
      try {
        if (job.input.kind !== "regenerate-scene")
          throw new WorkflowError("Wrong scene proposal job.");
        const source = await service.sceneProposalContext(job);
        phase = "configuration";
        const config = loadRuntimeConfig();
        await progress(5);
        const provider = new OllamaProvider({
          baseUrl: config.ollamaBaseUrl,
          access: config.ollamaAccess,
          model: config.ollamaModel,
          timeoutMs: config.inferenceTimeoutMs,
          discoveryTimeoutMs: config.diagnosticTimeoutMs,
        });
        const input = job.input;
        const context = {
          brief: source.revision.brief,
          storyboard: source.storyboard,
          sceneId: input.sceneId,
        };
        const options = { model: config.ollamaModel, signal };
        const correction = input.correction;
        phase = "inference";
        const proposal = correction
          ? await (async () => {
              if (!source.measuredAudioMs)
                throw new WorkflowError("Narration correction source changed.");
              const result = await proposeNarrationRewrite(
                provider,
                {
                  ...context,
                  measuredAudioMs: source.measuredAudioMs,
                  targetWords: correction.targetWords,
                },
                {
                  ...options,
                  onAttempt: (event) =>
                    console.log(
                      JSON.stringify({
                        event: "narration.rewrite.attempt",
                        jobId: job.id,
                        revisionId: input.revisionId,
                        sceneId: input.sceneId,
                        ...event,
                      }),
                    ),
                },
              );
              // Persist only the stable review contract, not extra AI fields.
              return {
                original: result.original,
                proposed: result.proposed,
                model: result.model,
                promptVersion: result.promptVersion,
                attempts: result.attempts,
                correction,
              };
            })()
          : await proposeScene(
              provider,
              { ...context, instructions: input.instructions },
              options,
            );
        phase = "proposal-validation";
        await progress(90);
        const publish = service.sceneProposalCompletion(job, proposal);
        return async (client, completed) => {
          try {
            await publish(client, completed);
          } catch (error) {
            console.error(
              JSON.stringify({
                event: "scene.proposal.failed",
                jobId: job.id,
                revisionId: job.input.revisionId,
                phase: "publication",
                category:
                  error instanceof WorkflowError ? "workflow" : "unexpected",
              }),
            );
            throw error;
          }
        };
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "scene.proposal.failed",
            jobId: job.id,
            revisionId: job.input.revisionId,
            phase,
            category:
              error instanceof AiError
                ? "ai"
                : error instanceof WorkflowError
                  ? "workflow"
                  : "unexpected",
            code: error instanceof AiError ? error.code : undefined,
            ...(error instanceof QwenBatchFailure
              ? {
                  qwenReason: error.reason,
                  completedPrefix: error.completed.length,
                }
              : {}),
            aborted: signal.aborted,
          }),
        );
        classify(error);
      }
    },
    "prepare-media": async ({ job, signal, progress, beforeInference }) => {
      let phase = "context";
      let sceneIndex: number | undefined;
      try {
        if (
          job.input.kind !== "prepare-media" &&
          job.input.kind !== "prepare-brand-media"
        )
          throw new WorkflowError("Wrong media job.");
        const settings = job.input.narrationSettings ?? {
          voiceId: "af_sarah",
          speed: 1,
        };
        const { state, theme, run } = await service.context(job);
        if (
          job.input.kind === "prepare-media" &&
          job.input.automaticPrivateExport
        )
          assertAutomaticLocalInference(loadRuntimeConfig());
        const binding = await service.getBrandPreset(job.input.revisionId);
        if (
          job.input.kind === "prepare-brand-media"
            ? !binding ||
              binding.preset.theme.id !== job.input.presetId ||
              binding.preset.revision !== job.input.presetVersion ||
              binding.sha256 !== job.input.presetSha256
            : !!binding
        )
          throw new WorkflowError("Media job brand binding mismatch.");
        const board = state.revision.storyboard,
          brief = state.revision.brief;
        if (
          state.revision.status !== "approved" ||
          !board ||
          board.scenes.some((scene) => !scene.narration.trim())
        )
          throw new WorkflowError("Approved narrated storyboard required.");
        const mixedAuthored = isMixedAuthoredVisualPolicy(
          brief.documentaryVisualPolicy,
        );
        const requireStandardArtwork = standardTechnicalArtworkRequired(
          brief,
          board.scenes.map((scene) => scene.narration).join(" "),
        );
        const visualIssue =
          requireStandardArtwork ||
          mixedAuthored ||
          (job.input.kind === "prepare-media" &&
            job.input.automaticPrivateExport)
            ? productionVisualIssue(
                brief,
                board.scenes.map((scene) => ({ scene })),
              )
            : undefined;
        if (visualIssue) throw new WorkflowError(visualIssue);
        const authoredReview =
          process.env.FRAMEPILOT_MECHANISM_FIRST_REVIEW === "1";
        if (
          authoredReview &&
          (job.input.kind !== "prepare-media" ||
            !job.input.automaticPrivateExport ||
            board.scenes.filter(
              (scene) => scene.type === "diagram" && scene.cacheExample,
            ).length !== 1 ||
            board.scenes.some(
              (scene) =>
                scene.type !== "diagram" ||
                (!scene.cacheExample && scene.visualIntent !== "conceptual-v1"),
            ))
        )
          throw new PermanentJobError(
            "Mechanism-first review requires the exact authored conceptual/execution storyboard.",
          );
        const requireExecutionExample =
          !mixedAuthored &&
          brief.documentaryVisualPolicy !==
            TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
          process.env.FRAMEPILOT_EXECUTION_DIRECTOR === "1" &&
          process.env.FRAMEPILOT_REQUIRE_EXECUTION_EXAMPLE === "1" &&
          requireStandardArtwork;
        if (requireExecutionExample) {
          const issue = executionStoryboardIssue(board.scenes);
          if (issue) throw new PermanentJobError(issue);
        }
        const root = findWorkspaceRoot(),
          config = loadRuntimeConfig();
        const technicalDocumentary =
          brief.documentaryVisualPolicy === TECHNICAL_DOCUMENTARY_VISUAL_POLICY;
        if (technicalDocumentary) {
          if (config.ollamaModel !== APPROVED_LOCAL_MODEL)
            throw new PermanentJobError(
              "Technical documentary media requires the approved local model.",
            );
          assertAutomaticLocalInference(config);
        }
        phase = "pacing-profile";
        const pacingSource = {
          promptVersion: state.provenance.promptVersion,
          generationResult: run.generation_result,
          sourceRevisionId: run.source_revision_id,
        };
        const calibrated = requiresCalibratedSpeech(pacingSource);
        const authoredProfile = resolveAuthoredPacingProfile(pacingSource);
        const speechProvider = narrationProvider(
          root,
          settings.voiceId,
          authoredProfile,
        );
        const speechSettings = {
          ...settings,
          language: brief.language,
          provider: speechProvider.id,
        };
        if ((technicalDocumentary || mixedAuthored) && !calibrated)
          throw new PermanentJobError(
            "Technical documentary pacing provenance is missing.",
          );
        if (calibrated)
          await verifyCalibratedSpeech(
            root,
            speechSettings,
            signal,
            undefined,
            authoredProfile,
          );
        const store = await LocalAssetStore.create(config.dataDir);
        const captionProvider = new WhisperCaptionProvider({
          whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
          ffmpegPath: config.ffmpegPath,
          ...studioWhisperModel(root),
        });
        phase = "fingerprints";
        const fingerprints = await providerFingerprints(
          root,
          config.ffmpegPath,
          process.env.WHISPER_PATH ?? "whisper-cli",
          signal,
          studioWhisperModel(root).modelPath,
          settings.voiceId,
        );
        const recoveringCaptions = await hasCaptionRecovery(
          config.dataDir,
          job.input.revisionId,
        );
        // Same-settings retries retain authoritative revision rows. Complete
        // candidates remain usable after a resource-policy fingerprint change.
        // Never relabel them with the current runtime cache key.
        const retainedComplete =
          job.input.kind === "prepare-media" &&
          !job.input.automaticPrivateExport &&
          (await service.get(job.input.revisionId)).preparedScenes ===
            board.scenes.length;
        const restoreRetained = recoveringCaptions || retainedComplete;
        const successorInputs =
          !restoreRetained &&
          speechProvider instanceof QwenSpeechProvider &&
          authoredProfile === QWEN_AUTHORED_PACING_PROFILE_ID &&
          run.source_revision_id
            ? await retainSuccessorCheckpoints(
                service,
                job,
                run.source_revision_id,
                board.scenes,
                store,
                {
                  language: brief.language,
                  voiceId: settings.voiceId,
                  speed: settings.speed,
                  speechProvider: speechProvider.id,
                  captionProvider: captionProvider.id,
                  signal,
                  authoredReview: authoredReview || mixedAuthored,
                },
              )
            : new Map<string, MeasuredCaptionInput>();
        for (const input of successorInputs.values())
          console.log(
            JSON.stringify({
              event: "media.successor.checkpoint-retained",
              revisionId: job.input.revisionId,
              sourceRevisionId: run.source_revision_id,
              sceneId: input.scene.id,
              audioAssetId: input.source.asset.id,
              audioSha256: input.source.asset.sha256,
            }),
          );
        if (!restoreRetained && speechProvider instanceof QwenSpeechProvider) {
          phase = "qwen-speech-batches";
          await prepareQwenSpeech(
            speechProvider,
            store,
            service,
            job,
            board.scenes,
            {
              ...settings,
              language: brief.language,
              signal,
              beforeInference,
            },
            fingerprints.speech,
            progress,
            new Set(successorInputs.keys()),
          );
        }
        let inputs: MeasuredCaptionInput[] = [];
        if (restoreRetained) {
          phase = "caption-recovery-checkpoints";
          inputs = await restoreCaptionCheckpoints(
            service,
            job,
            board.scenes,
            store,
            {
              dataDir: config.dataDir,
              language: brief.language,
              voiceId: settings.voiceId,
              speed: settings.speed,
              speechProvider: speechProvider.id,
              captionProvider: captionProvider.id,
              fingerprints,
              signal,
              retainedOnly: !recoveringCaptions,
            },
          );
          for (const input of inputs)
            console.log(
              JSON.stringify({
                event: "media.caption.checkpoint-restored",
                revisionId: job.input.revisionId,
                sceneId: input.scene.id,
                audioAssetId: input.source.asset.id,
                audioSha256: input.source.asset.sha256,
              }),
            );
          await progress(90);
        }
        for (const [i, scene] of (restoreRetained
          ? []
          : board.scenes
        ).entries()) {
          sceneIndex = i + 1;
          const inherited = successorInputs.get(scene.id);
          if (inherited) {
            signal.throwIfAborted();
            inputs.push(inherited);
            await progress(
              40 + Math.floor(((i + 1) * 50) / board.scenes.length),
            );
            continue;
          }
          phase = "speech-cache";
          signal.throwIfAborted();
          const voiceId = settings.voiceId,
            speed = settings.speed,
            language = brief.language;
          const speechKey = speechCacheKey({
            sceneId: scene.id,
            narration: scene.narration,
            language,
            voiceId,
            speed,
            provider: speechProvider.id,
            fingerprint: fingerprints.speech,
          });
          let speech = await service.cached(
            job.input.projectId,
            "speech",
            speechKey,
          );
          let source = await checkedSpeech(
            speech,
            scene,
            language,
            speechProvider.id,
            voiceId,
            speed,
            store,
          );
          const speechHit =
            !!source && (await service.matchesRegisteredAsset(source.asset));
          if (!speechHit) {
            if (speechProvider instanceof QwenSpeechProvider)
              throw new WorkflowError(
                "Qwen speech checkpoint is missing or changed.",
              );
            phase = "speech-synthesis";
            await beforeInference?.();
            speech = await synthesizeScene(speechProvider, store, scene, {
              language,
              voiceId,
              speed,
              signal,
            });
            phase = "speech-validation";
            source = await checkedSpeech(
              speech,
              scene,
              language,
              speechProvider.id,
              voiceId,
              speed,
              store,
            );
          }
          if (!source)
            throw new WorkflowError("Generated narration failed validation.");
          phase = "speech-checkpoint";
          await service.checkpoint(job, scene.id, speech, null, source.asset, {
            speech: speechKey,
          });
          phase = "caption-cache";
          const captionKey = captionCacheKey({
            sceneId: scene.id,
            narration: scene.narration,
            language,
            audioId: source.asset.id,
            audioSha256: source.asset.sha256,
            durationMs: source.asset.durationMs,
            provider: captionProvider.id,
            fingerprint: fingerprints.caption,
          });
          let caption = checkedCaption(
            await service.cached(job.input.projectId, "caption", captionKey),
            source,
            captionProvider.id,
          );
          const captionHit = !!caption;
          if (!caption) {
            phase = "caption-alignment";
            await beforeInference?.();
            caption = await generateCaptionRecord(
              captionProvider,
              store,
              source,
              signal,
            );
          }
          phase = "caption-validation";
          const validated = validateCaptionRecord(caption, source);
          phase = "caption-checkpoint";
          await service.checkpoint(
            job,
            scene.id,
            speech,
            validated,
            source.asset,
            { speech: speechKey, caption: captionKey },
          );
          console.log(
            JSON.stringify({
              event: "media.cache",
              revisionId: job.input.revisionId,
              sceneId: scene.id,
              speech: speechHit ? "hit" : "miss",
              caption: captionHit ? "hit" : "miss",
              audioAssetId: source.asset.id,
            }),
          );
          inputs.push({ scene, sceneIndex: i + 1, source, record: validated });
          phase = "progress";
          await progress(
            speechProvider instanceof QwenSpeechProvider
              ? 40 + Math.floor(((i + 1) * 50) / board.scenes.length)
              : Math.floor(((i + 1) * 90) / board.scenes.length),
          );
        }
        // Every raw record is persisted before reconciliation or binding.
        // Collect deterministic alignment holds in one pass so retries never
        // get stuck recreating the same first failing scene.
        sceneIndex = undefined;
        phase = "caption-review";
        signal.throwIfAborted();
        const alternateModels = new Map<
          string,
          { provider: WhisperCaptionProvider; modelSha256: string } | undefined
        >();
        const reviewed = await reviewCaptionsWithAutomaticRecovery(
          inputs,
          authoredReview || mixedAuthored,
          {
            dataDir: config.dataDir,
            revisionId: job.input.revisionId,
            store,
            signal,
            beforeInference,
            ...(job.input.kind === "prepare-media" &&
            !job.input.automaticPrivateExport &&
            !recoveringCaptions &&
            authoredProfile
              ? speechProvider instanceof QwenSpeechProvider
                ? {
                    segmented: async (input, alternate) => {
                      const result = await recoverSegmentedSpeech(input, {
                        parent:
                          run.source_revision_id &&
                          authoredProfile === QWEN_AUTHORED_PACING_PROFILE_ID
                            ? await parentSegmentSource(
                                service,
                                job,
                                run.source_revision_id,
                                input.scene.id,
                                store,
                                {
                                  language: brief.language,
                                  voiceId: settings.voiceId,
                                  speed: settings.speed,
                                  speechProvider: speechProvider.id,
                                  captionProvider: captionProvider.id,
                                  signal,
                                },
                              )
                            : undefined,
                        dataDir: config.dataDir,
                        revisionId: job.input.revisionId,
                        store,
                        provider: speechProvider,
                        primary: captionProvider,
                        alternate: alternate.provider,
                        settings: {
                          ...settings,
                          language: brief.language,
                          signal,
                        },
                        fingerprints: {
                          ...fingerprints,
                          alternate: alternate.modelSha256,
                        },
                        signal,
                        beforeInference,
                      });
                      if (!result) return undefined;
                      return {
                        ...result,
                        commit: async () => {
                          await service.checkpoint(
                            job,
                            input.scene.id,
                            result.speech,
                            result.input.record,
                            result.input.source.asset,
                          );
                        },
                      };
                    },
                  }
                : {
                    regenerate: async (input, alternate) => {
                      // Same exact approved text, voice, provider and pace.
                      // No rewriting, billing, or changes to other scenes.
                      const speech = await synthesizeScene(
                        speechProvider,
                        store,
                        input.scene,
                        {
                          ...settings,
                          language: brief.language,
                          signal,
                        },
                      );
                      const source = await checkedSpeech(
                        speech,
                        input.scene,
                        brief.language,
                        speechProvider.id,
                        settings.voiceId,
                        settings.speed,
                        store,
                      );
                      if (!source)
                        throw new WorkflowError(
                          "Fresh narration failed validation.",
                        );
                      await beforeInference?.();
                      const record = await generateCaptionRecord(
                        captionProvider,
                        store,
                        source,
                        signal,
                      );
                      await beforeInference?.();
                      const independent = await generateCaptionRecord(
                        alternate,
                        store,
                        source,
                        signal,
                      );
                      return {
                        input: { ...input, source, record },
                        independent,
                        speech: {
                          record: speech,
                          runtimeSha256: fingerprints.speech,
                          captionFingerprint: fingerprints.caption,
                        },
                        commit: async () => {
                          await service.checkpoint(
                            job,
                            input.scene.id,
                            speech,
                            record,
                            source.asset,
                          );
                        },
                      };
                    },
                  }
              : {}),
            alternate: async (primary) => {
              if (alternateModels.has(primary))
                return alternateModels.get(primary);
              const modelVariant =
                primary === "whisper-cpp-base.en" ? "small.en" : "base.en";
              const modelPath = resolve(
                root,
                "models",
                "whisper",
                "ggml-" + modelVariant + ".bin",
              );
              const expected =
                modelVariant === "small.en"
                  ? "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d"
                  : "a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002";
              const digest = await fileDigest(modelPath, signal).catch(
                () => undefined,
              );
              signal.throwIfAborted();
              if (digest !== expected) {
                alternateModels.set(primary, undefined);
                console.log(
                  JSON.stringify({
                    event: "media.caption.alternate-unavailable",
                    modelVariant,
                  }),
                );
                return undefined;
              }
              const alternate = {
                provider: new WhisperCaptionProvider({
                  whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
                  ffmpegPath: config.ffmpegPath,
                  modelPath,
                  modelVariant,
                }),
                modelSha256: digest,
              };
              alternateModels.set(primary, alternate);
              return alternate;
            },
          },
        );
        const issues = reviewed.flatMap(({ result }) =>
          result.status === "held" ? [result.issue] : [],
        );
        if (issues.length) {
          console.error(
            JSON.stringify({
              event: "media.caption.review-required",
              revisionId: job.input.revisionId,
              jobId: job.id,
              preparedScenes: inputs.length,
              issues: issues.map(({ sceneId, sceneIndex, phase, reason }) => ({
                sceneId,
                sceneIndex,
                phase,
                reason,
              })),
            }),
          );
          throw new PermanentJobError(
            "Caption review required for " + issues.length + " scene(s).",
          );
        }
        const sources: VerifiedSceneAudio[] = reviewed.map(
          ({ input, result }, i) => {
            if (result.status === "held")
              throw new Error("Unresolved caption review.");
            const { reconciliation, cues, groupedCaptionTails, manualReview } =
              result;
            if (manualReview)
              console.log(
                JSON.stringify({
                  event: "media.caption.owner-verified",
                  revisionId: job.input.revisionId,
                  sceneId: input.scene.id,
                  audioAssetId: manualReview.audioAssetId,
                  rawSha256: manualReview.rawSha256,
                  correctedSha256: hash(JSON.stringify(cues)),
                  reviewedAt: manualReview.reviewedAt,
                }),
              );
            if (reconciliation)
              console.log(
                JSON.stringify({
                  event: "media.caption.reconciled",
                  revisionId: job.input.revisionId,
                  sceneId: input.scene.id,
                  rawSha256: hash(JSON.stringify(reconciliation.raw)),
                  correctedSha256: hash(
                    JSON.stringify(reconciliation.corrected),
                  ),
                  changes: reconciliation.changes.length,
                  timingChanged: false,
                  groupedCaptionTails,
                  displayCueGroupingChanged: groupedCaptionTails > 0,
                  reviewRequired: true,
                }),
              );
            return {
              sceneId: input.scene.id,
              asset: input.source.asset,
              captions: cues,
              pauseAfterMs: i === board.scenes.length - 1 ? 0 : 250,
            };
          },
        );
        phase = "timeline";
        const manifest = validateUnboundNarratedTimeline(
          compileAudioTimeline(board, theme, sources, {
            manifestId: randomUUID(),
            projectId: job.input.projectId,
            revisionId: job.input.revisionId,
            componentVersion: COMPONENT_VERSION,
            seed: 42,
            ...(job.input.kind === "prepare-media" &&
            !job.input.automaticPrivateExport &&
            authoredProfile !== undefined &&
            !binding
              ? { closingHold: "one-second-v1" as const }
              : {}),
          }),
          "burned-in",
        );
        phase = "choreography";
        const compactLocal =
          job.input.kind === "prepare-media" &&
          job.input.automaticPrivateExport === true;
        const executionDirector =
          technicalDocumentary ||
          (process.env.FRAMEPILOT_EXECUTION_DIRECTOR === "1" &&
            (requireStandardArtwork ||
              brief.visualSources?.includes("technical-artwork") === true));
        if (executionDirector) assertAutomaticLocalInference(config);
        if (
          requireExecutionExample &&
          !manifest.scenes.some((entry) => executionEligible(manifest, entry))
        )
          throw new PermanentJobError(
            "No measured scene is eligible for the requested execution example.",
          );
        const authoredOnly =
          mixedAuthored ||
          board.scenes.every(
            (scene) =>
              scene.type === "diagram" &&
              !!(
                scene.authoredMotion ||
                scene.queueExample ||
                scene.cacheExample
              ),
          );
        class MediaResourceAwareOllama extends OllamaProvider {
          override async generate<T>(request: GenerationRequest<T>) {
            if (authoredOnly)
              throw new PermanentJobError(
                "Fully authored motion must not request generative inference.",
              );
            await beforeInference?.();
            request.signal?.throwIfAborted();
            return super.generate(request);
          }
        }
        let completedMotion = 0;
        let reportedMotionProgress = 90;
        const resolved = await planMeasuredChoreography(
          new MediaResourceAwareOllama({
            baseUrl: config.ollamaBaseUrl,
            access: config.ollamaAccess,
            model: config.ollamaModel,
            timeoutMs: config.inferenceTimeoutMs,
          }),
          manifest,
          signal,
          undefined,
          {
            compactLocal,
            requireStandardArtwork,
            executionDirector: executionDirector || authoredOnly,
            authoredOnly,
            authoredMixedCompositions: mixedAuthored,
            onSceneCompleted: async () => {
              completedMotion++;
              const next =
                90 + Math.floor((9 * completedMotion) / board.scenes.length);
              if (next > reportedMotionProgress) {
                await progress(next);
                reportedMotionProgress = next;
              }
            },
            ...(compactLocal || executionDirector
              ? {
                  onScene: (event) =>
                    console.log(
                      JSON.stringify({
                        event: "media.choreography.scene",
                        jobId: job.id,
                        revisionId: job.input.revisionId,
                        attempt: job.attempt,
                        ...event,
                      }),
                    ),
                }
              : {}),
          },
        );
        signal.throwIfAborted();
        if (
          requireExecutionExample &&
          !resolved.scenes.some((entry) => entry.executionBinding)
        )
          throw new PermanentJobError(
            "No model-selected execution binding; qualification stopped before rendering.",
          );
        if (authoredReview) {
          const selected = resolved.scenes.filter(
            (entry) => entry.executionBinding,
          );
          if (
            selected.length !== 1 ||
            selected[0]!.executionBinding?.promptVersion !==
              AUTHORED_CACHE_DIRECTOR_VERSION ||
            resolved.scenes.some(
              (entry) =>
                entry.scene.type === "diagram" &&
                entry.scene.visualIntent === "conceptual-v1" &&
                (!entry.choreography ||
                  entry.choreography.continuity ||
                  entry.choreography.objectAnimation.plan.events.some(
                    (event) => event.type !== "highlight",
                  )),
            )
          )
            throw new PermanentJobError(
              "Mechanism-first review requires one authored execution binding and conceptual-only highlights.",
            );
        }
        phase = "pacing-profile-final";
        if (calibrated)
          await verifyCalibratedSpeech(
            root,
            speechSettings,
            signal,
            undefined,
            authoredProfile,
          );
        phase = "publication-setup";
        validateNarratedManifest(resolved, "burned-in");
        if (mixedAuthored) {
          const issue = productionVisualIssue(brief, resolved.scenes, true);
          if (issue) throw new WorkflowError(issue);
        }
        if (job.input.kind === "prepare-brand-media") {
          if (!binding) throw new WorkflowError("Missing brand binding.");
          const plan = compileBrandRenderPlan(resolved, binding.preset);
          brandCompositionInputs(plan, "burned-in");
          brandCompositionInputs(plan, "sidecar");
          return service.brandMediaCompletion(job, plan);
        }
        return service.mediaCompletion(job, resolved);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "media.failed",
            jobId: job.id,
            revisionId: job.input.revisionId,
            attempt: job.attempt,
            sceneIndex,
            phase,
            category:
              error instanceof CaptionCheckpointError
                ? "caption-checkpoint"
                : error instanceof PermanentJobError
                  ? "permanent"
                  : error instanceof SpeechError
                    ? "speech"
                    : error instanceof CaptionError
                      ? "caption"
                      : error instanceof TimelineError
                        ? "timeline"
                        : error instanceof WorkflowError
                          ? "workflow"
                          : error instanceof UnsupportedArchitectureArtworkError
                            ? "artwork"
                            : error instanceof AiError
                              ? "ai"
                              : "unexpected",
            code:
              error instanceof CaptionCheckpointError ||
              error instanceof SpeechError ||
              error instanceof CaptionError ||
              error instanceof AiError ||
              error instanceof UnsupportedArchitectureArtworkError
                ? error.code
                : undefined,
            ...(error instanceof CaptionCheckpointError
              ? { sceneId: error.sceneId }
              : {}),
            ...(error instanceof UnsupportedArchitectureArtworkError ||
            error instanceof AutomaticChoreographyError
              ? { sceneId: error.sceneId }
              : {}),
            ...(error instanceof QwenBatchFailure
              ? {
                  qwenReason: error.reason,
                  completedPrefix: error.completed.length,
                }
              : {}),
            aborted: signal.aborted,
          }),
        );
        if (error instanceof AutomaticChoreographyError)
          throw new PermanentJobError(
            "Automatic choreography stopped: " + error.code,
          );
        classify(error);
      }
    },
    render: async ({ job, signal, progress }) => {
      let directory: string | undefined;
      try {
        const { state, run } = await service.context(job);
        if (job.input.kind === "render" && job.input.automaticPrivateExport)
          assertAutomaticLocalInference(loadRuntimeConfig());
        const snapshot = await service.lifecycle.manifestForJob(job.id);
        const { manifest } = selectNarratedRender(
          snapshot.manifest,
          "burned-in",
        );
        const visualIssue =
          isMixedAuthoredVisualPolicy(
            state.revision.brief.documentaryVisualPolicy,
          ) ||
          standardTechnicalArtworkRequired(
            state.revision.brief,
            manifest.scenes.map((entry) => entry.scene.narration).join(" "),
          ) ||
          (job.input.kind === "render" && job.input.automaticPrivateExport)
            ? productionVisualIssue(state.revision.brief, manifest.scenes, true)
            : undefined;
        if (visualIssue) throw new WorkflowError(visualIssue);
        const mode = workflowRenderMode(
          {
            promptVersion: state.provenance.promptVersion,
            generationResult: run.generation_result,
            sourceRevisionId: run.source_revision_id,
          },
          manifest,
        );
        const root = findWorkspaceRoot(),
          config = loadRuntimeConfig(),
          attempt = randomUUID();
        const paths = attemptPaths(root, config.dataDir, attempt);
        let modelRelease:
          "not-loaded" | "released" | "unconfirmed" | "unavailable" =
          "unavailable";
        try {
          const provider = new OllamaProvider({
            baseUrl: config.ollamaBaseUrl,
            access: config.ollamaAccess,
            model: config.ollamaModel,
            timeoutMs: config.diagnosticTimeoutMs,
            discoveryTimeoutMs: config.diagnosticTimeoutMs,
          });
          modelRelease = await provider.releaseIfRunning(signal);
        } catch {
          signal.throwIfAborted();
          // Rendering an already-approved snapshot must work without Ollama.
        }
        signal.throwIfAborted();
        console.log(
          JSON.stringify({
            event: "render.model-release",
            jobId: job.id,
            status: modelRelease,
          }),
        );
        await service.renderAttempts.register(job, attempt);
        await prepareAttempt(paths);
        directory = paths.directory;
        const input = JSON.stringify(manifest, null, 2) + "\n",
          fileHash = hash(input);
        await mkdir(resolve(directory, "audio-manifests"), {
          recursive: true,
          mode: 0o700,
        });
        await writeFile(
          resolve(directory, "audio-manifests", fileHash + ".json"),
          input,
          { flag: "wx", mode: 0o600 },
        );
        await progress(5);
        // Separate process keeps queue heartbeats responsive during synchronous renderer work.
        await runSupervised(
          process.execPath,
          [
            "--import",
            "tsx",
            resolve(root, "apps", "cli", "src", "render-worker.ts"),
            attempt,
            fileHash,
            manifest.id,
            manifest.projectId,
            manifest.revisionId,
            ...(mode === "modular" ? ["--modular"] : []),
          ],
          {
            cwd: resolve(root, "apps", "worker"),
            signal,
            timeoutMs: masteredRenderSupervisionMs(manifest.durationInFrames),
            measuredProgress: {
              readLine: renderProgressReader(
                mode === "modular"
                  ? partitionModularManifest(manifest).episodes.map(
                      ({ manifest: episode }) => episode.durationInFrames,
                    )
                  : [manifest.durationInFrames],
              ),
              publish: progress,
            },
          },
        );
        signal.throwIfAborted();
        await progress(90);
        const output = resolve(
          directory,
          "narrated-exports",
          fileHash + "-burned-in",
        );
        await cp(output, paths.pending, {
          recursive: true,
          errorOnExist: true,
          force: false,
        });
        const metadata = await verifyExport(
          paths.pending,
          manifest,
          snapshot.sha256,
          config,
          signal,
          mode,
          true,
        );
        await progress(95);
        const publish = service.renderCompletion(job, manifest, attempt);
        // Queue.complete holds the job row lock and checks the cancellation fence
        // before calling this callback. A failed/ambiguous DB commit is reconciled
        // using the attempt registry, not by blindly deleting a target directory.
        return async (client, completed) => {
          await rename(paths.pending, paths.target);
          await publish(client, completed);
          await service.renderAttempts.recordExport(client, job, attempt, {
            ...metadata,
            modelRelease,
          });
        };
      } catch (error) {
        classify(error);
      } finally {
        if (directory) await rm(directory, { recursive: true, force: true });
      }
    },
  };
  handlers["prepare-brand-media"] = handlers["prepare-media"];
  return handlers;
}
