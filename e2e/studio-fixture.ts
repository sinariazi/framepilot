import { expect, test as base, type Route } from "@playwright/test";
import { createHash } from "node:crypto";
import {
  ApiErrorSchema,
  ApplyBrandPresetRequestSchema,
  CreateBrandPresetRequestSchema,
  AppendBrandPresetRequestSchema,
  StoredBrandPresetSchema,
  applyBrandPresetToDraft,
  type BrandPreset,
  BrandRenderPlanSchema,
  resolveBrandTiming,
  BrandProductionResponseSchema,
  BrandExportDetailResponseSchema,
  PrepareBrandMediaRequestSchema,
  SubmitBrandRenderRequestSchema,
  type BrandExportDetailResponse,
  AssetSchema,
  CancelJobRequestSchema,
  ExportDetailResponseSchema,
  RenderHistoryEntrySchema,
  NarrationSettingsSchema,
  DEFAULT_NARRATION_SETTINGS,
  CaptionEditRequestSchema,
  replaceSceneCaptions,
  IllustrationEditRequestSchema,
  replaceSceneIllustration,
  type Asset,
  type IllustrationEditRequest,
  MediaRegenerationResponseSchema,
  type NarrationSettings,
  type VideoManifest,
  type CaptionEditRequest,
  ApproveRevisionRequestSchema,
  ForkRevisionRequestSchema,
  ForkRevisionResponseSchema,
  SceneProposalRequestSchema,
  SceneProposalRecordSchema,
  SceneProposalJobSchema,
  SceneProposalDecisionRequestSchema,
  VoicePreviewResponseSchema,
  type SceneProposalJob,
  EditStoryboardRequestSchema,
  RevisionStateResponseSchema,
  ProjectRevisionSchema,
  type EditStoryboardRequest,
  JobDetailResponseSchema,
  JobStageSchema,
  SceneProposalListResponseSchema,
  StoryboardSchema,
  SubmitJobRequestSchema,
  SubmitJobResponseSchema,
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
  ProjectDetailResponseSchema,
  ProjectListResponseSchema,
  ProjectSchema,
  RenderHistoryResponseSchema,
  type RenderHistoryResponse,
  RevisionDetailResponseSchema,
  type CreateProjectRequest,
  type Project,
  type RevisionDetailResponse,
} from "../packages/schemas/src/index";
import { E2E_ORIGIN } from "./origin";
import { exportFixture } from "./export-fixture";
import {
  frozenFixture,
  preparedFixture,
  serveFixtureAudio,
  sha256,
} from "./media-fixture";
import type { HealthReport } from "../packages/runtime/src/types";
import { fixturePng } from "../packages/media/src/png-fixture";

const timestamp = "2026-01-01T12:00:00.000Z";

type FixtureProject = {
  project: Project;
  revision: RevisionDetailResponse;
};

type GenerationStage = NonNullable<RevisionDetailResponse["generation"]>;
type FixtureGeneration = {
  projectId: string;
  revisionId: string;
  stage: GenerationStage;
};

function fixtureStoryboard(state: RevisionDetailResponse) {
  const brief = state.revision.brief;
  return StoryboardSchema.parse({
    schemaVersion: 1,
    title: "Practice builds skills",
    format: brief.format,
    themeId: brief.themeId,
    scenes: [
      {
        id: "intro",
        type: "typography",
        estimatedDurationSec: brief.targetDurationSec / 2,
        narration: "Daily practice builds useful skills one step at a time.",
        props: { headline: "Practice regularly", animation: "fade-up" },
      },
      {
        id: "next",
        type: "typography",
        estimatedDurationSec: brief.targetDurationSec / 2,
        narration: "Start with a small goal and repeat it consistently.",
        props: { headline: "Start small", animation: "fade-up" },
      },
    ],
  });
}

export class StudioFixture {
  private projects = new Map<string, FixtureProject>();
  private brands = new Map<
    string,
    ReturnType<typeof StoredBrandPresetSchema.parse>[]
  >();
  private brandBindings = new Map<
    string,
    ReturnType<typeof StoredBrandPresetSchema.parse>
  >();
  readonly brandApplications: {
    revisionId: string;
    expectedVersion: number;
    presetId: string;
    presetVersion: number;
  }[] = [];
  private storeBrand(preset: BrandPreset) {
    const saved = StoredBrandPresetSchema.parse({
      preset,
      sha256: createHash("sha256").update(JSON.stringify(preset)).digest("hex"),
      createdAt: timestamp,
    });
    this.brands.set(preset.theme.id, [
      ...(this.brands.get(preset.theme.id) ?? []),
      saved,
    ]);
    return saved;
  }
  private brandProduction = new Map<
    string,
    ReturnType<typeof BrandProductionResponseSchema.parse>
  >();
  private brandExports = new Map<string, BrandExportDetailResponse>();
  private brandMediaJobs = new Map<string, string>();
  readonly brandMediaRequests: {
    revisionId: string;
    input: ReturnType<typeof PrepareBrandMediaRequestSchema.parse>;
  }[] = [];
  readonly brandRenderRequests: {
    revisionId: string;
    input: ReturnType<typeof SubmitBrandRenderRequestSchema.parse>;
  }[] = [];

  seedPublishedBrand(
    project: Project,
    revision: RevisionDetailResponse,
    binding: ReturnType<typeof StoredBrandPresetSchema.parse>,
    production: ReturnType<typeof BrandProductionResponseSchema.parse>,
    published: BrandExportDetailResponse,
  ) {
    const id = revision.revision.id;
    if (
      this.projects.size ||
      project.id !== revision.revision.projectId ||
      production.projectId !== project.id ||
      production.revisionId !== id ||
      production.render?.exportId !== published.id ||
      published.revisionId !== id ||
      published.projectId !== project.id ||
      revision.revision.status !== "approved"
    )
      throw Error("Unexpected playback fixture identity");
    const item = {
      project: ProjectSchema.parse(project),
      revision: RevisionDetailResponseSchema.parse(revision),
    };
    this.projects.set(project.id, item);
    this.revisions.set(id, item);
    this.brandBindings.set(id, StoredBrandPresetSchema.parse(binding));
    this.brandProduction.set(
      id,
      BrandProductionResponseSchema.parse(production),
    );
    this.brandExports.set(
      published.id,
      BrandExportDetailResponseSchema.parse(published),
    );
  }

  private productionFor(item: FixtureProject) {
    const id = item.revision.revision.id;
    return (
      this.brandProduction.get(id) ??
      BrandProductionResponseSchema.parse({
        revisionId: id,
        projectId: item.project.id,
        prepared: null,
        render: null,
      })
    );
  }

  advanceBrandMedia(id: string) {
    const item = this.projectForRevision(id);
    const binding = this.brandBindings.get(id);
    const media = item?.revision.media;
    if (!item || !binding || !media || media.status !== "queued")
      throw Error("No queued brand media fixture");
    const { manifest: content, audio } = preparedFixture(
      item.revision,
      "e2e-brand-plan-" + this.nextManifestId++,
      timestamp,
    );
    for (const [assetId, bytes] of audio) {
      this.audio.set(assetId, bytes);
    }
    const plan = BrandRenderPlanSchema.parse({
      schemaVersion: 1,
      kind: "brand-render-plan",
      content,
      preset: binding.preset,
      ...resolveBrandTiming(content, binding.preset),
    });
    this.brandProduction.set(
      id,
      BrandProductionResponseSchema.parse({
        ...this.productionFor(item),
        prepared: {
          plan,
          sha256: sha256(JSON.stringify(plan)),
          createdAt: timestamp,
        },
      }),
    );
    item.revision = RevisionDetailResponseSchema.parse({
      ...item.revision,
      media: {
        ...media,
        status: "completed",
        progress: 100,
        attempt: 1,
        finishedAt: timestamp,
      },
      preparedScenes: content.scenes.length,
    });
  }

