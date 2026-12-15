import { createHash } from "node:crypto";
import { readFile, statfs, writeFile } from "node:fs/promises";
import { resolve, basename } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import {
  CreateProjectResponseSchema,
  CreateNativeVideoResponseSchema,
  StoredNativeThemeV1Schema,
  StoredBrandPresetSchema,
  nativeBrandPresentationFromPreset,
  resolveNativeBrandTransition,
  VideoManifestSchema,
  StoredCreatorChannelV1Schema,
  ProjectListResponseSchema,
  type StoredNativeThemeV1,
  type NativeBrandPresentationV1,
  SubmitJobResponseSchema,
  recommendedVisualSources,
  productionVisualIssue,
  ExportDetailResponseSchema,
  FrozenManifestResponseSchema,
  RevisionDetailResponseSchema,
} from "../packages/schemas/src/index";
import brandInput from "../examples/brand-preset.json" with { type: "json" };

const target = process.env.FP060_LIVE_TARGET!;
const origin = process.env.FP060_LIVE_ORIGIN ?? "http://127.0.0.1:3000";
const topic =
  process.env.FP060_TOPIC ?? "How a load balancer handles an unhealthy backend";
const duration = Number(process.env.FP060_DURATION ?? "60");
const resumeRevision = process.env.FP060_LIVE_RESUME_REVISION;
const nativeMode = process.env.FP060_LIVE_NATIVE_THEME === "1";
const storybookMode = process.env.FP060_LIVE_STORYBOOK === "1";
const brandMode = process.env.FP060_LIVE_BRAND_PRESENTATION === "1";
const nativeThemeName = storybookMode
  ? "The Human Paradox — Illustrated essay"
  : "Native workflow baseline";
const expectedSources = storybookMode
  ? ["illustrated-storytelling"]
  : recommendedVisualSources(topic);
const execute = promisify(execFile);
const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");
async function save(name: string, value: unknown) {
  await writeFile(
    resolve(target, name),
    JSON.stringify(value, null, 2) + "\n",
    {
      flag: "wx",
      mode: 0o600,
    },
  );
}

