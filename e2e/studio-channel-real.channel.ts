import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import {
  ChannelProfileV1Schema,
  StoredChannelProfileSchema,
  CreateChannelDraftResponseSchema,
  RevisionDetailResponseSchema,
} from "../packages/schemas/src/index";

const mode = process.env.FP060_CHANNEL_BROWSER_MODE;
const origin = "http://127.0.0.1:3102";

async function saveProfile(page: Page, version: number) {
  const response = page.waitForResponse(
    (item) =>
      item.request().method() === "POST" &&
      new URL(item.url()).pathname.startsWith("/api/v1/channel-profiles"),
  );
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  const saved = await response;
  expect(saved.status()).toBe(201);
  const stored = StoredChannelProfileSchema.parse(await saved.json());
  expect(stored.profile.revision).toBe(version);
  await expect(
    page.getByText("Saved immutable profile version " + version, {
      exact: true,
    }),
  ).toBeVisible();
  return stored;
}

test("actual Studio channel authoring against isolated PostgreSQL", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Do not mock API traffic. Block only requests to non-test origins.
  await page.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === origin)
      await route.continue();
    else await route.abort();
  });
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await page.goto("/");
  if (mode === "disabled") {
    await expect(nav.getByRole("link", { name: "Channels" })).toHaveCount(0);
    const response = await page.goto("/channels");
    expect(response?.status()).toBe(404);
    expect((await page.request.get("/api/v1/channel-profiles")).status()).toBe(
      404,
    );
    await expect(
      page.getByRole("button", { name: "Systems of Tomorrow template" }),
    ).toHaveCount(0);
    expect(errors).toEqual([]);
    await writeFile(
      info.outputPath("browser-report.json"),
      JSON.stringify({ mode, featureHidden: true, apiDisabled: true }, null, 2),
    );
    return;
  }
  expect(mode).toBe("enabled");
  await nav.getByRole("link", { name: "Channels" }).click();
  await expect(
    page.getByRole("heading", { name: "Channels", exact: true }),
  ).toBeVisible();
  const editor = page.getByLabel("Profile JSON");
  await page
    .getByRole("button", { name: "Systems of Tomorrow template" })
    .click();
  const original = await editor.inputValue();
  await editor.fill("{");
  await expect(
    page.getByRole("button", { name: "Save profile" }),
  ).toBeDisabled();
  await editor.fill(original);
  const tech = await saveProfile(page, 1);
  expect(tech.profile.theme.id).toBe("systems-of-tomorrow");

  await page
    .getByRole("button", {
      name: "Create successor of selected version",
    })
    .click();
  const edited = ChannelProfileV1Schema.parse(
    JSON.parse(await editor.inputValue()),
  );
  edited.theme.accent = "#ABCDEF";
  await editor.fill(JSON.stringify(edited, null, 2));
  const next = await saveProfile(page, 2);
  expect(next.sha256).not.toBe(tech.sha256);

  await page
    .getByRole("button", { name: "The Human Paradox template" })
    .click();
  const human = await saveProfile(page, 1);
  expect(human.profile.theme.id).toBe("the-human-paradox");

  await page
    .getByRole("button", { name: "Systems of Tomorrow · v2", exact: true })
    .click();
  await page.getByRole("button", { name: "Version 1", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Systems of Tomorrow · v1" }),
  ).toBeVisible();
  await page.getByText("Reviewed fingerprint", { exact: true }).click();
  await expect(page.getByText(tech.sha256, { exact: true })).toBeVisible();
  await page.screenshot({
    path: info.outputPath("historical-profile.png"),
    fullPage: true,
  });
  await page.getByText("Reviewed fingerprint", { exact: true }).click();

  const results = [];
  for (const [stored, title, topic, kind, orientation, seconds] of [
    [
      tech,
      "Technical historical draft",
      "Why networks retry",
      "short",
      "portrait",
      60,
    ],
    [
      human,
      "Psychology documentary draft",
      "Why starting is difficult",
      "documentary",
      "landscape",
      900,
    ],
  ] as const) {
    if (stored === human) {
      await page.goto("/channels");
      await page
        .getByRole("button", { name: "The Human Paradox · v1", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "The Human Paradox · v1" }),
      ).toBeVisible();
    }
    await page.getByLabel("Project title", { exact: true }).fill(title);
    await page.getByLabel("Video topic", { exact: true }).fill(topic);
    // The wrapped label includes the select's option text. Scope to the
    // actual form label and its native select rather than exact label text.
    const kindSelect = page
      .locator("label")
      .filter({ hasText: /^Video kind/ })
      .locator("select");
    const formatSelect = page
      .locator("label")
      .filter({ hasText: /^Format/ })
      .locator("select");
    await expect(kindSelect).toHaveCount(1);
    await expect(formatSelect).toHaveCount(1);
    await expect(kindSelect).toBeEnabled();
    await expect(formatSelect).toBeEnabled();
    await kindSelect.selectOption(kind, { timeout: 15_000 });
    await formatSelect.selectOption(orientation, { timeout: 15_000 });
    await expect(kindSelect).toHaveValue(kind);
    await expect(formatSelect).toHaveValue(orientation);
    await expect(
      page.getByText("Inherited duration: " + seconds + " seconds.", {
        exact: false,
      }),
    ).toBeVisible();
    const response = page.waitForResponse(
      (item) =>
        item.request().method() === "POST" &&
        new URL(item.url()).pathname === "/api/v1/channel-drafts",
    );
    await page.getByRole("button", { name: "Create locked draft" }).click();
    const saved = await response;
    expect(saved.status()).toBe(201);
    const created = CreateChannelDraftResponseSchema.parse(await saved.json());
    expect(created.binding).toEqual(stored);
    await expect(
      page.getByText("Channel-bound draft saved. No generation submitted.", {
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Open saved draft" }).click();
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Locked channel draft", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Production stages" }),
    ).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await page
      .getByText("Exact profile and fingerprint", { exact: true })
      .click();
    await expect(page.getByText(stored.sha256, { exact: true })).toBeVisible();
    await page.screenshot({
      path: info.outputPath(kind + "-locked-draft.png"),
      fullPage: true,
    });
    const fetched = await page.request.get(
      "/api/v1/revisions/" + created.revisionId + "/channel-profile",
    );
    expect(fetched.status()).toBe(200);
    expect(StoredChannelProfileSchema.parse(await fetched.json())).toEqual(
      stored,
    );
    const revision = await page.request.get(
      "/api/v1/revisions/" + created.revisionId,
    );
    expect(revision.status()).toBe(200);
    const state = RevisionDetailResponseSchema.parse(await revision.json());
    expect(state.revision.brief.topic).toBe(topic);
    expect(state.revision.brief.targetDurationSec).toBe(seconds);
    expect(state.revision.brief.themeId).toBe(stored.profile.theme.id);
    expect(state.theme).toEqual(stored.profile.theme);
    expect(state.revision.storyboard).toBeUndefined();
    expect(state.revision.brief.format).toEqual(
      orientation === "portrait"
        ? { width: 1080, height: 1920, fps: 30 }
        : { width: 1920, height: 1080, fps: 30 },
    );
    const blocked = await page.request.post(
      "/api/v1/revisions/" + created.revisionId + "/jobs",
      {
        data: { kind: "generate-storyboard" },
      },
    );
    expect(blocked.status()).toBe(409);
    results.push({
      projectId: created.projectId,
      revisionId: created.revisionId,
      presetId: stored.profile.theme.id,
      version: stored.profile.revision,
      sha256: stored.sha256,
      seconds,
      orientation,
    });
  }
  expect(errors).toEqual([]);
  await writeFile(
    info.outputPath("browser-report.json"),
    JSON.stringify(
      {
        mode,
        invalidEditorRejected: true,
        profiles: [tech, next, human],
        historicalSelection: true,
        reloadedBindings: true,
        lockedViews: true,
        legacyJobRejected: true,
        drafts: results,
        browserErrors: errors,
      },
      null,
      2,
    ),
  );
});