  advanceBrandRender(id: string) {
    const item = this.projectForRevision(id);
    if (!item) throw Error("Unknown branded revision");
    const current = this.productionFor(item);
    const { prepared, render } = current;
    if (!prepared || !render || render.job.status !== "queued")
      throw Error("No queued brand render fixture");
    const exportId = "e2e-brand-export-" + this.nextJobId++;
    const metadata = exportFixture(
      prepared.plan.content,
      render.job.id,
      exportId,
      timestamp,
    ).detail.artifacts!;
    const { manifestSha256, ...artifacts } = metadata;
    if (manifestSha256 !== sha256(JSON.stringify(prepared.plan.content)))
      throw Error("Unexpected fixture manifest identity");
    const durationSec =
      prepared.plan.durationInFrames / prepared.plan.content.format.fps;
    const detail = BrandExportDetailResponseSchema.parse({
      id: exportId,
      jobId: render.job.id,
      projectId: current.projectId,
      revisionId: id,
      brandPlanId: prepared.plan.content.id,
      createdAt: timestamp,
      artifacts: {
        ...artifacts,
        brandPlanSha256: prepared.sha256,
        captionMode: render.request.captionMode,
        video: {
          ...artifacts.video,
          frames: prepared.plan.durationInFrames,
          durationSec,
          audioDurationSec: durationSec,
          containerDurationSec: durationSec,
        },
      },
    });
    this.brandExports.set(exportId, detail);
    this.brandProduction.set(
      id,
      BrandProductionResponseSchema.parse({
        ...current,
        render: {
          ...render,
          exportId,
          job: {
            ...render.job,
            status: "completed",
            attempt: 1,
            progress: 100,
            finishedAt: timestamp,
          },
        },
      }),
    );
  }

  private async handleBrandProduction(route: Route, url: URL) {
    const method = route.request().method();
    const path = url.pathname;
    const match =
      /^\/api\/v1\/revisions\/([^/]+)\/(brand-production|brand-media|brand-render)$/.exec(
        path,
      );
    if (match) {
      const id = match[1]!;
      const item = this.projectForRevision(id);
      const binding = this.brandBindings.get(id);
      if (!item || !binding || item.revision.revision.status !== "approved") {
        await this.conflict(route, "Approved brand binding required.");
        return true;
      }
      const current = this.productionFor(item);
      if (match[2] === "brand-production" && method === "GET") {
        await this.respond(route, current);
        return true;
      }
      if (match[2] === "brand-media" && method === "POST") {
        const input = PrepareBrandMediaRequestSchema.parse(
          route.request().postDataJSON(),
        );
        this.brandMediaRequests.push({ revisionId: id, input });
        const media = item.revision.media;
        if (
          input.expectedPresetSha256 !== binding.sha256 ||
          current.prepared ||
          (media && !["cancelled", "failed"].includes(media.status))
        ) {
          await this.conflict(route, "Brand preparation conflict.");
          return true;
        }
        const stage = JobStageSchema.parse({
          id: "e2e-brand-media-" + this.nextJobId++,
          status: "queued",
          progress: 0,
          attempt: 0,
          maxAttempts: 3,
        });
        this.brandMediaJobs.set(stage.id, id);
        item.revision = RevisionDetailResponseSchema.parse({
          ...item.revision,
          media: stage,
          preparedScenes: 0,
          narrationSettings:
            input.narrationSettings ??
            item.revision.narrationSettings ??
            DEFAULT_NARRATION_SETTINGS,
        });
        await this.respond(
          route,
          SubmitJobResponseSchema.parse({
            jobId: stage.id,
            revisionId: id,
            kind: "prepare-brand-media",
          }),
          202,
        );
        return true;
      }
      if (match[2] === "brand-render" && method === "POST") {
        const input = SubmitBrandRenderRequestSchema.parse(
          route.request().postDataJSON(),
        );
        this.brandRenderRequests.push({ revisionId: id, input });
        if (
          !current.prepared ||
          current.prepared.plan.content.id !== input.brandPlanId ||
          current.prepared.sha256 !== input.brandPlanSha256 ||
          (current.render &&
            !["cancelled", "failed"].includes(current.render.job.status))
        ) {
          await this.conflict(route, "Brand render conflict.");
          return true;
        }
        const job = JobDetailResponseSchema.parse({
          id: "e2e-brand-render-" + this.nextJobId++,
          status: "queued",
          progress: 0,
          attempt: 0,
          maxAttempts: 3,
          projectId: current.projectId,
          revisionId: id,
          kind: "render-brand",
          createdAt: timestamp,
          updatedAt: timestamp,
          availableAt: timestamp,
        });
        this.brandProduction.set(
          id,
          BrandProductionResponseSchema.parse({
            ...current,
            render: { job, request: input, exportId: null },
          }),
        );
        await this.respond(
          route,
          SubmitJobResponseSchema.parse({
            jobId: job.id,
            revisionId: id,
            kind: "render-brand",
          }),
          202,
        );
        return true;
      }
      await this.fail(route, "Unexpected brand production request");
      return true;
    }
    const cancel = /^\/api\/v1\/jobs\/([^/]+)\/cancel$/.exec(path);
    if (cancel && method === "POST") {
      const jobId = cancel[1]!;
      const revisionId = this.brandMediaJobs.get(jobId);
      const item = revisionId ? this.projectForRevision(revisionId) : undefined;
      const media = item?.revision.media;
      if (item && media?.id === jobId && media.status === "queued") {
        CancelJobRequestSchema.parse(route.request().postDataJSON());
        const stage = JobStageSchema.parse({
          ...media,
          status: "cancelled",
          finishedAt: timestamp,
        });
        item.revision = RevisionDetailResponseSchema.parse({
          ...item.revision,
          media: stage,
        });
        await this.respond(
          route,
          JobDetailResponseSchema.parse({
            ...stage,
            projectId: item.project.id,
            revisionId,
            kind: "prepare-brand-media",
            createdAt: timestamp,
            updatedAt: timestamp,
            availableAt: timestamp,
          }),
        );
        return true;
      }
      for (const [id, current] of this.brandProduction) {
        const render = current.render;
        if (render?.job.id !== jobId || render.job.status !== "queued")
          continue;
        CancelJobRequestSchema.parse(route.request().postDataJSON());
        const job = JobDetailResponseSchema.parse({
          ...render.job,
          status: "cancelled",
          finishedAt: timestamp,
        });
        this.brandProduction.set(
          id,
          BrandProductionResponseSchema.parse({
            ...current,
            render: { ...render, job },
          }),
        );
        await this.respond(route, job);
        return true;
      }
    }
    const exportMatch =
      /^\/api\/v1\/brand-exports\/([^/]+)(?:\/files\/([^/]+))?$/.exec(path);
    if (exportMatch && method === "GET") {
      const detail = this.brandExports.get(exportMatch[1]!);
      if (!detail) return false;
      if (!exportMatch[2]) await this.respond(route, detail);
      else {
        // No real MP4 exists in this fixture. Actual decode is a later gate.
        await this.respond(
          route,
          {
            error: {
              code: "UNAVAILABLE",
              message: "Synthetic fixture has no rendered media.",
            },
          },
          503,
        );
      }
      return true;
    }
    return false;
  }