test(
  resumeRevision
    ? "engineering replay of retained automatic media"
    : "one Studio creation request automatically produces a private local video",
  async ({ page }) => {
    expect(Number.isInteger(duration) && duration >= 30 && duration <= 90).toBe(
      true,
    );
    expect(topic.trim().length > 0 && topic.length <= 500).toBe(true);
    const fs = await statfs(process.cwd());
    expect((fs.bavail * fs.bsize) / 1024 ** 3).toBeGreaterThanOrEqual(25);
    if (resumeRevision) {
      expect(origin).toBe("http://127.0.0.1:3100");
      expect(resumeRevision).toMatch(/^[a-f0-9-]{36}$/);
    }
    if (storybookMode || brandMode) expect(nativeMode).toBe(true);
    if (nativeMode) {
      expect(origin).toBe("http://127.0.0.1:3100");
      expect(resumeRevision).toBeFalsy();
    }
    const expectedMutation = resumeRevision
      ? "POST /api/v1/revisions/" + resumeRevision + "/jobs"
      : nativeMode
        ? "POST /api/v1/creator-native-videos"
        : "POST /api/v1/projects";
    const mutations: string[] = [];
    const browserErrors: string[] = [];
    const revisionReadFailures: {
      attempt: number;
      elapsedMs: number;
      kind: string;
      at: string;
    }[] = [];
    let maxRevisionReadMs = 0;
    const blockedOrigins = new Set<string>();
    const jobs: Record<string, string> = {};
    const started = Date.now();
    let projectId: string | undefined;
    let revisionId: string | undefined;
    let exportId: string | undefined;
    let passed = false;
    let originalStoryboard: unknown;
    let native: StoredNativeThemeV1 | undefined;
    let channelId: string | undefined;
    let previousMediaJobId: string | undefined;
    let last: ReturnType<typeof RevisionDetailResponseSchema.parse> | undefined;
    page.on("pageerror", (error) =>
      browserErrors.push(error.message.slice(0, 500)),
    );
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        url.origin !== origin &&
        url.protocol !== "data:" &&
        url.protocol !== "blob:"
      ) {
        blockedOrigins.add(url.origin);
        await route.abort();
        return;
      }
      if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method())) {
        mutations.push(request.method() + " " + url.pathname);
        if (
          request.method() !== "POST" ||
          request.method() + " " + url.pathname !== expectedMutation ||
          mutations.length !== 1
        ) {
          await route.abort();
          return;
        }
      }
      await route.continue();
    });
    async function snapshot(id: string, diagnosticOnly = false) {
      // Only retry idempotent reads for a bounded transport timeout/reset.
      // Never retry a video creation POST, malformed response or HTTP error.
      const timeout = diagnosticOnly ? 5_000 : nativeMode ? 60_000 : 20_000;
      const attempts = diagnosticOnly ? 1 : 3;
      for (let attempt = 1; ; attempt++) {
        const readStarted = Date.now();
        const response = await page.request
          .get("/api/v1/revisions/" + id, { timeout })
          .catch((error: unknown) => {
            const elapsedMs = Date.now() - readStarted;
            if (!(error instanceof Error)) throw error;
            const kind = /\bECONNRESET\b/.test(error.message)
              ? "connection-reset"
              : error.name === "TimeoutError" ||
                  /Timeout \d+ms exceeded/.test(error.message)
                ? "timeout"
                : "other";
            revisionReadFailures.push({
              attempt,
              elapsedMs,
              kind,
              at: new Date().toISOString(),
            });
            console.log(
              "Revision read failure:",
              kind,
              "attempt",
              attempt,
              "elapsedMs",
              elapsedMs,
            );
            if (
              attempt >= attempts ||
              (kind !== "connection-reset" &&
                !(nativeMode && kind === "timeout"))
            )
              throw error;
            return null;
          });
        maxRevisionReadMs = Math.max(
          maxRevisionReadMs,
          Date.now() - readStarted,
        );
        if (!response) {
          await new Promise<void>((done) => setTimeout(done, attempt * 1000));
          continue;
        }
        expect(response.status()).toBe(200);
        return RevisionDetailResponseSchema.parse(await response.json());
      }
    }
    try {
      if (resumeRevision) {
        revisionId = resumeRevision;
        last = await snapshot(revisionId);
        expect(last.automaticPrivateExport).toBe(true);
        expect(last.generationSelection?.provider).toBe("ollama");
        expect(last.revision.status).toBe("approved");
        expect(last.revision.brief.topic).toBe(topic);
        expect(last.revision.brief.targetDurationSec).toBe(duration);
        expect(last.generation?.status).toBe("completed");
        expect(last.media?.status).toBe("failed");
        expect(last.manifestId).toBeNull();
        expect(last.render).toBeNull();
        expect(last.exportId).toBeNull();
        if (!last.revision.storyboard || !last.generation || !last.media)
          throw Error("Missing retained automatic media evidence");
        projectId = last.revision.projectId;
        originalStoryboard = structuredClone(last.revision.storyboard);
        previousMediaJobId = last.media.id;
        jobs.generation = last.generation.id;
        await save("retained-revision-before-replay.json", last);
        const endpoint = "/api/v1/revisions/" + revisionId + "/jobs";
        mutations.push("POST " + endpoint);
        const resumed = await page.request.post(endpoint, {
          data: { kind: "prepare-media" },
        });
        expect(resumed.status()).toBe(202);
        const queued = SubmitJobResponseSchema.parse(await resumed.json());
        expect(queued.revisionId).toBe(revisionId);
        expect(queued.kind).toBe("prepare-media");
        expect(queued.jobId).not.toBe(previousMediaJobId);
        jobs.media = queued.jobId;
        await save("engineering-media-retry.json", queued);
      } else {
        if (nativeMode) {
          // Explicit configuration-only requests precede the one video
          // creation POST. Brand presentation is an explicit opt-in.
          const suffix = basename(target).split("-").at(-1)!;
          expect(suffix).toMatch(/^[a-zA-Z0-9_]+$/);
          let presentation: NativeBrandPresentationV1 | undefined;
          if (brandMode) {
            const response = await page.request.post("/api/v1/brand-presets", {
              data: {
                preset: {
                  ...brandInput,
                  theme: {
                    ...brandInput.theme,
                    id: "brand-review-" + suffix,
                    name: "Brand presentation review",
                  },
                  captions: {
                    background: "#48285E",
                    foreground: "#FFF4CF",
                    font: "serif",
                    size: "large",
                  },
                  transition: { type: "fade", durationMs: 400 },
                },
              },
            });
            expect(response.status()).toBe(201);
            const source = StoredBrandPresetSchema.parse(await response.json());
            presentation = nativeBrandPresentationFromPreset(
              source.preset,
              source.sha256,
            );
            await save("brand-presentation-source.json", source);
          }
          const preset = {
            schemaVersion: 1,
            nativeWorkflow: 1,
            revision: 1,
            theme: {
              schemaVersion: 1,
              id: "native-review-" + suffix,
              name: nativeThemeName,
              background: storybookMode ? "#F7EFE3" : "#172033",
              foreground: storybookMode ? "#302D2A" : "#F4F6FA",
              accent: storybookMode ? "#477D70" : "#A99BF8",
              font: "sans",
              ...(presentation ? { brandPresentation: presentation } : {}),
              ...(storybookMode
                ? { visualStyle: "psychology-cartoon-v1" }
                : {}),
            },
          };
          const saved = await page.request.post(
            "/api/v1/creator-native-themes",
            { data: { preset } },
          );
          expect(saved.status()).toBe(201);
          native = StoredNativeThemeV1Schema.parse(await saved.json());
          expect(native.preset).toEqual(preset);
          channelId = "creator-review-" + suffix;
          const reference = {
            presetId: preset.theme.id,
            presetVersion: 1,
            sha256: native.sha256,
          };
          const group = {
            schemaVersion: 1,
            id: channelId,
            name: "Native psychology review",
            themes: [reference],
            defaultPresetId: reference.presetId,
          };
          const configured = await page.request.post(
            "/api/v1/creator-channels",
            { data: { channel: group } },
          );
          expect(configured.status()).toBe(201);
          expect(
            StoredCreatorChannelV1Schema.parse(await configured.json()).channel,
          ).toEqual(group);
          const empty = await page.request.get(
            "/api/v1/creator-channels/" + channelId + "/projects",
          );
          expect(empty.status()).toBe(200);
          expect(
            ProjectListResponseSchema.parse(await empty.json()).projects,
          ).toEqual([]);
          await save("native-theme-setup.json", {
            native,
            channel: group,
            configurationOnly: true,
          });
          await page.goto("/projects/new?channel=" + channelId);
          await expect(
            page.getByRole("heading", {
              name: nativeThemeName + " · v1",
              exact: true,
            }),
          ).toBeVisible();
        } else {
          await page.goto("/projects/new");
        }
        await page
          .getByRole("checkbox", {
            name: "Create a private video automatically (local AI)",
          })
          .check();
        await page.getByLabel("Video topic").fill(topic);
        await page
          .getByLabel("Target duration (seconds)")
          .fill(String(duration));
        if (!nativeMode)
          await page.getByLabel("Visual theme").selectOption("midnight");
        const creation = page.waitForResponse(
          (item) =>
            item.request().method() === "POST" &&
            "POST " + new URL(item.url()).pathname === expectedMutation,
        );
        await page
          .getByRole("button", { name: "Create video", exact: true })
          .click();
        const response = await creation;
        expect(response.status()).toBe(201);
        expect(response.request().postDataJSON()).toMatchObject({
          automaticPrivateExport: true,
          brief: {
            topic,
            visualSources: expectedSources,
            ...(storybookMode ? { visualStyle: "psychology-cartoon-v1" } : {}),
          },
        });
        const raw = await response.json();
        if (native) {
          const created = CreateNativeVideoResponseSchema.parse(raw);
          expect(created.binding).toEqual(native);
          expect(response.request().postDataJSON()).toMatchObject({
            channelId,
            reference: {
              presetId: native.preset.theme.id,
              presetVersion: 1,
              sha256: native.sha256,
            },
          });
          ({ projectId, revisionId } = created);
        } else {
          ({ projectId, revisionId } = CreateProjectResponseSchema.parse(raw));
        }
        const created = { projectId, revisionId };
        await save("project.json", created);
        await expect(page).toHaveURL(origin + "/projects/" + projectId);
        await expect(
          page.getByRole("heading", { name: topic, exact: true }),
        ).toBeVisible();
      }
      // Leave the production view entirely. Only the server may advance stages.
      await page.goto("/projects");
      const deadline = Date.now() + 40 * 60_000;
      let previous = "";
      while (Date.now() < deadline) {
        last = await snapshot(revisionId);
        if (native) expect(last.theme).toEqual(native.preset.theme);
        expect(last.automaticPrivateExport).toBe(true);
        expect(last.generationSelection?.provider).toBe("ollama");
        for (const stage of ["generation", "media", "render"] as const) {
          const job = last[stage];
          if (!job) continue;
          if (jobs[stage]) expect(job.id).toBe(jobs[stage]);
          jobs[stage] = job.id;
          if (job.status === "failed" || job.status === "cancelled")
            throw Error(
              stage +
                " " +
                job.status +
                ": " +
                (job.errorCode ?? "no error code"),
            );
        }
        const status = [last.generation, last.media, last.render]
          .map((job) => (job ? job.status + ":" + job.progress : "waiting"))
          .join(" / ");
        if (status !== previous) console.log(status);
        previous = status;
        if (last.render?.status === "completed" && last.exportId) break;
        // The GET is a multi-query read; confirm a stopped boundary on a second read.
        if (
          (last.generation?.status === "completed" && !last.media) ||
          (last.media?.status === "completed" && !last.render)
        ) {
          await new Promise<void>((done) => setTimeout(done, 2500));
          last = await snapshot(revisionId);
          if (
            (last.generation?.status === "completed" && !last.media) ||
            (last.media?.status === "completed" && !last.render)
          )
            throw Error(
              "Automatic production stopped at a quality or duration screen.",
            );
        }
        await new Promise<void>((done) => setTimeout(done, 2500));
      }
      expect(last?.render?.status).toBe("completed");
      expect(last?.provenance.model).toBe("gemma4:12b");
      expect(last?.revision.status).toBe("approved");
      if (resumeRevision)
        expect(last?.revision.storyboard).toEqual(originalStoryboard);
      exportId = last?.exportId ?? undefined;
      if (!exportId || !last?.manifestId || !last.revision.storyboard)
        throw Error("Missing automatic export binding");
      const manifestResponse = await page.request.get(
        "/api/v1/revisions/" + revisionId + "/manifest",
      );
      expect(manifestResponse.status()).toBe(200);
      const frozen = FrozenManifestResponseSchema.parse(
        await manifestResponse.json(),
      );
      expect(frozen.manifest.id).toBe(last.manifestId);
      if (native) expect(frozen.manifest.theme).toEqual(native.preset.theme);
      if (brandMode) {
        const presentation = native?.preset.theme.brandPresentation;
        if (!presentation) throw Error("Missing exact brand presentation");
        expect(frozen.manifest.theme.brandPresentation).toEqual(presentation);
        for (const entry of frozen.manifest.scenes) {
          expect(entry.transition).toEqual(
            resolveNativeBrandTransition(
              presentation,
              entry.durationInFrames,
              frozen.manifest.format.fps,
            ),
          );
        }
        expect(
          frozen.manifest.scenes.some((entry) => entry.transition.type === "fade"),
        ).toBe(true);
      }
      expect(last.revision.brief.visualSources).toEqual(expectedSources);
      expect(
        productionVisualIssue(
          last.revision.brief,
          frozen.manifest.scenes,
          true,
        ),
      ).toBeUndefined();
      expect(frozen.manifest.scenes.map((entry) => entry.scene)).toEqual(
        last.revision.storyboard.scenes,
      );
      expect(
        Math.abs(
          frozen.manifest.durationInFrames / frozen.manifest.format.fps -
            duration,
        ),
      ).toBeLessThanOrEqual(Math.max(2, duration * 0.1));
      expect(
        frozen.manifest.scenes.every(
          (entry) => !!entry.audioAssetId && entry.captions.length > 0,
        ),
      ).toBe(true);
      await save("prepared-manifest.json", frozen);
      if (storybookMode) {
        expect(frozen.manifest.theme.visualStyle).toBe("psychology-cartoon-v1");
        const scenes = frozen.manifest.scenes.map(
          ({ scene, illustratedMotion }) => {
            expect(scene.type).toBe("illustrated-composition");
            if (
              scene.type !== "illustrated-composition" ||
              !scene.props.storybook
            )
              throw Error("Missing actual storybook scene.");
            expect(illustratedMotion?.source.composition).toEqual(scene.props);
            return {
              id: scene.id,
              narration: scene.narration,
              storybook: scene.props.storybook,
              actors: scene.props.objects
                .filter((o) => o.kind === "person")
                .map((o) => o.id),
              measuredCues: illustratedMotion?.source.cues.length ?? 0,
            };
          },
        );
        // Report creative variety; do not manufacture scenes or force a
        // specific example from the controlled fixture.
        await save("storybook-review.json", {
          fixtureOnly: false,
          scenes,
          distinctCompositions: [
            ...new Set(scenes.map((s) => s.storybook.composition)),
          ],
          editorialApproval: false,
        });
      }
      const detailResponse = await page.request.get(
        "/api/v1/exports/" + exportId,
      );
      expect(detailResponse.status()).toBe(200);
      const detail = ExportDetailResponseSchema.parse(
        await detailResponse.json(),
      );
      expect(detail.jobId).toBe(jobs.render);
      expect(detail.manifest).toEqual(frozen.manifest);
      if (!detail.artifacts) throw Error("Missing export verification");
      await save("export-details.json", detail);
      await page.goto("/projects/" + projectId);
      await expect(
        page.getByRole("heading", { name: "Private video ready" }),
      ).toBeVisible();
      await expect
        .poll(() =>
          page
            .getByLabel("Rendered video")
            .evaluate((node: HTMLVideoElement) => node.videoWidth),
        )
        .toBe(1920);
      for (const [label, name] of [
        ["Download video", "video.mp4"],
        ["Download SRT", "captions.srt"],
        ["Download VTT", "captions.vtt"],
      ] as const) {
        const pending = page.waitForEvent("download");
        await page.getByRole("link", { name: label, exact: true }).click();
        const download = await pending;
        const path = resolve(target, name);
        await download.saveAs(path);
        const bytes = await readFile(path);
        expect(bytes.length).toBe(detail.artifacts.files[name].sizeBytes);
        expect(digest(bytes)).toBe(detail.artifacts.files[name].sha256);
      }
      for (const name of [
        "approval.json",
        "manifest.json",
        "render-props.json",
        "verification.json",
        "ffprobe.json",
      ] as const) {
        const artifact = await page.request.get(
          "/api/v1/exports/" + exportId + "/files/" + name,
        );
        expect(artifact.status()).toBe(200);
        const bytes = await artifact.body();
        expect(bytes.length).toBe(detail.artifacts.files[name].sizeBytes);
        expect(digest(bytes)).toBe(detail.artifacts.files[name].sha256);
        await writeFile(resolve(target, name), bytes, {
          flag: "wx",
          mode: 0o600,
        });
      }
      const video = resolve(target, "video.mp4");
      const probe = await execute(
        "ffprobe",
        [
          "-v",
          "error",
          "-count_frames",
          "-select_streams",
          "v:0",
          "-show_entries",
          "stream=nb_read_frames",
          "-of",
          "json",
          video,
        ],
        { timeout: 120_000 },
      );
      expect(Number(JSON.parse(probe.stdout).streams[0]?.nb_read_frames)).toBe(
        frozen.manifest.durationInFrames,
      );
      await execute(
        "ffmpeg",
        ["-nostdin", "-v", "error", "-xerror", "-i", video, "-f", "null", "-"],
        { timeout: 120_000 },
      );
      if (brandMode) {
        const presentation = native?.preset.theme.brandPresentation;
        if (!presentation) throw Error("Missing exact brand presentation");
        const props = JSON.parse(
          await readFile(resolve(target, "render-props.json"), "utf8"),
        );
        expect(props.captionMode).toBe("burned-in");
        const rendered = VideoManifestSchema.parse(props.manifest);
        expect(rendered.theme).toEqual(frozen.manifest.theme);
        expect(rendered.scenes.map((entry) => entry.transition)).toEqual(
          frozen.manifest.scenes.map((entry) => entry.transition),
        );
        const fade = frozen.manifest.scenes.find(
          (entry) => entry.transition.type === "fade",
        );
        if (!fade || fade.transition.type !== "fade")
          throw Error("Missing fade scene");
        const fps = frozen.manifest.format.fps;
        const caption = frozen.manifest.scenes
          .flatMap((entry) =>
            entry.captions.map((cue) => ({
              frame: entry.startFrame + Math.ceil((cue.startMs * fps) / 1000),
              end: entry.startFrame + Math.ceil((cue.endMs * fps) / 1000),
              text: cue.text,
            })),
          )
          .find(
            (cue) =>
              cue.end - cue.frame >= 2 &&
              cue.frame >= 0 &&
              cue.end <= frozen.manifest.durationInFrames,
          );
        if (!caption) throw Error("Missing measurable caption");
        const samples = [
          { name: "brand-fade-start.png", frame: fade.startFrame },
          {
            name: "brand-fade-settled.png",
            frame:
              fade.startFrame +
              Math.min(fade.durationInFrames - 1, fade.transition.durationFrames),
          },
          {
            name: "brand-caption.png",
            frame: Math.floor((caption.frame + caption.end - 1) / 2),
          },
        ];
        for (const sample of samples) {
          await execute(
            "ffmpeg",
            [
              "-nostdin",
              "-v",
              "error",
              "-n",
              "-i",
              video,
              "-vf",
              "select=eq(n\\," + sample.frame + ")",
              "-frames:v",
              "1",
              resolve(target, sample.name),
            ],
            { timeout: 120_000 },
          );
          expect(
            (await readFile(resolve(target, sample.name))).length,
          ).toBeGreaterThan(0);
        }
        await save("brand-presentation-review.json", {
          passed: true,
          themePinned: true,
          renderPropsVerified: true,
          originalExport: true,
          presentation,
          transitions: rendered.scenes.map((entry) => entry.transition),
          caption: caption.text,
          samples,
          pixelOrEditorialApproval: false,
        });
      }
      await page.screenshot({ path: resolve(target, "automatic-export.png") });
      expect(mutations).toEqual([expectedMutation]);
      expect(browserErrors).toEqual([]);
      expect(blockedOrigins.size).toBe(0);
      if (native) {
        const binding = await page.request.get(
          "/api/v1/projects/" + projectId + "/native-theme",
        );
        expect(binding.status()).toBe(200);
        expect(StoredNativeThemeV1Schema.parse(await binding.json())).toEqual(
          native,
        );
        const membership = await page.request.get(
          "/api/v1/creator-channels/" + channelId + "/projects",
        );
        expect(membership.status()).toBe(200);
        expect(
          ProjectListResponseSchema.parse(await membership.json()).projects.map(
            (p) => p.id,
          ),
        ).toEqual([projectId]);
        await save("native-theme-verified.json", {
          passed: true,
          projectId,
          revisionId,
          exportId,
          channelId,
          sha256: native.sha256,
          themePinned: true,
          channelMembership: true,
          configurationRequests: brandMode ? 3 : 2,
          videoCreationRequests: 1,
          actualStyleRedesign: storybookMode,
        });
      }
      passed = true;
    } finally {
      if (!passed) {
        if (revisionId) {
          try {
            last = await snapshot(revisionId, true);
          } catch {
            /* retain last state */
          }
        }
        await page
          .screenshot({ path: resolve(target, "failure.png") })
          .catch(() => undefined);
      }
      if (last) await save("last-revision-state.json", last);
      await save("ui-outcome.json", {
        passed,
        engineeringReplay: Boolean(resumeRevision),
        oneSubmissionAcceptance: passed && !resumeRevision,
        previousMediaJobId,
        projectId,
        revisionId,
        exportId,
        topic,
        targetDurationSec: duration,
        jobs,
        mutations,
        browserErrors,
        revisionReadFailures,
        maxRevisionReadMs,
        blockedOrigins: [...blockedOrigins],
        elapsedMs: Date.now() - started,
        mockedResponses: false,
        manualCreativeEdits: false,
        studioOrigin: origin,
        editorialApproval: false,
        publicationAllowed: false,
      });
    }
  },
);
