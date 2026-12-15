import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, statfs, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  CreateProjectResponseSchema,
  ExportDetailResponseSchema,
  FrozenManifestResponseSchema,
  RevisionDetailResponseSchema,
  SubmitJobResponseSchema,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  DOCUMENTARY_PACING_PROFILE_ID,
  productionVisualIssue,
  GPT5_DIRECTOR_MODEL,
  HOSTED_MODEL_CATALOG,
  CreateNativeVideoResponseSchema,
  ProjectListResponseSchema,
} from "../packages/schemas/src/index";

const origin = process.env.FP060_LIVE_ORIGIN ?? "http://127.0.0.1:3000";
const hostedBudget = process.env.FP060_LIVE_HOSTED_BUDGET || "";
const hostedRateDate = process.env.FP060_LIVE_HOSTED_RATE_DATE || "";
const model = hostedBudget ? GPT5_DIRECTOR_MODEL + "+gemma4:12b" : "gemma4:12b";
const hostedSelection = {
  provider: "vercel-ai-gateway",
  model: GPT5_DIRECTOR_MODEL,
  upstream: HOSTED_MODEL_CATALOG[GPT5_DIRECTOR_MODEL].upstream,
  authorized: true,
  budgetNanoUsd: Math.round(Number(hostedBudget) * 1e9),
  rates: {
    inputNanoUsd: HOSTED_MODEL_CATALOG[GPT5_DIRECTOR_MODEL].inputNanoUsd,
    outputNanoUsd: HOSTED_MODEL_CATALOG[GPT5_DIRECTOR_MODEL].outputNanoUsd,
    verifiedDate: hostedRateDate,
  },
};
const execute = promisify(execFile);
const GiB = 1024 ** 3;
const target = process.env.FP060_LIVE_TARGET!;
const topic =
  process.env.FP060_TOPIC ?? "How a load balancer handles an unhealthy backend";
const duration = Number(process.env.FP060_DURATION ?? "60");
const documentaryAuthor = process.env.FP060_LIVE_DOCUMENTARY_AUTHOR === "1";
const resumeReceipt = process.env.FP060_LIVE_RESUME;
const sotChannel = process.env.FP060_LIVE_SOT_CHANNEL === "1";
const title = sotChannel
  ? "How Message Queues Actually Work"
  : "Private UI review — " +
    topic.slice(0, 100) +
    " — " +
    new Date().toISOString();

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
async function fingerprint(path: string) {
  const sha = createHash("sha256");
  for await (const chunk of createReadStream(path)) sha.update(chunk);
  return sha.digest("hex");
}
async function storage(scratchGiB: number) {
  const result = [];
  for (const path of new Set([process.cwd(), tmpdir()])) {
    const fs = await statfs(path);
    const freeGiB = (fs.bavail * fs.bsize) / GiB;
    expect(
      freeGiB,
      "Physical free-space floor after scratch: " + path,
    ).toBeGreaterThanOrEqual(20 + scratchGiB);
    result.push({ path, freeGiB, scratchGiB });
  }
  return result;
}
async function submit(
  page: Page,
  button: Locator,
  revisionId: string,
  kind: string,
) {
  await expect(button).toBeEnabled();
  const response = page.waitForResponse(
    (item) =>
      item.request().method() === "POST" &&
      new URL(item.url()).pathname ===
        "/api/v1/revisions/" + revisionId + "/jobs",
    { timeout: 60_000 },
  );
  await button.click();
  const submitted = await response;
  expect(submitted.status(), kind + " submission").toBe(202);
  const body: unknown = submitted.request().postDataJSON();
  if (kind === "generate-storyboard") {
    expect(body).toMatchObject({
      kind,
      generationSelection: hostedBudget
        ? hostedSelection
        : { provider: "ollama" },
    });
    if (documentaryAuthor)
      expect(body).toEqual({
        kind,
        generationSelection: hostedBudget
          ? hostedSelection
          : { provider: "ollama" },
        pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
      });
  } else {
    expect(body).toMatchObject({ kind });
  }
  const job = SubmitJobResponseSchema.parse(await submitted.json());
  expect(job.revisionId).toBe(revisionId);
  expect(job.kind).toBe(kind);
  return job.jobId;
}