  private async handleBrand(route: Route, url: URL) {
    if (await this.handleBrandProduction(route, url)) return true;
    const method = route.request().method();
    const path = url.pathname;
    if (path === "/api/v1/brand-presets" && method === "GET") {
      const after = url.searchParams.get("after") ?? "";
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const all = [...this.brands.values()]
        .map((versions) => versions.at(-1)!)
        .filter((entry) => entry.preset.theme.id > after)
        .sort((a, b) => a.preset.theme.id.localeCompare(b.preset.theme.id));
      const presets = all.slice(0, limit);
      await this.respond(route, {
        presets,
        nextCursor: all.length > limit ? presets.at(-1)!.preset.theme.id : null,
      });
      return true;
    }
    if (path === "/api/v1/brand-presets" && method === "POST") {
      const { preset } = CreateBrandPresetRequestSchema.parse(
        route.request().postDataJSON(),
      );
      if (this.brands.has(preset.theme.id))
        await this.conflict(route, "Brand preset version conflict.");
      else await this.respond(route, this.storeBrand(preset), 201);
      return true;
    }
    const history = /^\/api\/v1\/brand-presets\/([^/]+)\/versions$/.exec(path);
    if (history) {
      const versions = this.brands.get(history[1]!);
      if (!versions) return false;
      if (method === "GET") {
        const before = Number(url.searchParams.get("before") ?? 2147483648);
        const limit = Number(url.searchParams.get("limit") ?? 50);
        const all = [...versions]
          .reverse()
          .filter((entry) => entry.preset.revision < before);
        const page = all.slice(0, limit);
        await this.respond(route, {
          versions: page,
          nextBefore: all.length > limit ? page.at(-1)!.preset.revision : null,
        });
        return true;
      }
      if (method === "POST") {
        const { expectedVersion, preset } =
          AppendBrandPresetRequestSchema.parse(route.request().postDataJSON());
        if (
          preset.theme.id !== history[1] ||
          expectedVersion !== versions.at(-1)!.preset.revision
        )
          await this.conflict(route, "Brand preset version conflict.");
        else await this.respond(route, this.storeBrand(preset), 201);
        return true;
      }
    }
    const binding = /^\/api\/v1\/revisions\/([^/]+)\/brand-preset$/.exec(path);
    if (!binding) return false;
    const id = binding[1]!;
    const item = this.projectForRevision(id);
    if (!item) return false;
    if (method === "GET") {
      await this.respond(route, this.brandBindings.get(id) ?? null);
      return true;
    }
    if (method !== "POST") return false;
    const input = ApplyBrandPresetRequestSchema.parse(
      route.request().postDataJSON(),
    );
    this.brandApplications.push({ revisionId: id, ...input });
    const saved = this.brands
      .get(input.presetId)
      ?.find((entry) => entry.preset.revision === input.presetVersion);
    const state = item.revision;
    if (
      !saved ||
      state.editVersion !== input.expectedVersion ||
      state.revision.status !== "draft" ||
      !state.revision.storyboard ||
      (state.generation?.status !== "completed" && !state.sourceRevisionId)
    ) {
      await this.conflict(route, "Brand binding conflict.");
      return true;
    }
    const result = applyBrandPresetToDraft(state.revision, saved.preset);
    item.revision = RevisionDetailResponseSchema.parse({
      ...state,
      revision: result.revision,
      theme: result.theme,
      editVersion: state.editVersion + 1,
    });
    this.brandBindings.set(id, saved);
    await this.respond(route, {
      revision: item.revision.revision,
      editVersion: item.revision.editVersion,
      binding: saved,
    });
    return true;
  }
  private renders = new Map<string, RenderHistoryResponse["entries"][number]>();
  private exports = new Map<string, ReturnType<typeof exportFixture>>();
  private mismatchedExports = new Set<string>();
  readonly renderRequests: {
    revisionId: string;
    expectedManifestId: string | undefined;
  }[] = [];

  renderHistory(projectId: string) {
    return structuredClone(
      [...this.renders.values()]
        .filter((entry) => entry.job.projectId === projectId)
        .reverse(),
    );
  }

  exportSnapshot(id: string) {
    const value = this.exports.get(id);
    if (!value) throw Error("Unknown fixture export");
    return structuredClone(value.detail);
  }

  setExportIdentityMismatch(id: string, mismatch: boolean) {
    if (!this.exports.has(id)) throw Error("Unknown fixture export");
    if (mismatch) this.mismatchedExports.add(id);
    else this.mismatchedExports.delete(id);
  }

  private async submitRender(route: Route, item: FixtureProject) {
    const input = SubmitJobRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const state = item.revision;
    if (!input.success || input.data.kind !== "render") {
      await this.fail(route, "Invalid fixture render payload");
      return;
    }
    this.renderRequests.push({
      revisionId: state.revision.id,
      expectedManifestId: input.data.expectedManifestId,
    });
    if (
      state.revision.status !== "approved" ||
      state.media?.status !== "completed" ||
      !state.manifestId ||
      input.data.expectedManifestId !== state.manifestId ||
      state.exportId ||
      (state.render && !["failed", "cancelled"].includes(state.render.status))
    ) {
      await this.conflict(route, "Render snapshot changed or already locked.");
      return;
    }
    const stage = JobStageSchema.parse({
      id: "e2e-render-" + this.nextJobId++,
      status: "queued",
      attempt: 0,
      maxAttempts: 3,
      progress: 0,
    });
    const history = RenderHistoryEntrySchema.parse({
      job: {
        ...stage,
        projectId: item.project.id,
        revisionId: state.revision.id,
        kind: "render",
        createdAt: timestamp,
        updatedAt: timestamp,
        availableAt: timestamp,
      },
      revisionNumber: state.revision.revisionNumber,
      manifestId: state.manifestId,
      exportId: null,
      output: null,
    });
    item.revision = RevisionDetailResponseSchema.parse({
      ...state,
      render: stage,
    });
    this.renders.set(stage.id, history);
    await this.respond(
      route,
      SubmitJobResponseSchema.parse({
        jobId: stage.id,
        revisionId: state.revision.id,
        kind: "render",
      }),
      202,
    );
  }

