import { readFile, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { E2E_ORIGIN } from "./origin";
import {
  BrandRenderPlanSchema,
  BrandExportDetailResponseSchema,
  BrandProductionResponseSchema,
  ExportFileNameSchema,
  ProjectSchema,
  RevisionDetailResponseSchema,
  StoredBrandPresetSchema,
  type ExportFileName,
} from "../packages/schemas/src/index";
import { brandExportResponse } from "../apps/studio/lib/media-response";
import { expect, test } from "./studio-fixture";

const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const stamp = "2026-01-01T12:00:00.000Z";
const target = process.env.FP038_PLAYBACK_TARGET;

for (const name of ["landscape-burned-in", "portrait-sidecar"] as const) {
  test(
    "accepted branded MP4 playback and downloads: " + name,
    async ({ page, api }, info) => {
      test.skip(!target, "Requires isolated retained real media qualification");
      test.setTimeout(120_000);
      const root = await realpath(process.cwd());
      const folder = await realpath(target!);
      expect(dirname(folder)).toBe(await realpath(resolve(root, "tmp")));
      expect(folder.split("/").at(-1)).toMatch(/^fp038-slice4d2-[a-z0-9_]+$/);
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

      const prefix = "/api/v1/brand-exports/" + record.id + "/files/";
      const requests: {
        file: ExportFileName;
        range: string | null;
        status: number;
      }[] = [];
      // Metadata remains fixture-backed. Retained artifacts use a
      // genuine same-origin HTTP transport, including native downloads.
      const transportErrors: string[] = [];
      const upstream = new URL(E2E_ORIGIN);
      const upgradedSockets = new Set<Socket>();

      const server = createServer(async (incoming, outgoing) => {
        try {
          const address = server.address() as AddressInfo;
          const origin = "http://127.0.0.1:" + address.port;
          const url = new URL(incoming.url ?? "/", origin);

          if (
            incoming.headers.host !== new URL(origin).host ||
            url.origin !== origin
          ) {
            outgoing.writeHead(400).end();
            return;
          }

          if (url.pathname.startsWith(prefix)) {
            const parsed = ExportFileNameSchema.safeParse(
              url.pathname.slice(prefix.length),
            );

            if (
              incoming.method !== "GET" ||
              url.search ||
              !parsed.success ||
              url.pathname !== prefix + parsed.data ||
              !Object.hasOwn(published.artifacts.files, parsed.data)
            ) {
              transportErrors.push("Rejected artifact request");
              outgoing.writeHead(400).end();
              return;
            }

            const file = parsed.data;
            const headers = new Headers();

            for (const [key, value] of Object.entries(incoming.headers)) {
              if (Array.isArray(value)) {
                for (const part of value) headers.append(key, part);
              } else if (typeof value === "string") {
                headers.set(key, value);
              }
            }

            const response = await brandExportResponse(
              new Request(url, { headers }),
              data,
              published.id,
              file,
              published.artifacts.files[file],
            );

            const body = Buffer.from(await response.arrayBuffer());

            requests.push({
              file,
              range: headers.get("range"),
              status: response.status,
            });

            outgoing.writeHead(
              response.status,
              Object.fromEntries(response.headers),
            );
            outgoing.end(body);
            return;
          }

          // No escaped API call can reach Next or a database.
          if (
            url.pathname === "/api" ||
            url.pathname.startsWith("/api/") ||
            !["GET", "HEAD"].includes(incoming.method ?? "")
          ) {
            transportErrors.push("Unexpected HTTP request: " + url.pathname);
            outgoing.writeHead(404).end();
            return;
          }

          const forwarded = httpRequest(
            {
              hostname: upstream.hostname,
              port: upstream.port,
              method: incoming.method,
              path: url.pathname + url.search,
              headers: {
                ...incoming.headers,
                host: upstream.host,
                connection: "close",
              },
            },
            (response) => {
              outgoing.writeHead(response.statusCode ?? 502, response.headers);
              response.pipe(outgoing);
            },
          );

          forwarded.setTimeout(30_000, () => {
            forwarded.destroy(new Error("Studio proxy timeout"));
          });

          forwarded.on("error", () => {
            transportErrors.push("Isolated Studio proxy failed");
            if (!outgoing.headersSent) outgoing.writeHead(502);
            outgoing.end();
          });

          outgoing.on("close", () => {
            if (!outgoing.writableEnded) forwarded.destroy();
          });

          forwarded.end();
        } catch (error) {
          transportErrors.push(String(error));
          if (!outgoing.headersSent) outgoing.writeHead(500);
          outgoing.end();
        }
      });

      // Next dev requires its HMR WebSocket during initialization.
      // Forward only that endpoint to the isolated test server.
      server.on("upgrade", (incoming, client, head) => {
        const address = server.address() as AddressInfo;
        const origin = "http://127.0.0.1:" + address.port;
        const url = new URL(incoming.url ?? "/", origin);

        if (
          incoming.headers.host !== new URL(origin).host ||
          url.origin !== origin ||
          url.pathname !== "/_next/hmr" ||
          incoming.method !== "GET" ||
          incoming.headers.upgrade?.toLowerCase() !== "websocket"
        ) {
          transportErrors.push("Rejected WebSocket upgrade");
          client.destroy();
          return;
        }

        const clientSocket = client as Socket;
        upgradedSockets.add(clientSocket);

        const forwarded = httpRequest({
          hostname: upstream.hostname,
          port: upstream.port,
          method: "GET",
          path: url.pathname + url.search,
          headers: {
            ...incoming.headers,
            host: upstream.host,
            origin: E2E_ORIGIN,
            connection: "Upgrade",
            upgrade: "websocket",
          },
        });

        clientSocket.once("close", () => {
          upgradedSockets.delete(clientSocket);
          forwarded.destroy();
        });

        clientSocket.once("error", () => {
          forwarded.destroy();
        });

        forwarded.setTimeout(15_000, () => {
          forwarded.destroy(new Error("HMR upgrade timeout"));
        });

        forwarded.on("upgrade", (response, socket, upstreamHead) => {
          forwarded.setTimeout(0);
          socket.setTimeout(0);

          upgradedSockets.add(socket);

          socket.once("close", () => {
            upgradedSockets.delete(socket);
            clientSocket.destroy();
          });

          socket.once("error", () => {
            clientSocket.destroy();
          });

          const newline = String.fromCharCode(13, 10);

          const responseLines = [
            "HTTP/1.1 " + response.statusCode + " " + response.statusMessage,
          ];

          for (let i = 0; i < response.rawHeaders.length; i += 2) {
            responseLines.push(
              response.rawHeaders[i] + ": " + response.rawHeaders[i + 1],
            );
          }

          clientSocket.write(responseLines.join(newline) + newline + newline);

          if (upstreamHead.length) clientSocket.write(upstreamHead);
          if (head.length) socket.write(head);

          socket.pipe(clientSocket);
          clientSocket.pipe(socket);
        });

        forwarded.on("response", (response) => {
          transportErrors.push("HMR upgrade rejected: " + response.statusCode);
          response.resume();
          clientSocket.destroy();
        });

        forwarded.on("error", (error) => {
          if (!clientSocket.destroyed) {
            transportErrors.push("HMR forwarding failed: " + error.message);
            clientSocket.destroy();
          }
        });

        forwarded.end();
      });

      await new Promise<void>((ready, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", ready);
      });

      try {
        const address = server.address() as AddressInfo;
        const origin = "http://127.0.0.1:" + address.port;
        api.setPlaybackOrigin(origin);
        page.setDefaultTimeout(20_000);
        page.setDefaultNavigationTimeout(30_000);

        await page.goto(origin + "/projects/" + projectId);

        await page
          .getByRole("navigation", { name: "Production stages" })
          .getByRole("button", { name: /^export/i })
          .click();
        const panel = page.getByRole("region", { name: "Branded production" });
        await expect(
          panel.getByRole("heading", { name: "Published branded video" }),
        ).toBeVisible();
        const review = panel.getByRole("region", {
          name: "Published video review",
        });

        const video = review.locator("video");

        const controls = review.getByRole("group", {
          name: "Caption review controls",
        });

        const play = controls.getByRole("button", {
          name: "Play published video",
          exact: true,
        });

        const pause = controls.getByRole("button", {
          name: "Pause published video",
          exact: true,
        });

        const position = controls.getByRole("slider", {
          name: "Published video position",
        });

        const volume = controls.getByRole("slider", {
          name: "Published video volume",
        });

        const native = review.getByRole("button", {
          name: "Use native controls",
          exact: true,
        });

        const external = review.getByRole("button", {
          name: "Use caption review controls",
          exact: true,
        });

        await expect(controls).toBeVisible();
        await expect(video).toHaveJSProperty("controls", false);
        await expect(position).toBeDisabled();

        await controls
          .getByRole("button", {
            name: "Mute video",
            exact: true,
          })
          .click();

        await expect(video).toHaveJSProperty("muted", true);

        await volume.fill("0.4");

        await expect
          .poll(() =>
            video.evaluate((element: HTMLVideoElement) => element.volume),
          )
          .toBeCloseTo(0.4, 3);

        await controls
          .getByRole("button", {
            name: "Unmute video",
            exact: true,
          })
          .click();

        await expect(video).toHaveJSProperty("muted", false);

        await controls
          .getByRole("button", {
            name: "Mute video",
            exact: true,
          })
          .click();

        // This marker must survive all control-mode switches.
        await video.evaluate((element) => {
          (element as HTMLVideoElement).dataset.fp038Identity = "retained";
        });
        await expect(video).toHaveAttribute("src", prefix + "video.mp4");
        const canPlay = await video.evaluate((element: HTMLVideoElement) => {
          element.muted = true;
          return element.canPlayType(
            'video/mp4; codecs="avc1.640028, mp4a.40.2"',
          );
        });
        expect(canPlay).not.toBe("");
        await play.click();
        await expect(pause).toBeVisible();
        await expect(position).toBeEnabled();
        await expect
          .poll(
            () =>
              video.evaluate(
                (element: HTMLVideoElement) => element.currentTime,
              ),
            { timeout: 15_000 },
          )
          .toBeGreaterThan(0.25);
        // Switching controls while playing must not reload the video.
        await native.click();

        await expect(video).toHaveJSProperty("controls", true);
        await expect(video).toHaveJSProperty("paused", false);
        await expect(controls).toHaveCount(0);
        await expect(video).toHaveAttribute("data-fp038-identity", "retained");

        await external.click();

        await expect(video).toHaveJSProperty("controls", false);
        await expect(video).toHaveJSProperty("paused", false);
        await expect(pause).toBeVisible();

        await pause.click();

        await expect(play).toBeVisible();
        await expect(video).toHaveJSProperty("paused", true);

        const pausedPosition = await video.evaluate(
          (element: HTMLVideoElement) => element.currentTime,
        );

        await native.click();
        await expect(video).toHaveJSProperty("controls", true);
        await external.click();

        await expect(video).toHaveJSProperty("controls", false);
        await expect(video).toHaveJSProperty("paused", true);
        await expect(video).toHaveJSProperty("muted", true);
        await expect(video).toHaveAttribute("data-fp038-identity", "retained");

        await expect
          .poll(() =>
            video.evaluate(
              (element: HTMLVideoElement, expectedPosition) =>
                Math.abs(element.currentTime - expectedPosition),
              pausedPosition,
            ),
          )
          .toBeLessThan(0.05);

        await expect
          .poll(() =>
            video.evaluate((element: HTMLVideoElement) => element.volume),
          )
          .toBeCloseTo(0.4, 3);
        const decoded = await video.evaluate((element: HTMLVideoElement) => ({
          width: element.videoWidth,
          height: element.videoHeight,
          duration: element.duration,
          frames: element.getVideoPlaybackQuality().totalVideoFrames,
          error: element.error?.code ?? null,
        }));
        expect(decoded.width).toBe(published.artifacts.video.width);
        expect(decoded.height).toBe(published.artifacts.video.height);
        expect(
          Math.abs(decoded.duration - published.artifacts.video.durationSec),
        ).toBeLessThan(0.12);
        expect(decoded.frames).toBeGreaterThan(0);
        expect(decoded.error).toBeNull();

        await expect(page.locator(".workspace-stage-bar")).toHaveCSS(
          "position",
          "static",
        );

        await expect
          .poll(() =>
            video.evaluate((element: HTMLVideoElement) => {
              const rect = element.getBoundingClientRect();
              const ratio = element.videoWidth / element.videoHeight;

              return Math.abs(rect.width - rect.height * ratio);
            }),
          )
          .toBeLessThan(2);

        const presentation = await video.evaluate(
          (element: HTMLVideoElement) => {
            const rect = element.getBoundingClientRect();
            return {
              width: rect.width,
              height: rect.height,
              intrinsicWidth: element.videoWidth,
              intrinsicHeight: element.videoHeight,
              viewportHeight: window.innerHeight,
            };
          },
        );

        expect(presentation.height).toBeLessThanOrEqual(601);

        expect(presentation.height).toBeLessThanOrEqual(
          presentation.viewportHeight * 0.7 + 1,
        );

        console.log(
          "FP038_EXPORT_PRESENTATION " +
            JSON.stringify({ name, ...presentation }),
        );

        if (name === "portrait-sidecar") {
          await expect(video.locator("track")).toHaveCount(1);
          const captionToggle = controls.getByRole("button", {
            name: "Show captions",
            exact: true,
          });

          await expect(captionToggle).toHaveAttribute("aria-pressed", "false");

          await captionToggle.click();

          await expect(captionToggle).toHaveAttribute("aria-pressed", "true");

          await expect
            .poll(() =>
              video.evaluate(
                (element: HTMLVideoElement) => element.textTracks[0]?.mode,
              ),
            )
            .toBe("showing");

          await captionToggle.click();

          await expect(captionToggle).toHaveAttribute("aria-pressed", "false");

          await expect
            .poll(() =>
              video.evaluate(
                (element: HTMLVideoElement) => element.textTracks[0]?.mode,
              ),
            )
            .toBe("disabled");

          await captionToggle.click();
          await expect
            .poll(() =>
              video.evaluate(
                (element: HTMLVideoElement) =>
                  element.textTracks[0]?.cues?.length ?? 0,
              ),
            )
            .toBeGreaterThan(0);
        } else {
          await expect(video.locator("track")).toHaveCount(0);
        }
        await position.fill("3.2");
        await expect
          .poll(() =>
            video.evaluate(
              (element: HTMLVideoElement) =>
                !element.seeking &&
                Math.abs(element.currentTime - 3.2) < 0.1 &&
                element.readyState >= 2,
            ),
          )
          .toBe(true);
        if (name === "portrait-sidecar")
          await expect
            .poll(() =>
              video.evaluate(
                (element: HTMLVideoElement) =>
                  element.textTracks[0]?.activeCues?.length ?? 0,
              ),
            )
            .toBeGreaterThan(0);
        // Verify keyboard seeking and restore the caption review frame.
        await position.focus();
        await position.press("ArrowRight");

        await expect
          .poll(() =>
            video.evaluate((element: HTMLVideoElement) => element.currentTime),
          )
          .toBeGreaterThan(3.2);

        await position.fill("3.2");

        await expect
          .poll(() =>
            video.evaluate(
              (element: HTMLVideoElement) =>
                !element.seeking &&
                Math.abs(element.currentTime - 3.2) < 0.05 &&
                element.readyState >= 2,
            ),
          )
          .toBe(true);

        // Review geometry at the default desktop viewport.
        const videoRect = await video.boundingBox();
        const controlsRect = await controls.boundingBox();

        expect(videoRect).not.toBeNull();
        expect(controlsRect).not.toBeNull();

        const separation = controlsRect!.y - (videoRect!.y + videoRect!.height);

        expect(separation).toBeGreaterThanOrEqual(0);

        await expect(video).toHaveJSProperty("controls", false);

        if (name === "portrait-sidecar") {
          await expect
            .poll(() =>
              video.evaluate(
                (element: HTMLVideoElement) =>
                  element.textTracks[0]?.activeCues?.length ?? 0,
              ),
            )
            .toBeGreaterThan(0);
        } else {
          await expect(
            controls.getByRole("button", { name: "Show captions" }),
          ).toHaveCount(0);
        }

        await video.scrollIntoViewIfNeeded();
        await page.mouse.move(0, 0);

        await video.screenshot({
          path: info.outputPath("FP038-4f1b-" + name + "-caption.png"),
        });

        await review.screenshot({
          path: info.outputPath("FP038-4f1b-" + name + "-controls.png"),
        });

        // Verify responsive control containment without changing the
        // video source, current position or selected review mode.
        const desktopViewport = page.viewportSize()!;

        await page.setViewportSize({ width: 390, height: 844 });

        await expect(controls).toBeVisible();

        await expect
          .poll(() =>
            review.evaluate((element) => {
              const region = element.getBoundingClientRect();
              const picture = element.querySelector("video")!;
              const group = element.querySelector(".brand-review-controls")!;
              const pictureRect = picture.getBoundingClientRect();
              const groupRect = group.getBoundingClientRect();

              return (
                pictureRect.left >= region.left - 1 &&
                pictureRect.right <= region.right + 1 &&
                groupRect.left >= region.left - 1 &&
                groupRect.right <= region.right + 1 &&
                groupRect.top >= pictureRect.bottom - 1 &&
                element.scrollWidth <= element.clientWidth + 1
              );
            }),
          )
          .toBe(true);

        await review.screenshot({
          path: info.outputPath("FP038-4f1b-" + name + "-mobile.png"),
        });

        await page.setViewportSize(desktopViewport);

        await expect(video).toHaveAttribute("data-fp038-identity", "retained");

        await expect(video).toHaveJSProperty("paused", true);
        await expect(video).toHaveJSProperty("controls", false);

        const reviewState = await video.evaluate(
          (element: HTMLVideoElement) => ({
            currentTime: element.currentTime,
            volume: element.volume,
            muted: element.muted,
            paused: element.paused,
            nativeControls: element.controls,
            captionMode: element.textTracks[0]?.mode ?? null,
          }),
        );

        console.log(
          "FP038_CAPTION_REVIEW " +
            JSON.stringify({
              name,
              ...reviewState,
              separation,
              sameVideoPreserved: true,
              runningModeSwitchVerified: true,
              pausedModeSwitchVerified: true,
              keyboardSeekVerified: true,
              mobileContainmentVerified: true,
            }),
        );

        const sample = await video.evaluate((element: HTMLVideoElement) => {
          const canvas = document.createElement("canvas");
          canvas.width = 64;
          canvas.height = 64;
          const ctx = canvas.getContext("2d")!;
          ctx.drawImage(element, 0, 0, 64, 64);
          const rgba = ctx.getImageData(0, 0, 64, 64).data;
          const colors = new Set<number>();
          for (let i = 0; i < rgba.length; i += 4)
            colors.add((rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!);
          return colors.size;
        });
        expect(sample).toBeGreaterThan(4);
        await video.scrollIntoViewIfNeeded();

        await video.screenshot({
          path: info.outputPath("FP038-4f1a-" + name + "-video.png"),
        });

        await page.screenshot({
          path: info.outputPath("FP038-4d2-" + name + ".png"),
        });

        // Explicit range from the browser, independent of codec buffering choices.
        const range = await page.evaluate(async (url) => {
          const response = await fetch(url, {
            headers: { Range: "bytes=17-64" },
          });
          return {
            status: response.status,
            range: response.headers.get("content-range"),
            bytes: Array.from(new Uint8Array(await response.arrayBuffer())),
          };
        }, prefix + "video.mp4");
        const original = await readFile(resolve(exportFolder, "video.mp4"));
        expect(range.status).toBe(206);
        expect(range.range).toBe("bytes 17-64/" + original.length);
        expect(Buffer.from(range.bytes)).toEqual(original.subarray(17, 65));

        for (const [label, file] of [
          ["MP4", "video.mp4"],
          ["SRT", "captions.srt"],
          ["VTT", "captions.vtt"],
        ] as const) {
          const requestStart = requests.length;
          const waiting = page.waitForEvent("download", {
            timeout: 20_000,
          });
          await panel
            .getByRole("link", { name: "Download branded " + label })
            .click();
          const download = await waiting;
          const destination = info.outputPath(file);
          expect(download.suggestedFilename()).toBe(file);
          await download.saveAs(destination);
          expect(await download.failure()).toBeNull();

          expect(
            requests
              .slice(requestStart)
              .some(
                (entry) =>
                  entry.file === file &&
                  entry.range === null &&
                  entry.status === 200,
              ),
            "Download must use the real HTTP transport",
          ).toBe(true);
          const bytes = await readFile(destination);
          expect(bytes.length).toBe(published.artifacts.files[file].sizeBytes);
          expect(digest(bytes)).toBe(published.artifacts.files[file].sha256);
        }
        expect(
          requests.some(
            (entry) => entry.file === "video.mp4" && entry.status === 206,
          ),
        ).toBe(true);
        await page.reload();
        await page
          .getByRole("navigation", { name: "Production stages" })
          .getByRole("button", { name: /^export/i })
          .click();
        await expect(
          panel.getByRole("link", { name: "Download branded MP4" }),
        ).toHaveAttribute("href", prefix + "video.mp4");
        expect(transportErrors).toEqual([]);

        console.log(
          "FP038_REAL_PLAYBACK " +
            JSON.stringify({
              name,
              decoded,
              seekVerified: true,
              captionMode: metadata.captionMode,
              sidecarCuesVerified: name === "portrait-sidecar",
              distinctSampleColors: sample,
              rangeVerified: true,
              verifiedDownloads: 3,
              actualArtifactHttpTransport: true,
              requests,
            }),
        );
      } finally {
        await page.close();
        for (const socket of upgradedSockets) socket.destroy();
        upgradedSockets.clear();
        server.closeAllConnections();
        await new Promise<void>((done, reject) => {
          server.close((error) => {
            if (error) reject(error);
            else done();
          });
        });
      }
    },
  );
}