test("actual Studio and Worker, no fixture or manual creative edits", async ({
  page,
}) => {
  expect(
    documentaryAuthor
      ? duration === 900 && origin === "http://127.0.0.1:3100" && !resumeReceipt
      : Number.isInteger(duration) && duration >= 30 && duration <= 90,
  ).toBe(true);
  expect(topic.length > 0 && topic.length <= 500).toBe(true);
  const start = Date.now();
  const steps: { phase: string; elapsedMs: number }[] = [];
  const browserErrors: string[] = [];
  const snapshotConnectionErrors: {
    revisionId: string;
    attempt: number;
    elapsedMs: number;
  }[] = [];
  const blockedOrigins = new Set<string>();
  const jobs: Record<string, string> = {};
  let phase = "preflight";
  let projectId: string | undefined;
  let revisionId: string | undefined;
  let exportId: string | undefined;
  let passed = false;
  const before = await storage(5);
  await mkdir(resolve(target, "screenshots"), { mode: 0o700 });
  const mark = (next: string) => {
    phase = next;
    steps.push({ phase, elapsedMs: Date.now() - start });
    console.log("FP060 UI:", next);
  };
  const screenshot = (name: string) =>
    page.screenshot({
      path: resolve(target, "screenshots", name + ".png"),
      fullPage: false,
    });
  async function snapshot(id: string) {
    // Retry only transient connection resets on this read-only request, never a job submission.
    for (let attempt = 1; ; attempt++) {
      const response = await page.request
        .get("/api/v1/revisions/" + id, { timeout: 20_000 })
        .catch((error: unknown) => {
          if (
            !(error instanceof Error) ||
            !/\bECONNRESET\b/.test(error.message)
          )
            throw error;
          snapshotConnectionErrors.push({
            revisionId: id,
            attempt,
            elapsedMs: Date.now() - start,
          });
          console.warn("FP060 UI: revision GET ECONNRESET, attempt " + attempt);
          if (attempt >= 3) throw error;
          return null;
        });
      if (!response) {
        await new Promise<void>((done) => setTimeout(done, attempt * 1_000));
        continue;
      }
      expect(response.status()).toBe(200);
      return RevisionDetailResponseSchema.parse(await response.json());
    }
  }
  async function waitForJob(
    id: string,
    field: "generation" | "media" | "render",
    jobId: string,
    timeout: number,
  ) {
    const deadline = Date.now() + timeout;
    let lastStatus = "";
    while (Date.now() < deadline) {
      const current = await snapshot(id);
      const job = current[field];
      expect(job?.id, field + " job identity").toBe(jobId);
      if (!job) throw Error("Missing " + field + " job");
      const status = job.status + ":" + job.progress;
      if (lastStatus !== status) console.log(field + ": " + status);
      lastStatus = status;
      if (job.status === "failed" || job.status === "cancelled") {
        await save(field + "-failed.json", current);
        throw Error(
          field + " " + job.status + " — " + (job.errorCode ?? "no error code"),
        );
      }
      if (job.status === "completed") return current;
      await new Promise<void>((done) => setTimeout(done, 2_000));
    }
    throw Error(
      field +
        " did not complete within the test budget. Do not retry automatically.",
    );
  }
  page.on("pageerror", (error) =>
    browserErrors.push(error.message.slice(0, 500)),
  );
  // Never fulfill a request with fixture data; only deny nonlocal browser HTTP.
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin === origin ||
      url.protocol === "data:" ||
      url.protocol === "blob:"
    ) {
      await route.continue();
    } else {
      blockedOrigins.add(url.origin);
      await route.abort();
    }
  });
  try {
    if (resumeReceipt) {
      mark("recover existing generation without resubmission");
      const prior = JSON.parse(await readFile(resumeReceipt, "utf8")) as {
        passed: boolean;
        phase: string;
        projectId: string;
        revisionId: string;
        topic: string;
        targetDurationSec: number;
        jobs: Record<string, string>;
      };
      expect(prior.passed).toBe(false);
      expect(prior.phase).toBe("real local storyboard generation");
      expect(prior.topic).toBe(topic);
      expect(prior.targetDurationSec).toBe(duration);
      expect(Object.keys(prior.jobs)).toEqual(["generation"]);
      for (const id of [
        prior.projectId,
        prior.revisionId,
        prior.jobs.generation,
      ]) {
        expect(id).toMatch(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
      }
      projectId = prior.projectId;
      revisionId = prior.revisionId;
      jobs.generation = prior.jobs.generation!;
      const recovered = await snapshot(revisionId);
      expect(recovered.revision.projectId).toBe(projectId);
      expect(recovered.revision.id).toBe(revisionId);
      expect(recovered.revision.status).toBe("draft");
      expect(recovered.revision.brief.topic).toBe(topic);
      expect(recovered.revision.brief.targetDurationSec).toBe(duration);
      expect(recovered.generation?.id).toBe(jobs.generation);
      expect(recovered.generationSelection?.provider).toBe("ollama");
      expect(recovered.media).toBeNull();
      expect(recovered.render).toBeNull();
      expect(recovered.manifestId).toBeNull();
      expect(recovered.exportId).toBeNull();
      await save("resume-source.json", prior);
      await save("recovered-generation.json", recovered);
    } else {
      mark(
        sotChannel
          ? "create first Systems of Tomorrow video"
          : "create project",
      );
      if (sotChannel) {
        expect(documentaryAuthor && !!hostedBudget).toBe(true);
        const existing = await page.request.get(
          "/api/v1/creator-channels/systems-of-tomorrow/projects?limit=100",
        );
        expect(existing.status()).toBe(200);
        const listing = ProjectListResponseSchema.parse(await existing.json());
        expect(listing.nextCursor).toBeNull();
        expect(
          listing.projects.some((project) => project.title === title),
        ).toBe(false);
      }
      await page.goto(
        sotChannel
          ? "/projects/new?channel=systems-of-tomorrow"
          : "/projects/new",
      );
      await page.getByLabel("Project name").fill(title);
      await page.getByLabel("Video topic").fill(topic);
      await page
        .getByLabel("Target audience")
        .fill("Software developers and curious technology learners");
      await page.getByLabel("Tone").selectOption("educational");
      await page.getByLabel("Target duration (seconds)").fill(String(duration));
      await page.getByLabel("Aspect ratio").selectOption("landscape");
      if (sotChannel) {
        await expect(page.getByLabel("Visual theme")).toHaveValue(
          "systems-of-tomorrow-architecture",
        );
      } else {
        await page.getByLabel("Visual theme").selectOption("midnight");
      }
      if (documentaryAuthor) {
        await page
          .getByRole("checkbox", {
            name: /Technical documentary \(calibrated, standard/,
          })
          .check();
        await page
          .getByLabel(/Additional instructions/)
          .fill(
            "Develop one coherent vendor-neutral system-design explanation across chapters. Use concrete message flows, clear role identities and supported architecture objects. Distinguish broker acceptance from job completion, competing consumers from publish/subscribe, and delivery from processing. Explain retries, duplicates, idempotency, dead-letter queues and trade-offs with configuration-dependent guarantees. No invented measurements or universal performance claims. Each chapter adds new substance; no repeated introductions or conclusions.",
          );
      }
      await screenshot("01-brief");
      const creation = page.waitForResponse(
        (item) =>
          item.request().method() === "POST" &&
          new URL(item.url()).pathname ===
            (sotChannel ? "/api/v1/creator-native-videos" : "/api/v1/projects"),
      );
      await page
        .getByRole("button", { name: "Create project", exact: true })
        .click();
      const response = await creation;
      expect(response.status()).toBe(201);
      const created = sotChannel
        ? CreateNativeVideoResponseSchema.parse(await response.json())
        : CreateProjectResponseSchema.parse(await response.json());
      projectId = created.projectId;
      revisionId = created.revisionId;
      await save("project.json", {
        ...created,
        title,
        topic,
        duration,
        ...(sotChannel ? { channelId: "systems-of-tomorrow" } : {}),
      });
      if (sotChannel) {
        const grouped = await page.request.get(
          "/api/v1/creator-channels/systems-of-tomorrow/projects?limit=100",
        );
        expect(grouped.status()).toBe(200);
        expect(
          ProjectListResponseSchema.parse(await grouped.json()).projects.some(
            (project) => project.id === projectId,
          ),
        ).toBe(true);
      }
      await expect(page).toHaveURL(origin + "/projects/" + projectId);
      const savedBrief = (await snapshot(revisionId)).revision.brief;
      expect(savedBrief.topic).toBe(topic);
      if (documentaryAuthor)
        expect(savedBrief.documentaryVisualPolicy).toBe(
          TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
        );

      mark(
        hostedBudget
          ? "actual authorized GPT-5 storyboard generation"
          : "real local storyboard generation",
      );
      const generation = page.getByRole("region", {
        name: "Creative generation",
      });
      const provider = generation.getByLabel("Generation provider");
      if (hostedBudget) {
        expect(documentaryAuthor && !resumeReceipt).toBe(true);
        await provider.selectOption("vercel-ai-gateway");
        await generation
          .getByLabel("Hosted model")
          .selectOption(GPT5_DIRECTOR_MODEL);
        await generation
          .getByLabel("Date prices verified (UTC)")
          .fill(hostedRateDate);
        await generation
          .getByLabel("Input USD per million tokens")
          .fill(String(hostedSelection.rates.inputNanoUsd / 1000));
        await generation
          .getByLabel("Output USD per million tokens")
          .fill(String(hostedSelection.rates.outputNanoUsd / 1000));
        await generation
          .getByLabel(/Maximum estimated reservation/)
          .fill(hostedBudget);
        await generation
          .getByRole("checkbox", { name: /I verified current prices/ })
          .check();
      } else if (!documentaryAuthor) await provider.selectOption("ollama");
      await expect(provider).toHaveValue(
        hostedBudget ? "vercel-ai-gateway" : "ollama",
      );
      jobs.generation = await submit(
        page,
        generation.getByRole("button", {
          name: "Generate storyboard",
          exact: true,
        }),
        revisionId,
        "generate-storyboard",
      );
    }
    const generated = await waitForJob(
      revisionId,
      "generation",
      jobs.generation,
      (documentaryAuthor ? 85 : 10) * 60_000,
    );
    if (resumeReceipt) {
      await page.goto("/projects/" + projectId);
      await expect(page).toHaveURL(origin + "/projects/" + projectId);
    }
    expect(generated.generationSelection?.provider).toBe(
      hostedBudget ? "vercel-ai-gateway" : "ollama",
    );
    if (hostedBudget)
      expect(generated.generationSelection).toEqual(hostedSelection);
    expect(generated.provenance.model).toBe(model);
    const board = generated.revision.storyboard;
    expect(board).toBeDefined();
    if (!board) throw Error("No generated storyboard");
    await save("generated-storyboard.json", generated);
    const editor = page.getByRole("region", { name: "Storyboard editor" });
    await expect(editor.getByLabel("Storyboard title")).toHaveValue(
      board.title,
    );
    await screenshot("02-generated-storyboard");
    if (documentaryAuthor) {
      expect(generated.revision.status).toBe("draft");
      expect(generated.revision.brief.documentaryVisualPolicy).toBe(
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
      );
      expect(generated.pacingProfileId).toBe(DOCUMENTARY_PACING_PROFILE_ID);
      expect(generated.provenance.promptVersion).toContain(
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
      );
      expect(board.scenes).toHaveLength(64);
      expect(
        productionVisualIssue(
          generated.revision.brief,
          board.scenes.map((scene) => ({ scene })),
        ),
      ).toBeUndefined();
      expect(generated.media).toBeNull();
      expect(generated.render).toBeNull();
      expect(generated.manifestId).toBeNull();
      expect(generated.exportId).toBeNull();
      await save(
        "documentary-narration.json",
        board.scenes.map(({ id, narration, estimatedDurationSec }) => ({
          id,
          narration,
          estimatedDurationSec,
        })),
      );
      expect(browserErrors).toEqual([]);
      expect(blockedOrigins.size).toBe(0);
      passed = true;
      mark("documentary authoring complete; review pending");
      return;
    }

    mark("approve unchanged private test draft");
    await editor
      .getByRole("checkbox", { name: /I have reviewed this saved storyboard/ })
      .check();
    const approve = editor.getByRole("button", {
      name: /^Approve saved version/,
    });
    await expect(approve).toBeEnabled();
    page.once("dialog", (dialog) => {
      if (
        dialog.type() === "confirm" &&
        /^Approve saved version /.test(dialog.message())
      )
        void dialog.accept();
      else void dialog.dismiss();
    });
    await approve.click();
    const media = page.getByRole("region", { name: "Media preparation" });
    const prepare = media.getByRole("button", {
      name: "Prepare narration and captions",
      exact: true,
    });
    await expect(prepare).toBeEnabled();
    const approved = await snapshot(revisionId);
    expect(approved.revision.status).toBe("approved");
    expect(approved.revision.storyboard).toEqual(board);
    await save("approved-storyboard.json", approved);

    mark("real narration, captions and measured choreography");
    await storage(5);
    jobs.media = await submit(page, prepare, revisionId, "prepare-media");
    const prepared = await waitForJob(
      revisionId,
      "media",
      jobs.media,
      15 * 60_000,
    );
    const manifestResponse = await page.request.get(
      "/api/v1/revisions/" + revisionId + "/manifest",
    );
    expect(manifestResponse.status()).toBe(200);
    const frozen = FrozenManifestResponseSchema.parse(
      await manifestResponse.json(),
    );
    const manifest = frozen.manifest;
    expect(manifest.id).toBe(prepared.manifestId);
    expect(manifest.revisionId).toBe(revisionId);
    expect(manifest.projectId).toBe(projectId);
    expect(manifest.scenes.map((entry) => entry.scene)).toEqual(board.scenes);
    expect(manifest.format).toEqual({ width: 1920, height: 1080, fps: 30 });
    for (const entry of manifest.scenes) {
      const asset = manifest.assets.find(
        (item) => item.id === entry.audioAssetId,
      );
      expect(asset?.kind).toBe("audio");
      expect(asset?.provenance.source).toBe("generated");
      expect(entry.captions.length).toBeGreaterThan(0);
    }
    await save("prepared-manifest.json", frozen);
    await expect(
      media.getByRole("heading", { name: "Prepared scene media" }),
    ).toBeVisible();
    await screenshot("03-prepared-media");

    mark("actual Studio preview");
    const stages = page.getByRole("navigation", { name: "Production stages" });
    await stages.getByRole("button", { name: /^preview/i }).click();
    const preview = page.getByRole("region", { name: "Video preview" });
    const position = preview.getByRole("slider", {
      name: "Timeline position",
      exact: true,
    });
    await expect(position).toBeVisible();
    const stage = preview.locator(".video-preview-stage");
    await expect(stage).toBeVisible();
    for (const [index, entry] of manifest.scenes.entries()) {
      const frame = entry.startFrame + Math.floor(entry.durationInFrames / 2);
      await position.fill(String(frame));
      await expect(position).toHaveValue(String(frame));
      await expect(preview.getByRole("alert")).toHaveCount(0);
      await stage.screenshot({
        path: resolve(
          target,
          "screenshots",
          "preview-" + String(index + 1).padStart(2, "0") + ".png",
        ),
      });
    }
    await position.fill("0");
    await expect(position).toHaveValue("0");
    await preview
      .locator(".generation-actions")
      .getByRole("button", { name: "Play", exact: true })
      .click();
    await expect
      .poll(async () => Number(await position.inputValue()))
      .toBeGreaterThan(0);
    await preview.getByRole("button", { name: "Start", exact: true }).click();
    await expect(position).toHaveValue("0");
    await expect(preview.getByRole("alert")).toHaveCount(0);

    mark("real Worker render from frozen snapshot");
    await storage(5);
    await stages.getByRole("button", { name: /^export/i }).click();
    const render = page.getByRole("button", {
      name: "Render MP4",
      exact: true,
    });
    await expect(render).toBeEnabled();
    page.once("dialog", (dialog) => {
      if (
        dialog.type() === "confirm" &&
        /^Render this frozen snapshot/.test(dialog.message())
      )
        void dialog.accept();
      else void dialog.dismiss();
    });
    jobs.render = await submit(page, render, revisionId, "render");
    const finished = await waitForJob(
      revisionId,
      "render",
      jobs.render,
      15 * 60_000,
    );
    expect(finished.manifestId).toBe(manifest.id);
    expect(finished.exportId).toBeTruthy();
    exportId = finished.exportId ?? undefined;
    if (!exportId) throw Error("Missing export");
    await page.getByRole("button", { name: "Refresh export status" }).click();
    await expect(
      page.getByRole("heading", { name: "Verified output" }),
    ).toBeVisible();
    const video = page.getByLabel("Rendered video", { exact: true });
    await expect
      .poll(() => video.evaluate((node: HTMLVideoElement) => node.videoWidth))
      .toBe(1920);
    const detailResponse = await page.request.get(
      "/api/v1/exports/" + exportId,
    );
    expect(detailResponse.status()).toBe(200);
    const detail = ExportDetailResponseSchema.parse(
      await detailResponse.json(),
    );
    expect(detail.jobId).toBe(jobs.render);
    expect(detail.manifest).toEqual(manifest);
    expect(detail.artifacts).not.toBeNull();
    if (!detail.artifacts) throw Error("Missing export metadata");
    const files = detail.artifacts.files;
    await save("export-details.json", detail);
    mark("download original exported media");
    for (const [label, name] of [
      ["Download MP4", "video.mp4"],
      ["Download SRT", "captions.srt"],
      ["Download VTT", "captions.vtt"],
    ] as const) {
      const pending = page.waitForEvent("download");
      await page.getByRole("link", { name: label, exact: true }).click();
      const download = await pending;
      const path = resolve(target, name);
      await download.saveAs(path);
      expect((await stat(path)).size).toBe(files[name].sizeBytes);
      expect(await fingerprint(path)).toBe(files[name].sha256);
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
      expect(bytes.length).toBe(files[name].sizeBytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        files[name].sha256,
      );
      await writeFile(resolve(target, name), bytes, {
        flag: "wx",
        mode: 0o600,
      });
    }
    await screenshot("04-export");
    mark("verify original export");
    const path = resolve(target, "video.mp4");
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
        path,
      ],
      { timeout: 120_000 },
    );
    const result = JSON.parse(probe.stdout) as {
      streams: { nb_read_frames: string }[];
    };
    expect(Number(result.streams[0]?.nb_read_frames)).toBe(
      manifest.durationInFrames,
    );
    await execute(
      "ffmpeg",
      ["-nostdin", "-v", "error", "-xerror", "-i", path, "-f", "null", "-"],
      { timeout: 120_000 },
    );
    const after = await storage(0);
    await save("media-review.json", {
      actualDurationSec: manifest.durationInFrames / manifest.format.fps,
      format: manifest.format,
      frames: manifest.durationInFrames,
      videoSha256: await fingerprint(path),
      sceneRoster: manifest.scenes.map((entry) => ({
        id: entry.scene.id,
        type: entry.scene.type,
        frames: entry.durationInFrames,
        artwork: entry.architectureArtwork ?? null,
        choreography: entry.choreography ?? null,
        executionBinding: entry.executionBinding ?? null,
        captions: entry.captions.length,
        audio: manifest.assets.find((asset) => asset.id === entry.audioAssetId)
          ?.provenance,
      })),
      before,
      after,
      renderElapsedMs: detail.artifacts.renderElapsedMs,
      technicalDecodePassed: true,
      visualApproval: false,
      publicationAllowed: false,
    });
    // Preserve job attempts (a server retry is not equivalent to first-attempt success).
    await save("job-outcomes.json", {
      generation: generated.generation,
      media: prepared.media,
      render: finished.render,
    });
    expect(browserErrors).toEqual([]);
    expect(blockedOrigins.size).toBe(0);
    passed = true;
    mark("private review export complete");
  } finally {
    if (!passed) {
      if (revisionId) {
        try {
          await save("last-revision-state.json", await snapshot(revisionId));
        } catch {
          /* Preserve original test error. */
        }
      }
      await screenshot("failure").catch(() => undefined);
    }
    await save("ui-outcome.json", {
      passed,
      phase,
      topic,
      targetDurationSec: duration,
      projectId,
      revisionId,
      exportId,
      executionMode: resumeReceipt
        ? "resumed-existing-generation"
        : "fresh-project",
      resumeReceipt: resumeReceipt ?? null,
      jobs,
      steps,
      elapsedMs: Date.now() - start,
      browserErrors,
      snapshotConnectionErrors,
      blockedOrigins: [...blockedOrigins],
      configuredModel: model,
      runtime:
        origin === "http://127.0.0.1:3100"
          ? "isolated candidate Studio/Worker"
          : "existing deployed Studio/Worker",
      mockedResponses: false,
      manualCreativeEdits: false,
      privateTestApprovalOnly: true,
      creativeApproval: false,
      rightsApproval: false,
      publicationAllowed: false,
      automaticDeployment: false,
    });
  }
});