  advanceRender(revisionId: string, next: "running" | "failed" | "completed") {
    const item = this.projectForRevision(revisionId);
    const state = item?.revision;
    const stage = state?.render;
    if (!item || !state || !stage) throw Error("No fixture render job");
    const record = this.renders.get(stage.id);
    if (!record || record.manifestId !== state.manifestId)
      throw Error("Unknown or changed render snapshot");
    let render: GenerationStage;
    let exportId = record.exportId;
    let output = record.output;
    if (next === "running" && stage.status === "queued") {
      render = JobStageSchema.parse({
        ...stage,
        status: "running",
        attempt: 1,
        progress: 50,
      });
    } else if (next === "failed" && stage.status === "running") {
      render = JobStageSchema.parse({
        ...stage,
        status: "failed",
        errorCode: "HANDLER_FAILED",
        finishedAt: timestamp,
      });
    } else if (next === "completed" && stage.status === "running") {
      render = JobStageSchema.parse({
        ...stage,
        status: "completed",
        progress: 100,
        finishedAt: timestamp,
      });
      exportId = "e2e-export-" + stage.id;
      const fixture = exportFixture(
        this.manifestSnapshot(record.manifestId),
        stage.id,
        exportId,
        timestamp,
      );
      const artifacts = fixture.detail.artifacts!;
      output = {
        width: artifacts.video.width,
        height: artifacts.video.height,
        durationSec: artifacts.video.durationSec,
        sizeBytes: artifacts.files["video.mp4"]!.sizeBytes,
      };
      this.exports.set(exportId, fixture);
    } else throw Error("Invalid fixture render transition");
    const history = RenderHistoryEntrySchema.parse({
      ...record,
      job: { ...record.job, ...render },
      exportId,
      output,
    });
    item.revision = RevisionDetailResponseSchema.parse({
      ...state,
      render,
      exportId,
    });
    this.renders.set(stage.id, history);
  }
  private manifests = new Map<string, VideoManifest>();
  private audio = new Map<string, Buffer>();
  private illustrations = new Map<string, Buffer>();
  private illustrationAssets = new Map<string, Asset>();
  illustrationEditsEnabled = false;
  readonly illustrationEdits: IllustrationEditRequest[] = [];
  private mediaJobs = new Map<
    string,
    { revisionId: string; settings: NarrationSettings; stage: GenerationStage }
  >();
  private nextManifestId = 1;
  readonly captionEdits: CaptionEditRequest[] = [];

  mediaHistory(revisionId: string) {
    return structuredClone(
      [...this.mediaJobs.values()].filter(
        (job) => job.revisionId === revisionId,
      ),
    );
  }

  // Explicit test-only successor; no real API mutation or generated model call.
  attachIllustrationFixture(revisionId: string) {
    const item = this.projectForRevision(revisionId);
    if (!item || !item.revision.manifestId)
      throw Error("Prepared fixture manifest required");
    const original = this.manifestSnapshot(item.revision.manifestId);
    const asset = this.registerIllustrationFixture();
    const manifest = replaceSceneIllustration(
      original,
      {
        action: "attach",
        expectedManifestId: original.id,
        sceneId: original.scenes[0]!.scene.id,
        assetId: asset.id,
        sha256: asset.sha256,
      },
      "e2e-manifest-" + this.nextManifestId++,
      asset,
    );
    this.manifests.set(manifest.id, manifest);
    item.revision = RevisionDetailResponseSchema.parse({
      ...item.revision,
      manifestId: manifest.id,
    });
    return { manifest, asset };
  }

  registerIllustrationFixture() {
    const bytes = fixturePng();
    const asset = AssetSchema.parse({
      schemaVersion: 1,
      id: "e2e-illustration-" + (this.illustrationAssets.size + 1),
      sha256: sha256(bytes),
      sizeBytes: bytes.length,
      createdAt: timestamp,
      kind: "image",
      mimeType: "image/png",
      width: 256,
      height: 256,
      provenance: {
        source: "generated",
        provider: "comfyui",
        license: "Synthetic fixture",
      },
    });
    this.illustrations.set(asset.id + "/" + asset.sha256, bytes);
    this.illustrationAssets.set(asset.id, asset);
    return asset;
  }

  manifestSnapshot(id: string) {
    const manifest = this.manifests.get(id);
    if (!manifest) throw Error("Unknown fixture manifest");
    return structuredClone(manifest);
  }

  private async submitMedia(route: Route, item: FixtureProject) {
    const input = SubmitJobRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const state = item.revision;
    if (
      !input.success ||
      input.data.kind !== "prepare-media" ||
      state.revision.status !== "approved" ||
      !state.revision.storyboard ||
      state.revision.storyboard.scenes.some(
        (scene) => !scene.narration.trim(),
      ) ||
      (state.generation?.status !== "completed" && !state.sourceRevisionId) ||
      state.manifestId ||
      (state.media && !["failed", "cancelled"].includes(state.media.status))
    ) {
      await this.fail(route, "Invalid or duplicate fixture media submission");
      return;
    }
    const settings = NarrationSettingsSchema.parse(
      input.data.narrationSettings ??
        state.narrationSettings ??
        DEFAULT_NARRATION_SETTINGS,
    );
    const stage = JobStageSchema.parse({
      id: "e2e-media-" + this.nextJobId++,
      status: "queued",
      attempt: 0,
      maxAttempts: 3,
      progress: 0,
    });
    item.revision = RevisionDetailResponseSchema.parse({
      ...state,
      media: stage,
      narrationSettings: settings,
      preparedScenes: 0,
    });
    this.mediaJobs.set(stage.id, {
      revisionId: state.revision.id,
      settings,
      stage,
    });
    await this.respond(
      route,
      SubmitJobResponseSchema.parse({
        jobId: stage.id,
        revisionId: state.revision.id,
        kind: "prepare-media",
      }),
      202,
    );
  }

  advanceMedia(revisionId: string, next: "running" | "failed" | "completed") {
    const item = this.projectForRevision(revisionId);
    const state = item?.revision;
    const current = state?.media;
    if (!item || !state || !current) throw Error("No fixture media job");
    const record = this.mediaJobs.get(current.id);
    if (!record) throw Error("Unknown fixture media job");
    let stage: GenerationStage;
    let manifestId = state.manifestId;
    let preparedScenes = state.preparedScenes;
    if (next === "running" && current.status === "queued") {
      stage = JobStageSchema.parse({
        ...current,
        status: "running",
        attempt: 1,
        progress: 40,
      });
      preparedScenes = 1;
    } else if (next === "failed" && current.status === "running") {
      stage = JobStageSchema.parse({
        ...current,
        status: "failed",
        errorCode: "HANDLER_FAILED",
        finishedAt: timestamp,
      });
    } else if (next === "completed" && current.status === "running") {
      stage = JobStageSchema.parse({
        ...current,
        status: "completed",
        progress: 100,
        finishedAt: timestamp,
      });
      const prepared = preparedFixture(
        state,
        "e2e-manifest-" + this.nextManifestId++,
        timestamp,
      );
      manifestId = prepared.manifest.id;
      preparedScenes = prepared.manifest.scenes.length;
      this.manifests.set(manifestId, prepared.manifest);
      for (const [id, bytes] of prepared.audio) this.audio.set(id, bytes);
    } else {
      throw Error("Invalid fixture media transition");
    }
    item.revision = RevisionDetailResponseSchema.parse({
      ...state,
      media: stage,
      manifestId,
      preparedScenes,
    });
    this.mediaJobs.set(stage.id, { ...record, stage });
  }

  private async editCaptions(route: Route, item: FixtureProject) {
    const input = CaptionEditRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const state = item.revision;
    if (!input.success) {
      await this.fail(route, "Invalid fixture captions payload");
      return;
    }
    this.captionEdits.push(input.data);
    if (
      state.revision.status !== "approved" ||
      state.media?.status !== "completed" ||
      state.render ||
      state.exportId ||
      state.manifestId !== input.data.expectedManifestId
    ) {
      await this.conflict(route, "Caption snapshot changed or locked.");
      return;
    }
    const source = this.manifests.get(input.data.expectedManifestId);
    if (!source) throw Error("Missing fixture source manifest");
    const updated = replaceSceneCaptions(
      source,
      input.data,
      "e2e-manifest-" + this.nextManifestId++,
    );
    this.manifests.set(updated.id, updated);
    item.revision = RevisionDetailResponseSchema.parse({
      ...state,
      manifestId: updated.id,
    });
    await this.respond(route, frozenFixture(updated, timestamp));
  }
  private revisions = new Map<string, FixtureProject>();
  private proposals = new Map<string, SceneProposalJob>();
  readonly approvalRequests: number[] = [];
  forkRequests = 0;

