import { readFile, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { E2E_ORIGIN } from "./origin";
import {
  BrandRenderPlanSchema,
  BrandExportDetailResponseSchema,
  BrandProductionResponseSchema,
  ProjectSchema,
  RevisionDetailResponseSchema,
  StoredBrandPresetSchema,
} from "../packages/schemas/src/index";
import { assetResponse } from "../apps/studio/lib/media-response";
import { LocalAssetStore } from "../packages/media/src/store";
import { expect, test } from "./studio-fixture";

const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const stamp = "2026-01-01T12:00:00.000Z";
const target = process.env.FP038_REAL_PREVIEW_TARGET;

for (const name of ["landscape-burned-in", "portrait-sidecar"] as const) {
  test(
    "real frozen branded composition preview: " + name,
    async ({ page, api }, info) => {
      test.skip(!target, "Requires isolated retained real media qualification");
      test.setTimeout(120_000);
      const root = await realpath(process.cwd());
      const folder = await realpath(target!);
      expect(dirname(folder)).toBe(await realpath(resolve(root, "tmp")));
      expect(folder.split("/").at(-1)).toMatch(/^fp038-slice4e2-[a-z0-9_]+$/);
      const data = resolve(folder, "data");
      const readJson = async (path: string) =>
        JSON.parse(await readFile(path, "utf8"));
      const cases = await readJson(resolve(folder, "playback-input.json"));
      const entry = cases[name];
      const record = entry.record;
      expect(record.id).toMatch(
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,
      );
      const exportFolder = resolve(data, "brand-exports", record.id);
      const plan = BrandRenderPlanSchema.parse(
        await readJson(resolve(exportFolder, "manifest.json")),
      );
      const { content, preset } = plan;
      const { projectId, revisionId } = content;
      expect(entry.revisionId).toBe(revisionId);
      const metadata = record.metadata;
      const completed = {
        status: "completed" as const,
        progress: 100,
        attempt: 1,
        maxAttempts: 1,
        finishedAt: stamp,
      };
      const published = BrandExportDetailResponseSchema.parse({
        id: record.id,
        jobId: record.jobId,
        projectId,
        revisionId,
        brandPlanId: content.id,
        createdAt: stamp,
        artifacts: metadata,
      });
      const production = BrandProductionResponseSchema.parse({
        projectId,
        revisionId,
        prepared: { plan, sha256: metadata.brandPlanSha256, createdAt: stamp },
        render: {
          job: {
            ...completed,
            id: record.jobId,
            projectId,
            revisionId,
            kind: "render-brand",
            createdAt: stamp,
            updatedAt: stamp,
            availableAt: stamp,
          },
          request: {
            brandPlanId: content.id,
            brandPlanSha256: metadata.brandPlanSha256,
            captionMode: metadata.captionMode,
          },
          exportId: record.id,
        },
      });
      const brief = await readJson(
        resolve(root, "examples/creative-brief.json"),
      );
      api.seedPublishedBrand(
        ProjectSchema.parse({
          schemaVersion: 1,
          id: projectId,
          title: "Accepted real brand media — " + name,
          createdAt: stamp,
          updatedAt: stamp,
        }),
        RevisionDetailResponseSchema.parse({
          revision: {
            schemaVersion: 1,
            id: revisionId,
            projectId,
            revisionNumber: 1,
            status: "approved",
            brief: {
              ...brief,
              format: content.format,
              themeId: preset.theme.id,
            },
            storyboard: {
              schemaVersion: 1,
              title: content.title,
              format: content.format,
              themeId: preset.theme.id,
              scenes: content.scenes.map((scene) => scene.scene),
            },
            createdAt: stamp,
            approvedAt: stamp,
          },
          editVersion: 4,
          provenance: { model: "fixture", promptVersion: "fixture" },
          theme: preset.theme,
          sourceRevisionId: null,
          generation: null,
          media: { ...completed, id: entry.mediaJobId },
          narrationSettings: entry.settings,
          render: null,
          manifestId: null,
          exportId: null,
          preparedScenes: content.scenes.length,
        }),
        StoredBrandPresetSchema.parse({
          preset,
          sha256: digest(Buffer.from(JSON.stringify(preset))),
          createdAt: stamp,
        }),
        production,
        published,
      );

      const store = await LocalAssetStore.create(data);
      const assets = new Map(content.assets.map((asset) => [asset.id, asset]));

      const expectedAudio = new Set(
        content.scenes.map((entry) => entry.audioAssetId),
      );

      const responses: {
        assetId: string;
        status: number;
        range: string | null;
        sha256: string;
      }[] = [];

      // Serve only the original, plan-bound narration assets.
      // Metadata remains fixture-backed. The actual asset store
      // and range-response implementation verify media bytes.
      await page.route("**/api/v1/assets/*/content", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const assetId = url.pathname.split("/").at(-2)!;

        expect(url.origin).toBe(E2E_ORIGIN);
        expect(url.search).toBe("");
        expect(request.method()).toBe("GET");
        expect(expectedAudio.has(assetId)).toBe(true);

        const expected = assets.get(assetId)!;
        const loaded = await store.read(assetId);

        expect(loaded.asset).toEqual(expected);
        expect(loaded.asset.mimeType).toBe("audio/wav");

        const bytes = Buffer.from(loaded.bytes);

        expect(digest(bytes)).toBe(expected.sha256);
        expect(bytes.length).toBe(expected.sizeBytes);

        const headers = await request.allHeaders();

        const response = assetResponse(
          new Request(request.url(), { headers }),
          bytes,
          expected.mimeType,
          expected.sha256,
        );

        responses.push({
          assetId,
          status: response.status,
          range: headers.range ?? null,
          sha256: expected.sha256,
        });

        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
      });

      // Observe actual media elements, including shared audio
      // elements that Remotion may create outside the player.
      // Preserve the original play implementation.
      await page.addInitScript(() => {
        const observed: HTMLAudioElement[] = [];

        Object.defineProperty(window, "__fp038Audio", {
          value: observed,
        });

        const originalPlay = HTMLMediaElement.prototype.play;

        HTMLMediaElement.prototype.play = function () {
          if (this instanceof HTMLAudioElement && !observed.includes(this)) {
            observed.push(this);
          }
          return originalPlay.call(this);
        };
      });

      await page.goto("/projects/" + projectId);

      const stages = page.getByRole("navigation", {
        name: "Production stages",
      });

      await stages
        .getByRole("button", {
          name: /^preview/i,
        })
        .click();

      const preview = page.getByRole("region", {
        name: "Live branded composition preview",
      });

      await preview
        .getByRole("button", {
          name: "Open branded preview",
        })
        .click();

      const position = preview.getByRole("slider", {
        name: "Branded timeline position",
      });

      const stage = preview.locator(".video-preview-stage");
      const { width, height, fps } = content.format;

      await expect(position).toHaveValue("0");
      await expect(position).toHaveAttribute(
        "max",
        String(plan.durationInFrames - 1),
      );

      await expect(preview.getByLabel("Preview caption delivery")).toHaveValue(
        metadata.captionMode,
      );

      const playbackSamples = [];
      const decodedAudio = [];

      for (const [index, entry] of content.scenes.entries()) {
        const assetId = entry.audioAssetId!;
        const timing = plan.scenes[index]!;
        const url = "/api/v1/assets/" + assetId + "/content";

        await preview
          .getByRole("button", {
            name: "Seek to scene " + (index + 1),
            exact: true,
          })
          .click();

        await expect(position).toHaveValue(String(timing.startFrame));

        await preview
          .getByRole("button", {
            name: "Play branded preview",
            exact: true,
          })
          .click();

        const samples: {
          frame: number;
          currentTime: number;
          expectedTime: number;
          delta: number;
          volume: number;
          muted: boolean;
        }[] = [];

        await expect
          .poll(
            async () => {
              const sample = await page.evaluate(
                ({ url, startFrame, fps, duration }) => {
                  const observed =
                    (
                      window as Window & {
                        __fp038Audio?: HTMLAudioElement[];
                      }
                    ).__fp038Audio ?? [];

                  const candidates = Array.from(
                    new Set([
                      ...observed,
                      ...document.querySelectorAll("audio"),
                    ]),
                  );

                  const fullUrl = new URL(url, window.location.origin).href;

                  const audio = candidates.find(
                    (element) =>
                      (element.currentSrc || element.src) === fullUrl &&
                      !element.paused &&
                      !element.ended &&
                      !element.muted &&
                      element.volume > 0 &&
                      element.readyState >= 2 &&
                      element.error === null &&
                      element.currentTime > 0.15,
                  );

                  const slider = document.querySelector<HTMLInputElement>(
                    '[aria-label="Live branded composition preview"] input[type="range"]',
                  );

                  if (!audio || !slider) return null;

                  const frame = Number(slider.value);

                  if (frame < startFrame || frame >= startFrame + duration)
                    return null;

                  const expectedTime = (frame - startFrame) / fps;
                  const delta = Math.abs(audio.currentTime - expectedTime);

                  if (delta > 0.3) return null;

                  return {
                    frame,
                    currentTime: audio.currentTime,
                    expectedTime,
                    delta,
                    volume: audio.volume,
                    muted: audio.muted,
                  };
                },
                {
                  url,
                  startFrame: timing.startFrame,
                  fps,
                  duration: timing.durationInFrames,
                },
              );

              if (sample) samples.push(sample);
              return sample !== null;
            },
            {
              timeout: 15_000,
              intervals: [50, 100, 150],
            },
          )
          .toBe(true);

        const pause = preview.getByRole("button", {
          name: "Pause branded preview",
          exact: true,
        });

        if (await pause.isVisible()) await pause.click();

        await expect(
          preview.getByRole("button", {
            name: "Play branded preview",
            exact: true,
          }),
        ).toBeVisible();

        // Establish actual playback delivery before the
        // independent Web Audio decode below.
        expect(
          responses.some(
            (response) =>
              response.assetId === assetId &&
              [200, 206].includes(response.status),
          ),
        ).toBe(true);

        playbackSamples.push({
          assetId,
          sceneId: entry.scene.id,
          ...samples[0]!,
        });

        const decoded = await page.evaluate(async (url) => {
          const response = await fetch(url);
          if (!response.ok) throw Error("Audio fetch failed");

          const bytes = await response.arrayBuffer();

          const hash = Array.from(
            new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
          )
            .map((value) => value.toString(16).padStart(2, "0"))
            .join("");

          const context = new AudioContext();

          try {
            const audio = await context.decodeAudioData(bytes);
            let sum = 0;
            let peak = 0;
            let count = 0;

            for (let channel = 0; channel < audio.numberOfChannels; channel++) {
              for (const value of audio.getChannelData(channel)) {
                peak = Math.max(peak, Math.abs(value));
                sum += value * value;
                count++;
              }
            }

            return {
              sha256: hash,
              duration: audio.duration,
              channels: audio.numberOfChannels,
              sampleRate: audio.sampleRate,
              rms: Math.sqrt(sum / count),
              peak,
            };
          } finally {
            await context.close();
          }
        }, url);

        expect(decoded.sha256).toBe(assets.get(assetId)!.sha256);
        expect(decoded.rms).toBeGreaterThan(0.001);
        expect(decoded.peak).toBeGreaterThan(0.01);

        expect(
          Math.abs(decoded.duration - entry.audioDurationMs! / 1000),
        ).toBeLessThan(0.05);

        decodedAudio.push({
          assetId,
          sceneId: entry.scene.id,
          ...decoded,
        });
      }

      // Capture four deterministic frames at native composition
      // size. Only the containing workspace is adjusted.
      await page.setViewportSize({
        width: Math.max(2600, width + 600),
        height: Math.max(2400, height + 400),
      });

      const frames: {
        label: string;
        frame: number;
        caption: string | null;
      }[] = [
        {
          label: "intro",
          frame: Math.floor(plan.introFrames / 2),
          caption: null,
        },
      ];

      for (const [index, entry] of content.scenes.entries()) {
        const timing = plan.scenes[index]!;
        const cue = entry.captions[0];

        expect(cue).toBeDefined();

        const start = Math.ceil((cue!.startMs * fps) / 1000);
        const end = Math.ceil((cue!.endMs * fps) / 1000);

        const frame = timing.startFrame + Math.floor((start + end - 1) / 2);

        expect(frame).toBeGreaterThanOrEqual(timing.startFrame);
        expect(frame).toBeLessThan(timing.startFrame + timing.durationInFrames);

        frames.push({
          label: "scene-" + (index + 1),
          frame,
          caption: cue!.text,
        });
      }

      frames.push({
        label: "outro",
        frame: plan.durationInFrames - Math.ceil(plan.outroFrames / 2),
        caption: null,
      });

      const captures = [];

      for (const item of frames) {
        await position.fill(String(item.frame));

        await expect(position).toHaveValue(String(item.frame));

        if (item.caption !== null) {
          const caption = stage.getByText(item.caption, {
            exact: true,
          });

          if (metadata.captionMode === "burned-in")
            await expect(caption).toBeVisible();
          else await expect(caption).toHaveCount(0);
        }

        const style = await page.addStyleTag({
          content: `
            .workspace-stage-bar {
              visibility: hidden !important;
            }
            .video-preview-stage {
              width: ${width}px !important;
              height: ${height}px !important;
              box-sizing: border-box !important;
              position: relative !important;
              left: var(--fp038-capture-x, 0px) !important;
              top: var(--fp038-capture-y, 0px) !important;
              max-width: none !important;
              margin-inline: 0 !important;
              border-radius: 0 !important;
            }
          `,
        });

        try {
          await stage.scrollIntoViewIfNeeded();

          await expect
            .poll(async () => {
              const box = await stage.boundingBox();
              return box ? [Math.round(box.width), Math.round(box.height)] : [];
            })
            .toEqual([width, height]);

          await stage.evaluate(async () => {
            await document.fonts.ready;
            await new Promise<void>((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            );
          });

          // Align the native composition rectangle to whole CSS
          // pixels before capturing an exact viewport region.
          const clip = await stage.evaluate((element) => {
            const node = element as HTMLElement;

            node.style.setProperty("--fp038-capture-x", "0px");
            node.style.setProperty("--fp038-capture-y", "0px");

            const original = node.getBoundingClientRect();

            node.style.setProperty(
              "--fp038-capture-x",
              Math.round(original.left) - original.left + "px",
            );

            node.style.setProperty(
              "--fp038-capture-y",
              Math.round(original.top) - original.top + "px",
            );

            const aligned = node.getBoundingClientRect();

            return {
              x: Math.round(aligned.left),
              y: Math.round(aligned.top),
              actualX: aligned.left,
              actualY: aligned.top,
              width: aligned.width,
              height: aligned.height,
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
            };
          });

          expect(Math.abs(clip.actualX - clip.x)).toBeLessThan(0.01);

          expect(Math.abs(clip.actualY - clip.y)).toBeLessThan(0.01);

          expect(clip.width).toBe(width);
          expect(clip.height).toBe(height);

          expect(clip.x).toBeGreaterThanOrEqual(0);
          expect(clip.y).toBeGreaterThanOrEqual(0);

          expect(clip.x + width).toBeLessThanOrEqual(clip.viewportWidth);

          expect(clip.y + height).toBeLessThanOrEqual(clip.viewportHeight);

          await stage.evaluate(async () => {
            await new Promise<void>((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            );
          });

          // Reject captures obscured by navigation or other UI.
          const unobstructed = await stage.evaluate((element) => {
            const box = element.getBoundingClientRect();

            const points = [
              [box.left + 2, box.top + 2],
              [box.right - 2, box.top + 2],
              [box.left + 2, box.bottom - 2],
              [box.right - 2, box.bottom - 2],
              [box.left + box.width / 2, box.top + box.height / 2],
            ];

            return points.every(([x, y]) => {
              const hit = document.elementFromPoint(x!, y!);
              return hit !== null && element.contains(hit);
            });
          });

          expect(unobstructed).toBe(true);

          const filename = "FP038-4e2-" + name + "-" + item.label + ".png";

          const png = await page.screenshot({
            clip: {
              x: clip.x,
              y: clip.y,
              width,
              height,
            },
            fullPage: false,
            path: info.outputPath(filename),
            scale: "css",
          });

          // Verify actual PNG dimensions before recording evidence.
          expect(png.readUInt32BE(16)).toBe(width);
          expect(png.readUInt32BE(20)).toBe(height);

          console.log(
            "FP038_CAPTURE_GEOMETRY " +
              JSON.stringify({
                name,
                frame: item.frame,
                expected: [width, height],
                actual: [png.readUInt32BE(16), png.readUInt32BE(20)],
                clip,
              }),
          );

          captures.push({
            ...item,
            filename,
            width,
            height,
          });
        } finally {
          await stage.evaluate((element) => {
            const node = element as HTMLElement;
            node.style.removeProperty("--fp038-capture-x");
            node.style.removeProperty("--fp038-capture-y");
          });

          await style.evaluate((element) => {
            element.parentNode?.removeChild(element);
          });
        }
      }

      await preview
        .getByRole("button", {
          name: "Close branded preview",
        })
        .click();

      await expect(position).toHaveCount(0);
      await expect(preview.getByRole("alert")).toHaveCount(0);

      expect(api.brandMediaRequests).toHaveLength(0);
      expect(api.brandRenderRequests).toHaveLength(0);

      console.log(
        "FP038_REAL_PREVIEW " +
          JSON.stringify({
            name,
            planId: content.id,
            captionMode: metadata.captionMode,
            durationInFrames: plan.durationInFrames,
            decodedAudio,
            playbackSamples,
            responses,
            captures,
            unintendedJobs: 0,
          }),
      );
    },
  );
}