  proposalHistory(revisionId: string) {
    return structuredClone(
      [...this.proposals.values()].filter(
        (entry) => entry.job.revisionId === revisionId,
      ),
    );
  }

  seedFailedCorrection(revisionId: string) {
    const state = this.revisionSnapshot(revisionId);
    const scene = state.revision.storyboard?.scenes[0];
    if (state.revision.status !== "draft" || !scene)
      throw Error("Expected a saved fixture draft.");
    const id = "e2e-failed-correction";
    const entry = SceneProposalJobSchema.parse({
      job: {
        id,
        projectId: state.revision.projectId,
        revisionId,
        kind: "regenerate-scene",
        status: "failed",
        attempt: 1,
        maxAttempts: 1,
        progress: 5,
        errorCode: "HANDLER_FAILED",
        createdAt: timestamp,
        updatedAt: timestamp,
        availableAt: timestamp,
        finishedAt: timestamp,
      },
      request: {
        expectedVersion: state.editVersion,
        sceneId: scene.id,
        instructions: "Measured duration correction",
        correction: { sourceManifestId: "e2e-measured-source", targetWords: 6 },
      },
      proposal: null,
    });
    this.proposals.set(id, entry);
    return id;
  }

  private projectRevisions(projectId: string) {
    return [...this.revisions.values()].filter(
      (item) => item.project.id === projectId,
    );
  }

  private setDraftPointer(item: FixtureProject, id?: string) {
    const project = ProjectSchema.parse({
      ...item.project,
      currentDraftRevisionId: id,
    });
    for (const revision of this.projectRevisions(project.id))
      revision.project = project;
  }

  private async conflict(route: Route, message: string) {
    await this.respond(
      route,
      ApiErrorSchema.parse({ error: { code: "CONFLICT", message } }),
      409,
    );
  }

  private async submitProposal(route: Route, item: FixtureProject) {
    const input = SceneProposalRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const state = item.revision;
    if (
      !input.success ||
      input.data.correction ||
      state.revision.status !== "draft" ||
      state.editVersion !== input.data.expectedVersion ||
      !state.revision.storyboard?.scenes.some(
        (scene) => scene.id === input.data.sceneId,
      ) ||
      this.proposalHistory(state.revision.id).some((entry) =>
        ["queued", "running"].includes(entry.job.status),
      )
    ) {
      await this.fail(
        route,
        "Invalid or duplicate fixture scene proposal submission",
      );
      return;
    }
    const id = "e2e-proposal-" + this.nextJobId++;
    const entry = SceneProposalJobSchema.parse({
      job: {
        id,
        projectId: item.project.id,
        revisionId: state.revision.id,
        kind: "regenerate-scene",
        status: "queued",
        attempt: 0,
        maxAttempts: 3,
        progress: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
        availableAt: timestamp,
      },
      request: input.data,
      proposal: null,
    });
    this.proposals.set(id, entry);
    await this.respond(
      route,
      SubmitJobResponseSchema.parse({
        jobId: id,
        revisionId: state.revision.id,
        kind: "regenerate-scene",
      }),
      202,
    );
  }

  advanceProposal(
    jobId: string,
    next: "running" | "completed",
    narration = "Repeat one achievable task each day and review what you learned.",
  ) {
    const entry = this.proposals.get(jobId);
    if (!entry) throw Error("Unknown fixture proposal");
    if (next === "running" && entry.job.status === "queued") {
      this.proposals.set(
        jobId,
        SceneProposalJobSchema.parse({
          ...entry,
          job: { ...entry.job, status: "running", attempt: 1, progress: 40 },
        }),
      );
      return;
    }
    const state = this.revisionSnapshot(entry.job.revisionId);
    const original = state.revision.storyboard?.scenes.find(
      (scene) => scene.id === entry.request.sceneId,
    );
    if (
      next !== "completed" ||
      entry.job.status !== "running" ||
      !original ||
      state.revision.status !== "draft" ||
      state.editVersion !== entry.request.expectedVersion
    ) {
      throw Error("Invalid fixture proposal publication");
    }
    const proposed = {
      ...original,
      type: "typography",
      narration,
      props: { headline: "Make practice repeatable", animation: "typewriter" },
    };
    this.proposals.set(
      jobId,
      SceneProposalJobSchema.parse({
        ...entry,
        job: {
          ...entry.job,
          status: "completed",
          progress: 100,
          finishedAt: timestamp,
        },
        proposal: SceneProposalRecordSchema.parse({
          ...entry.request,
          jobId,
          projectId: entry.job.projectId,
          revisionId: entry.job.revisionId,
          original,
          proposed,
          model: "browser-fixture",
          promptVersion: "fixture-1",
          attempts: 1,
          decision: "pending",
          acceptedVersion: null,
          createdAt: timestamp,
          decidedAt: null,
        }),
      }),
    );
  }

  private async decideProposal(route: Route, jobId: string) {
    const input = SceneProposalDecisionRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const entry = this.proposals.get(jobId);
    const proposal = entry?.proposal;
    const item = entry && this.projectForRevision(entry.job.revisionId);
    if (!input.success || !entry || !proposal || !item) {
      await this.fail(route, "Invalid fixture proposal decision");
      return;
    }
    const state = item.revision;
    const accept = input.data.decision === "accept";
    const board = state.revision.storyboard;
    if (
      proposal.decision !== "pending" ||
      (accept &&
        (state.revision.status !== "draft" ||
          state.editVersion !== proposal.expectedVersion ||
          !board ||
          JSON.stringify(
            board.scenes.find((scene) => scene.id === proposal.sceneId),
          ) !== JSON.stringify(proposal.original)))
    ) {
      await this.conflict(route, "Proposal is no longer current.");
      return;
    }
    const decided = SceneProposalRecordSchema.parse({
      ...proposal,
      decision: accept ? "accepted" : "rejected",
      acceptedVersion: accept ? state.editVersion + 1 : null,
      decidedAt: timestamp,
    });
    const saved =
      accept && board
        ? RevisionDetailResponseSchema.parse({
            ...state,
            revision: {
              ...state.revision,
              storyboard: {
                ...board,
                scenes: board.scenes.map((scene) =>
                  scene.id === proposal.sceneId ? proposal.proposed : scene,
                ),
              },
            },
            editVersion: state.editVersion + 1,
          })
        : state;
    const updated = SceneProposalJobSchema.parse({
      ...entry,
      proposal: decided,
    });
    item.revision = saved;
    this.proposals.set(jobId, updated);
    await this.respond(route, decided);
  }

  private async approveStoryboard(route: Route, item: FixtureProject) {
    const input = ApproveRevisionRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    if (!input.success) {
      await this.fail(route, "Invalid fixture approval payload");
      return;
    }
    this.approvalRequests.push(input.data.expectedVersion);
    const state = item.revision;
    const jobs = this.proposalHistory(state.revision.id);
    if (
      state.revision.status !== "draft" ||
      item.project.currentDraftRevisionId !== state.revision.id ||
      state.editVersion !== input.data.expectedVersion ||
      !state.revision.storyboard ||
      state.revision.storyboard.scenes.some(
        (scene) => !scene.narration.trim(),
      ) ||
      (state.generation?.status !== "completed" && !state.sourceRevisionId) ||
      jobs.some(
        (entry) =>
          ["queued", "running"].includes(entry.job.status) ||
          (entry.proposal?.decision === "pending" &&
            entry.request.expectedVersion === state.editVersion),
      )
    ) {
      await this.conflict(
        route,
        "Approval requires the reviewed current draft.",
      );
      return;
    }
    const saved = RevisionStateResponseSchema.parse({
      revision: {
        ...state.revision,
        status: "approved",
        approvedAt: timestamp,
      },
      editVersion: state.editVersion + 1,
      provenance: state.provenance,
    });
    item.revision = RevisionDetailResponseSchema.parse({ ...state, ...saved });
    this.setDraftPointer(item);
    await this.respond(route, saved);
  }

  private async forkStoryboard(route: Route, item: FixtureProject) {
    this.forkRequests++;
    const input = ForkRevisionRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const state = item.revision;
    if (
      !input.success ||
      input.data.theme ||
      state.revision.status !== "approved" ||
      item.project.currentDraftRevisionId
    ) {
      await this.fail(route, "Invalid fixture fork submission");
      return;
    }
    const revisionNumber =
      Math.max(
        ...this.projectRevisions(item.project.id).map(
          (entry) => entry.revision.revision.revisionNumber,
        ),
      ) + 1;
    const id = item.project.id + "-revision-" + revisionNumber;
    const revision = RevisionDetailResponseSchema.parse({
      revision: {
        ...state.revision,
        id,
        revisionNumber,
        status: "draft",
        approvedAt: undefined,
        createdAt: timestamp,
      },
      editVersion: 1,
      provenance: state.provenance,
      theme: state.theme,
      sourceRevisionId: state.revision.id,
      generation: null,
      media: null,
      render: null,
      manifestId: null,
      exportId: null,
      preparedScenes: 0,
    });
    this.revisions.set(id, { project: item.project, revision });
    const binding = this.brandBindings.get(state.revision.id);
    if (binding) this.brandBindings.set(id, binding);
    this.setDraftPointer(item, id);
    await this.respond(
      route,
      ForkRevisionResponseSchema.parse({
        projectId: item.project.id,
        revisionId: id,
        sourceRevisionId: state.revision.id,
        editVersion: 1,
      }),
      201,
    );
  }
  private nextId = 1;
  private generations = new Map<string, FixtureGeneration>();
  private nextJobId = 1;
  generationRequests = 0;
  readonly generationSubmissions: Extract<
    ReturnType<typeof SubmitJobRequestSchema.parse>,
    { kind: "generate-storyboard" }
  >[] = [];
  cancellationRequests = 0;
  readonly storyboardSaves: EditStoryboardRequest[] = [];
  storyboardConflicts = 0;

  private async saveStoryboard(route: Route, item: FixtureProject) {
    const parsed = EditStoryboardRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    if (!parsed.success) {
      await this.fail(route, "Invalid fixture storyboard edit payload");
      return;
    }
    const input = parsed.data;
    this.storyboardSaves.push(input);
    const state = item.revision;
    if (
      state.revision.status !== "draft" ||
      state.editVersion !== input.expectedVersion ||
      (state.generation?.status !== "completed" && !state.sourceRevisionId)
    ) {
      this.storyboardConflicts++;
      await this.respond(
        route,
        ApiErrorSchema.parse({
          error: { code: "CONFLICT", message: "The saved revision changed." },
        }),
        409,
      );
      return;
    }
    const revision = ProjectRevisionSchema.safeParse({
      ...state.revision,
      storyboard: input.storyboard,
    });
    if (!revision.success) {
      await this.fail(route, "Fixture storyboard does not match the brief");
      return;
    }
    const saved = RevisionStateResponseSchema.parse({
      revision: revision.data,
      editVersion: state.editVersion + 1,
      provenance: state.provenance,
    });
    item.revision = RevisionDetailResponseSchema.parse({ ...state, ...saved });
    await this.respond(route, saved);
  }

  generationHistory() {
    return structuredClone([...this.generations.values()]);
  }

  private projectForRevision(revisionId: string) {
    return this.revisions.get(revisionId);
  }

  revisionSnapshot(revisionId: string) {
    const item = this.projectForRevision(revisionId);
    if (!item) throw Error("Unknown fixture revision");
    return structuredClone(item.revision);
  }

  private writeGeneration(item: FixtureProject, stage: GenerationStage) {
    const current = JobStageSchema.parse(stage);
    const revision = item.revision;
    const completed = current.status === "completed";
    item.revision = RevisionDetailResponseSchema.parse({
      ...revision,
      generation: current,
      ...(completed
        ? {
            revision: {
              ...revision.revision,
              storyboard: fixtureStoryboard(revision),
            },
            editVersion: revision.editVersion + 1,
            provenance: {
              model: "browser-fixture",
              promptVersion: "fixture-1",
            },
          }
        : {}),
    });
    this.generations.set(current.id, {
      projectId: item.project.id,
      revisionId: revision.revision.id,
      stage: current,
    });
  }

  // Explicit worker checkpoints, independent of GET count, polling or timing.
  // The test controls when work advances; reads never change the fixture.
  advanceGeneration(
    revisionId: string,
    next: "running" | "failed" | "completed" | "cancelled",
  ) {
    const item = this.projectForRevision(revisionId);
    const stage = item?.revision.generation;
    if (!item || !stage) throw Error("No generation to advance");
    if (next === "running" && stage.status === "queued") {
      this.writeGeneration(item, {
        ...stage,
        status: "running",
        attempt: 1,
        progress: 40,
      });
    } else if (
      next === "cancelled" &&
      stage.status === "running" &&
      stage.cancelRequestedAt
    ) {
      this.writeGeneration(item, {
        ...stage,
        status: "cancelled",
        finishedAt: timestamp,
      });
    } else if (
      stage.status === "running" &&
      !stage.cancelRequestedAt &&
      next === "failed"
    ) {
      this.writeGeneration(item, {
        ...stage,
        status: "failed",
        errorCode: "PERMANENT_FAILURE",
        finishedAt: timestamp,
      });
    } else if (
      stage.status === "running" &&
      !stage.cancelRequestedAt &&
      next === "completed"
    ) {
      this.writeGeneration(item, {
        ...stage,
        status: "completed",
        progress: 100,
        finishedAt: timestamp,
      });
    } else {
      throw Error("Invalid fixture generation transition");
    }
  }

  private async submitGeneration(route: Route, item: FixtureProject) {
    this.generationRequests++;
    const input = SubmitJobRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const { revision, generation } = item.revision;
    if (
      !input.success ||
      input.data.kind !== "generate-storyboard" ||
      revision.status !== "draft" ||
      revision.storyboard ||
      (generation && !["failed", "cancelled"].includes(generation.status))
    ) {
      await this.fail(
        route,
        "Invalid or duplicate fixture generation submission",
      );
      return;
    }
    this.generationSubmissions.push(input.data);
    item.revision = RevisionDetailResponseSchema.parse({
      ...item.revision,
      generationSelection: input.data.generationSelection,
      pacingProfileId: input.data.pacingProfileId,
    });
    const selection = input.data.generationSelection;
    const id = "e2e-generation-" + this.nextJobId++;
    this.writeGeneration(item, {
      id,
      status: "queued",
      attempt: 0,
      maxAttempts:
        selection?.provider === "vercel-ai-gateway" &&
        !selection.recoverSettledAttempts
          ? 1
          : 3,
      progress: 0,
    });
    await this.respond(
      route,
      SubmitJobResponseSchema.parse({
        jobId: id,
        revisionId: revision.id,
        kind: "generate-storyboard",
      }),
      202,
    );
  }

  private async cancelGeneration(route: Route, jobId: string) {
    this.cancellationRequests++;
    const input = CancelJobRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const job = this.generations.get(jobId);
    const item = job && this.projectForRevision(job.revisionId);
    const stage = item?.revision.generation;
    if (
      !input.success ||
      !job ||
      !item ||
      !stage ||
      stage.id !== jobId ||
      !["queued", "running"].includes(stage.status) ||
      stage.cancelRequestedAt
    ) {
      await this.fail(route, "Invalid fixture generation cancellation");
      return;
    }
    const next: GenerationStage =
      stage.status === "queued"
        ? { ...stage, status: "cancelled", finishedAt: timestamp }
        : { ...stage, cancelRequestedAt: timestamp };
    this.writeGeneration(item, next);
    await this.respond(
      route,
      JobDetailResponseSchema.parse({
        ...next,
        projectId: job.projectId,
        revisionId: job.revisionId,
        kind: "generate-storyboard",
        createdAt: timestamp,
        updatedAt: timestamp,
        availableAt: timestamp,
      }),
      next.status === "running" ? 202 : 200,
    );
  }
  private projectListUnavailable = false;
  readonly unexpected: string[] = [];
  readonly created: CreateProjectRequest[] = [];

  // Keep the outage active until the test explicitly restores service.
  // React dev-mode effect replay may abort and repeat an initial GET.
  setProjectListUnavailable(unavailable: boolean) {
    this.projectListUnavailable = unavailable;
  }

  private create(input: unknown) {
    const request = CreateProjectRequestSchema.parse(input);
    const suffix = this.nextId++;
    const projectId = "e2e-project-" + suffix;
    const revisionId = "e2e-revision-" + suffix;
    const project = ProjectSchema.parse({
      schemaVersion: 1,
      id: projectId,
      title: request.title,
      createdAt: timestamp,
      updatedAt: timestamp,
      currentDraftRevisionId: revisionId,
    });
    const revision = RevisionDetailResponseSchema.parse({
      revision: {
        schemaVersion: 1,
        id: revisionId,
        projectId,
        revisionNumber: 1,
        status: "draft",
        brief: request.brief,
        createdAt: timestamp,
      },
      editVersion: 1,
      provenance: {},
      theme: request.theme,
      sourceRevisionId: null,
      generation: null,
      media: null,
      render: null,
      manifestId: null,
      exportId: null,
      preparedScenes: 0,
    });
    const item = { project, revision };
    this.projects.set(projectId, item);
    this.revisions.set(revisionId, item);
    this.created.push(request);
    return CreateProjectResponseSchema.parse({ projectId, revisionId });
  }

  private async respond(route: Route, json: unknown, status = 200) {
    await route.fulfill({
      status,
      json,
      headers: { "Cache-Control": "no-store" },
    });
  }

  private async fail(route: Route, label: string) {
    this.unexpected.push(label);
    await this.respond(
      route,
      ApiErrorSchema.parse({
        error: {
          code: "INTERNAL_ERROR",
          message: "Unexpected browser fixture request.",
        },
      }),
      500,
    );
  }

  private playbackOrigin: string | null = null;

  setPlaybackOrigin(origin: string) {
    const url = new URL(origin);
    if (
      this.playbackOrigin !== null ||
      url.protocol !== "http:" ||
      url.hostname !== "127.0.0.1" ||
      !url.port ||
      url.origin !== origin ||
      origin === E2E_ORIGIN
    ) {
      throw new Error("Invalid isolated playback origin");
    }
    this.playbackOrigin = origin;
  }

  async handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;
    if (url.origin !== E2E_ORIGIN && url.origin !== this.playbackOrigin) {
      this.unexpected.push(method + " outside test origin: " + url.origin);
      await route.abort("blockedbyclient");
      return;
    }
    // Retained playback artifacts use actual loopback HTTP.
    // The isolated transport validates the exact export and file.
    if (
      url.origin === this.playbackOrigin &&
      path.startsWith("/api/v1/brand-exports/") &&
      path.includes("/files/")
    ) {
      if (method === "GET") await route.continue();
      else await this.fail(route, "Unexpected playback artifact method");
      return;
    }
    if (!path.startsWith("/api/")) {
      if (method === "GET" || method === "HEAD") await route.continue();
      else await this.fail(route, method + " " + path);
      return;
    }
    if (await this.handleBrand(route, url)) return;
    // Every API call is handled here, including unexpected methods and routes.
    // There is intentionally no fallback to the real Next API or live database.
    if (method === "GET" && path === "/api/health") {
      // This fixture cannot certify provider readiness. No real diagnostics run.
      const report: HealthReport = {
        checkedAt: timestamp,
        status: "degraded",
        checks: ["kokoro", "whisper"].map((id) => ({
          id,
          label: id,
          status: "unavailable",
          detail: "Not exercised by browser fixture",
        })),
      };
      await this.respond(route, report);
      return;
    }
    if (method === "GET" && path === "/api/v1/capabilities/illustration-edit") {
      await this.respond(route, { enabled: this.illustrationEditsEnabled });
      return;
    }
    if (
      method === "GET" &&
      path === "/api/v1/illustrations" &&
      this.illustrationEditsEnabled
    ) {
      await this.respond(route, {
        assets: [...this.illustrationAssets.values()],
        nextCursor: null,
      });
      return;
    }
    const assetPath = /^\/api\/v1\/assets\/([^/]+)$/.exec(path);
    if (method === "GET" && assetPath) {
      const asset = this.illustrationAssets.get(assetPath[1]!);
      if (asset) {
        await this.respond(route, asset);
        return;
      }
    }
    const editPath = /^\/api\/v1\/revisions\/([^/]+)\/illustration$/.exec(path);
    if (method === "POST" && editPath && this.illustrationEditsEnabled) {
      const item = this.projectForRevision(editPath[1]!);
      if (item?.revision.manifestId) {
        const input = IllustrationEditRequestSchema.parse(
          request.postDataJSON(),
        );
        const source = this.manifestSnapshot(item.revision.manifestId);
        const next = replaceSceneIllustration(
          source,
          input,
          "e2e-manifest-" + this.nextManifestId++,
          input.action === "attach"
            ? this.illustrationAssets.get(input.assetId)
            : undefined,
        );
        this.illustrationEdits.push(input);
        this.manifests.set(next.id, next);
        item.revision = RevisionDetailResponseSchema.parse({
          ...item.revision,
          manifestId: next.id,
        });
        await this.respond(route, frozenFixture(next, timestamp), 201);
        return;
      }
    }
    if (path === "/api/v1/projects") {
      if (method === "GET") {
        if (this.projectListUnavailable) {
          await this.respond(
            route,
            ApiErrorSchema.parse({
              error: {
                code: "INTERNAL_ERROR",
                message: "Fixture project list unavailable.",
              },
            }),
            503,
          );
          return;
        }
        await this.respond(
          route,
          ProjectListResponseSchema.parse({
            projects: [...this.projects.values()].map((item) => item.project),
            nextCursor: null,
          }),
        );
        return;
      }
      if (method === "POST") {
        let result;
        try {
          result = this.create(request.postDataJSON());
        } catch {
          await this.fail(route, "Invalid fixture project creation payload");
          return;
        }
        await this.respond(route, result, 201);
        return;
      }
    }
    if (method === "PATCH") {
      const revisionPath = /^\/api\/v1\/revisions\/([^/]+)$/.exec(path);
      const item = revisionPath && this.projectForRevision(revisionPath[1]!);
      if (item) {
        await this.saveStoryboard(route, item);
        return;
      }
    }
    if (method === "POST") {
      const captions = /^\/api\/v1\/revisions\/([^/]+)\/captions$/.exec(path);
      const target = captions && this.projectForRevision(captions[1]!);
      if (target) {
        await this.editCaptions(route, target);
        return;
      }
      const action =
        /^\/api\/v1\/revisions\/([^/]+)\/(scene-proposals|approve|fork)$/.exec(
          path,
        );
      if (action) {
        const item = this.projectForRevision(action[1]!);
        if (item) {
          if (action[2] === "scene-proposals")
            await this.submitProposal(route, item);
          else if (action[2] === "approve")
            await this.approveStoryboard(route, item);
          else await this.forkStoryboard(route, item);
          return;
        }
      }
      const decision = /^\/api\/v1\/jobs\/([^/]+)\/proposal-decision$/.exec(
        path,
      );
      if (decision) {
        await this.decideProposal(route, decision[1]!);
        return;
      }
      const submission = /^\/api\/v1\/revisions\/([^/]+)\/jobs$/.exec(path);
      if (submission) {
        const item = this.projectForRevision(submission[1]!);
        if (item) {
          const input = SubmitJobRequestSchema.safeParse(
            request.postDataJSON(),
          );
          if (input.success && input.data.kind === "prepare-media")
            await this.submitMedia(route, item);
          else if (input.success && input.data.kind === "render")
            await this.submitRender(route, item);
          else await this.submitGeneration(route, item);
          return;
        }
      }
      const cancellation = /^\/api\/v1\/jobs\/([^/]+)\/cancel$/.exec(path);
      if (cancellation) {
        await this.cancelGeneration(route, cancellation[1]!);
        return;
      }
    }
    if (method === "GET" || method === "HEAD") {
      const file = /^\/api\/v1\/exports\/([^/]+)\/files\/([^/]+)$/.exec(path);
      const fixture = file && this.exports.get(file[1]!);
      if (fixture && file) {
        const name = file[2]!;
        if (name === "captions.srt" || name === "captions.vtt") {
          const bytes = fixture.sidecars[name];
          await route.fulfill({
            status: 200,
            headers: {
              "Content-Type":
                name === "captions.vtt" ? "text/vtt" : "application/x-subrip",
              "Content-Disposition": 'attachment; filename="' + name + '"',
              "Content-Length": String(bytes.length),
              "Cache-Control": "no-store",
            },
            body: method === "HEAD" ? undefined : bytes,
          });
          return;
        }
        if (name === "video.mp4") {
          // The browser can display its playback error. No fake MP4 is served.
          await route.fulfill({
            status: 503,
            contentType: "text/plain",
            body: "MP4 not materialized in browser fixture",
          });
          return;
        }
      }
      const asset = /^\/api\/v1\/assets\/([^/]+)\/content$/.exec(path);
      const bytes = asset && this.audio.get(asset[1]!);
      if (bytes) {
        await serveFixtureAudio(route, bytes);
        return;
      }
    }
    if (method === "GET") {
      const illustration =
        /^\/api\/v1\/assets\/([^/]+)\/illustration\/([a-f0-9]{64})$/.exec(path);
      const image =
        illustration &&
        this.illustrations.get(illustration[1] + "/" + illustration[2]);
      if (image) {
        await route.fulfill({
          status: 200,
          contentType: "image/png",
          headers: { "Cache-Control": "no-store" },
          body: image,
        });
        return;
      }
      const exportPath = /^\/api\/v1\/exports\/([^/]+)$/.exec(path);
      const fixture = exportPath && this.exports.get(exportPath[1]!);
      if (fixture) {
        const value = fixture.detail;
        await this.respond(
          route,
          ExportDetailResponseSchema.parse(
            this.mismatchedExports.has(value.id)
              ? { ...value, jobId: "e2e-mismatched-job" }
              : value,
          ),
        );
        return;
      }
      const manifest = /^\/api\/v1\/revisions\/([^/]+)\/manifest$/.exec(path);
      if (manifest) {
        const state = this.projectForRevision(manifest[1]!)?.revision;
        const snapshot =
          state?.manifestId && this.manifests.get(state.manifestId);
        if (snapshot) {
          await this.respond(route, frozenFixture(snapshot, timestamp));
          return;
        }
      }
      const regeneration =
        /^\/api\/v1\/revisions\/([^/]+)\/media-regeneration$/.exec(path);
      if (regeneration && this.projectForRevision(regeneration[1]!)) {
        await this.respond(
          route,
          MediaRegenerationResponseSchema.nullable().parse(null),
        );
        return;
      }
      const proposals = /^\/api\/v1\/revisions\/([^/]+)\/scene-proposals$/.exec(
        path,
      );
      if (proposals && this.projectForRevision(proposals[1]!)) {
        await this.respond(
          route,
          SceneProposalListResponseSchema.parse({
            jobs: this.proposalHistory(proposals[1]!).reverse(),
            hasMore: false,
          }),
        );
        return;
      }
      const voice = /^\/api\/v1\/revisions\/([^/]+)\/voice-preview$/.exec(path);
      if (voice && this.projectForRevision(voice[1]!)) {
        await this.respond(
          route,
          VoicePreviewResponseSchema.nullable().parse(null),
        );
        return;
      }
      const projectPath =
        /^\/api\/v1\/projects\/([^/]+)(\/render-history)?$/.exec(path);
      if (projectPath) {
        const item = this.projects.get(projectPath[1]!);
        if (item) {
          if (projectPath[2]) {
            await this.respond(
              route,
              RenderHistoryResponseSchema.parse({
                entries: this.renderHistory(item.project.id),
                nextCursor: null,
              }),
            );
          } else {
            await this.respond(
              route,
              ProjectDetailResponseSchema.parse({
                project: item.project,
                revisions: this.projectRevisions(item.project.id)
                  .map(({ revision: { revision } }) => ({
                    id: revision.id,
                    revisionNumber: revision.revisionNumber,
                    status: revision.status,
                  }))
                  .sort((a, b) => b.revisionNumber - a.revisionNumber),
                nextCursor: null,
              }),
            );
          }
          return;
        }
      }
      const revisionPath = /^\/api\/v1\/revisions\/([^/]+)$/.exec(path);
      if (revisionPath) {
        const item = this.projectForRevision(revisionPath[1]!);
        if (item) {
          await this.respond(route, item.revision);
          return;
        }
      }
    }
    await this.fail(route, method + " " + path);
  }
}

export const test = base.extend<{ api: StudioFixture }>({
  api: [
    async ({ context, baseURL }, use) => {
      expect(baseURL).toBe(E2E_ORIGIN);
      const api = new StudioFixture();
      await context.route("**/*", (route) => api.handle(route));
      await use(api);
      // Unknown API requests fail the test even if a UI assertion happened to pass.
      expect(api.unexpected, "Unexpected network requests").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
